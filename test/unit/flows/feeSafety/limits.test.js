// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
    FEE_SAFETY_LIMITS_BY_COIN,
    NATIVE_FEE_SAFETY_REFUSAL,
    hasBoundedNativeProtocolFee,
    nativeFeeSafetyError,
    nativeFeeSafetyLimitFor,
    nativeFeeSafetyLimitForChain,
} from '../../../../packages/core/src/sdk/feeSafety/limits.js';

const { XChainSDK } = createRequire(import.meta.url)('xchain-sdk');

describe('bounded native protocol fee policy', () => {
    it('derives ten times the maximum bounded charge at the stated prices', () => {
        expect(FEE_SAFETY_LIMITS_BY_COIN).toEqual({
            bitcoin: 100_000,
            litecoin: 116_959_065,
            dogecoin: 66_666_666_667,
        });
    });

    it('includes fixed-gas and VM-ceiling action shapes', () => {
        const bounded = [
            { action: 'ISSUE', params: {} },
            'XBRIDGE|0',
            'LIST|2',
            'LIST|5',
            'BET|1',
            'BET|2',
            'BET|3',
            'DEPLOY|0',
            'EXECUTE|0',
        ];
        for (const action of bounded) expect(hasBoundedNativeProtocolFee(action)).toBe(true);
    });

    it('leaves every unbounded fee shape on disclosure-only behavior', () => {
        const unbounded = [
            'AIRDROP|0', 'DIVIDEND|0', 'BATCH|0', 'BET|0', 'LIST|3',
            'CALLBACK|0', 'DISPENSER|0', 'ORDER|0', 'SWAP|0', 'SWEEP|0',
        ];
        for (const action of unbounded) expect(hasBoundedNativeProtocolFee(action)).toBe(false);
    });

    it('selects limits only from local chain identity', () => {
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'EXECUTE|0')).toBe(100_000);
        expect(nativeFeeSafetyLimitForChain('litecoin-testnet', 'ISSUE|0')).toBe(116_959_065);
        expect(nativeFeeSafetyLimitForChain('dogecoin-regtest', 'DIVIDEND|0')).toBe(null);
        expect(nativeFeeSafetyLimitForChain('unknown', 'DEPLOY|0')).toBe(null);
        expect(nativeFeeSafetyLimitFor({ explorer: { coin: 'LTC' } }, 'DEPLOY|0')).toBe(116_959_065);
        expect(nativeFeeSafetyLimitFor({ options: { network: 'not-a-chain' }, explorer: { coin: 'BTC' } }, 'DEPLOY|0'))
            .toBe(null);
    });

    it('reads the format of SDK-built params in every spelling the SDK accepts', () => {
        const sdk = new XChainSDK({ network: 'litecoin-mainnet', preflight: false });
        const place = sdk.betting.placeBetParams({ feedActionIndex: 123, outcome: 0, amount: '1' });
        const loose = { feedActionIndex: 123, outcome: '0', amount: '1' };
        const subjects = [
            { action: 'BET', params: place },
            { action: 'BET', params: { ...loose, VERSION: 2 } },
            { action: 'BET', version: 2, params: loose },
            { action: 'BET', params: loose },
        ];
        for (const subject of subjects) {
            expect(nativeFeeSafetyLimitFor(sdk, subject)).toBe(116_959_065);
        }
        expect(hasBoundedNativeProtocolFee({ action: 'BET', params: place })).toBe(true);
    });

    it('keeps duration-priced and per-recipient SDK actions without a limit', () => {
        const sdk = new XChainSDK({ network: 'litecoin-mainnet', preflight: false });
        const market = sdk.betting.createMarketParams({
            label: 'x', outcomes: ['a', 'b'], tick: 'XCHAIN', deadline: 2000, now: 1000,
        });
        expect(nativeFeeSafetyLimitFor(sdk, { action: 'BET', params: market })).toBe(null);
        expect(nativeFeeSafetyLimitFor(sdk, { action: 'DIVIDEND', params: {} })).toBe(null);
        expect(nativeFeeSafetyLimitFor(sdk, { action: 'AIRDROP', params: {} })).toBe(null);
        expect(nativeFeeSafetyLimitFor({ options: { network: 'litecoin-mainnet' } }, { action: 'BET', params: { version: 0 } }))
            .toBe(null);
    });

    it('falls back to the written format when the SDK cannot compose the action', () => {
        const throwing = {
            options: { network: 'bitcoin-mainnet' },
            actions: { composeActionString: () => { throw new Error('cannot compose'); } },
        };
        expect(nativeFeeSafetyLimitFor(throwing, { action: 'BET', params: { version: 2 } })).toBe(100_000);
        expect(nativeFeeSafetyLimitFor(throwing, { action: 'BET', params: { version: 0 } })).toBe(null);
    });

    // A 1 XCHAIN ISSUE quoted by a Bitcoin regtest venue whose oracle priced
    // XCHAIN at $80.64 and BTC at $45,150.67.
    const venueIssueQuote = Object.freeze({
        supported: true, action: 'ISSUE', coin: 'BTC', status: 'valid', validated: true, valid: true,
        xchainFee: '1.00000000', xchainUsdPrice: '80.64097600', coinUsdPrice: '45150.67000000',
        requiredFeeNative: '0.00178604', requiredFeeSats: 178604, requiredFeeSatsExact: '178604',
    });

    it('admits a legitimate ISSUE quote once XCHAIN trades above the stated example price', () => {
        const limit = nativeFeeSafetyLimitForChain('bitcoin-regtest', 'ISSUE|0', venueIssueQuote);
        expect(venueIssueQuote.requiredFeeSats).toBeLessThanOrEqual(limit);
        // 100 XCHAIN at the quote's own rate.
        expect(limit).toBe(Math.ceil((100 * 80.640976 * 1e8) / 45150.67));
        const sdk = { options: { network: 'bitcoin-regtest' } };
        expect(nativeFeeSafetyLimitFor(sdk, 'ISSUE|0', venueIssueQuote)).toBe(limit);
    });

    it('still refuses a quote far above 100 XCHAIN at its own stated rate', () => {
        const limit = nativeFeeSafetyLimitForChain('bitcoin-regtest', 'ISSUE|0', venueIssueQuote);
        expect(venueIssueQuote.requiredFeeSats * 101).toBeGreaterThan(limit);
        // Whole coins read as satoshis.
        expect(0.00178604 * 1e8 * 1e8).toBeGreaterThan(limit);
    });

    it('holds the coin price at the local floor so an understated coin cannot raise the stop', () => {
        const dogePriced = { ...venueIssueQuote, coinUsdPrice: '0.10000000' };
        const limit = nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'ISSUE|0', dogePriced);
        expect(limit).toBe(Math.ceil((100 * 80.640976 * 1e8) / 10_000));
        // The same 1 XCHAIN fee priced against the DOGE figure is refused.
        expect(Math.round((80.640976 / 0.1) * 1e8)).toBeGreaterThan(limit);
    });

    it('never falls below the fixed figure and keeps it when the quote states no rate', () => {
        const cheap = { ...venueIssueQuote, xchainUsdPrice: '0.01000000' };
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'EXECUTE|0', cheap)).toBe(100_000);
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'EXECUTE|0', {})).toBe(100_000);
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'EXECUTE|0', null)).toBe(100_000);
        expect(nativeFeeSafetyLimitForChain('litecoin-mainnet', 'ISSUE|0', { xchainUsdPrice: 'x', coinUsdPrice: '30' }))
            .toBe(116_959_065);
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'DIVIDEND|0', venueIssueQuote)).toBe(null);
        const absurd = { ...venueIssueQuote, xchainUsdPrice: '1e300' };
        expect(nativeFeeSafetyLimitForChain('bitcoin-mainnet', 'ISSUE|0', absurd)).toBe(100_000);
    });

    it('keeps one stable refusal sentence while preserving amounts in the error detail', () => {
        expect(NATIVE_FEE_SAFETY_REFUSAL)
            .toBe("The network quoted a protocol fee above this wallet's safety limit. Nothing was signed or sent.");
        expect(nativeFeeSafetyError(100_001, 100_000))
            .toBe('native protocol fee quote 100001 sats exceeds wallet safety limit 100000 sats');
    });
});
