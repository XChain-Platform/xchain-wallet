// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
    applyNativeFeePreflight,
    nativeFeeErrorMessage,
} from '../../../../packages/core/src/sdk/nativeFeePreflight.js';
import {
    compareNativeFeeQuote,
    nativeFeeRequoteMessage,
} from '../../../../packages/core/src/flows/nativeFeeRequote.js';
import {
    FEE_SAFETY_LIMITS_BY_COIN,
    NATIVE_FEE_SAFETY_REFUSAL,
    hasBoundedNativeProtocolFee,
} from '../../../../packages/core/src/sdk/feeSafety/limits.js';

const { XChainSDK } = createRequire(import.meta.url)('xchain-sdk');
const DESTINATION = '1FeesxM9LTEjBYVTkynK6jfDBgvksuh2WL';
const ISSUE = { action: 'ISSUE', params: { TICK: 'LIMIT' } };

function sdkFor(requiredFeeSats) {
    return {
        options: { network: 'bitcoin-mainnet' },
        wallet: { getBitcoinNetwork: () => ({ dustThreshold: 546 }) },
        quoteNativeFee: async () => ({
            supported: true,
            valid: true,
            requiredFeeSats,
            feeDestination: DESTINATION,
        }),
    };
}

function fresh(requiredFeeSats, maxAcceptable = '12.00000000') {
    return {
        supported: true,
        valid: true,
        coin: 'LTC',
        requiredFeeSats,
        minAcceptable: '0.00000001',
        maxAcceptable,
    };
}

describe('native fee safety limits', () => {
    it('derives ten times the maximum bounded charge at the stated prices', () => {
        expect(FEE_SAFETY_LIMITS_BY_COIN).toEqual({
            bitcoin: 100_000,
            litecoin: 116_959_065,
            dogecoin: 66_666_666_667,
        });
    });

    it('limits only fixed-gas and VM-ceiling action shapes', () => {
        for (const action of [ISSUE, 'XBRIDGE|0', 'LIST|2', 'LIST|5', 'BET|2', 'DEPLOY|0', 'EXECUTE|0']) {
            expect(hasBoundedNativeProtocolFee(action)).toBe(true);
        }
        for (const action of ['AIRDROP|0', 'DIVIDEND|0', 'BATCH|0', 'BET|0', 'LIST|3', 'DISPENSER|0']) {
            expect(hasBoundedNativeProtocolFee(action)).toBe(false);
        }
    });

    it('accepts the limit, refuses one satoshi above it, and preserves the refusal copy', async () => {
        const limit = FEE_SAFETY_LIMITS_BY_COIN.bitcoin;
        const accepted = await applyNativeFeePreflight({
            sdk: sdkFor(limit), actionData: ISSUE, encoderOpts: { payFeeInNativeCoin: true },
        });
        expect(accepted.encoderOpts.customOutputs[0].value).toBe(limit);
        let refusal;
        try {
            await applyNativeFeePreflight({
                sdk: sdkFor(limit + 1), actionData: ISSUE, encoderOpts: { payFeeInNativeCoin: true },
            });
        } catch (err) {
            refusal = err;
        }
        expect(refusal).toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
        expect(nativeFeeErrorMessage(refusal)).toBe(NATIVE_FEE_SAFETY_REFUSAL);
    });

    it('does not impose the fixed ceiling on unbounded fee families', async () => {
        const quoted = FEE_SAFETY_LIMITS_BY_COIN.bitcoin + 1;
        for (const action of ['DIVIDEND', 'AIRDROP']) {
            const out = await applyNativeFeePreflight({
                sdk: sdkFor(quoted), actionData: { action, params: {} },
                encoderOpts: { payFeeInNativeCoin: true },
            });
            expect(out.encoderOpts.customOutputs[0].value).toBe(quoted);
        }
    });

    it('refuses an inflated fresh quote and clamps the acceptance band', () => {
        const limit = FEE_SAFETY_LIMITS_BY_COIN.litecoin;
        const refused = compareNativeFeeQuote({
            composed: { requiredFeeSats: limit }, fresh: fresh(limit + 1), safetyLimitSats: limit,
        });
        expect(refused).toMatchObject({ verdict: 'invalid', maxSats: limit });
        expect(nativeFeeRequoteMessage(refused)).toBe(NATIVE_FEE_SAFETY_REFUSAL);
        const clamped = compareNativeFeeQuote({
            composed: { requiredFeeSats: limit }, fresh: fresh(limit), safetyLimitSats: limit,
        });
        expect(clamped).toMatchObject({ verdict: 'ok', maxSats: limit });
    });
});

async function refusalOf(sdk, actionData) {
    try {
        await applyNativeFeePreflight({ sdk, actionData, encoderOpts: { payFeeInNativeCoin: true } });
    } catch (err) {
        return err;
    }
    return null;
}

describe('native fee safety limits on SDK-built actions', () => {
    const real = new XChainSDK({ network: 'bitcoin-mainnet', preflight: false });
    const limit = FEE_SAFETY_LIMITS_BY_COIN.bitcoin;
    const place = real.betting.placeBetParams({ feedActionIndex: 123, outcome: 0, amount: '1' });

    it('refuses an inflated quote for a bet built by the SDK betting helper', async () => {
        const sdk = { ...sdkFor(limit + 1), actions: real.actions };
        const refusal = await refusalOf(sdk, { action: 'BET', params: place });
        expect(refusal).toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
        expect(nativeFeeErrorMessage(refusal)).toBe(NATIVE_FEE_SAFETY_REFUSAL);
        const accepted = await applyNativeFeePreflight({
            sdk: { ...sdkFor(limit), actions: real.actions },
            actionData: { action: 'BET', params: place },
            encoderOpts: { payFeeInNativeCoin: true },
        });
        expect(accepted.encoderOpts.customOutputs[0].value).toBe(limit);
    });

    it('refuses a lowercase or omitted bet version the SDK would send as format 2', async () => {
        const loose = { feedActionIndex: 123, outcome: '0', amount: '1' };
        const withCompose = { ...sdkFor(limit + 1), actions: real.actions };
        expect(await refusalOf(withCompose, { action: 'BET', params: loose }))
            .toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
        expect(await refusalOf(sdkFor(limit + 1), { action: 'BET', params: { ...loose, version: 2 } }))
            .toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
    });

    it('keeps a duration-priced market opening payable above the limit', async () => {
        const market = real.betting.createMarketParams({
            label: 'x', outcomes: ['a', 'b'], tick: 'XCHAIN', deadline: 2000, now: 1000,
        });
        const out = await applyNativeFeePreflight({
            sdk: { ...sdkFor(limit + 1), actions: real.actions },
            actionData: { action: 'BET', params: market },
            encoderOpts: { payFeeInNativeCoin: true },
        });
        expect(out.encoderOpts.customOutputs[0].value).toBe(limit + 1);
    });
});
