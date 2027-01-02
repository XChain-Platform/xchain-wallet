// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A payer who chose XCHAIN on Litecoin or Dogecoin: no coin output is built on
// any path, and every price and check is asked for the XCHAIN lane.

import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { buildActionPsbt } from '../../../packages/core/src/flows/buildActionPsbt.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { applyNativeFeePreflight } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { useConfirmAction } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';

const FEE_DESTINATION = 'mfees5pa2HwNBonk5vG23aDWkN9fuDJib4';
const PUBKEY = '03c015d1857ef0227b38b31b0e33157382222da9a45e6e3f558994d7ea7250450f';

function dogeSdk({ action = 'ISSUE' } = {}) {
    const actionString = `${action}|0|NEWTICK|1000`;
    return {
        options: { network: 'dogecoin-regtest' },
        actions: { createAction: vi.fn(() => ({ actionString, action, version: 0 })) },
        encoder: { createTx: vi.fn(async () => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN' })) },
        quoteNativeFee: vi.fn(async () => ({
            supported: true, valid: true, requiredFeeSats: 5_000_000, xchainFee: '0.50000000', feeDestination: FEE_DESTINATION,
        })),
        wallet: {
            getBitcoinNetwork: () => ({ dustThreshold: 100_000 }),
            decomposePsbt: vi.fn(() => ({ outputs: [
                { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                { address: 'own', scriptPubKeyHex: '76a9', scriptType: 'p2pkh', value: 100 },
            ] })),
        },
        decoder: {
            decodeActionStringFromPsbt: vi.fn(() => ({ ok: true, actionString, pushes: ['action'] })),
            rawDataMatches: vi.fn((_, rawData) => rawData === null),
            describe: vi.fn(() => ({ summary: 's', details: [], warnings: [] })),
        },
        explorer: {},
    };
}

function compose(sdk, encoderOpts, action = 'ISSUE') {
    return composeActionForConfirm({
        vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        chainRegistry: { get: () => ({ coin: 'dogecoin', networkKind: 'regtest' }) },
        sdkRegistry: { get: () => sdk },
        chainId: 'dogecoin-regtest',
        actionData: { action, params: { TICK: 'NEWTICK', MAX_SUPPLY: '1000' } },
        encoderOpts: { pubkey: PUBKEY, ...encoderOpts },
        source: 'own',
        ownAddresses: ['own'],
    });
}

const sentToEncoder = (sdk) => sdk.encoder.createTx.mock.calls[0][0];

describe('XCHAIN chosen where coin is the default', () => {
    it('composes without a coin output and says which way was chosen', async () => {
        const sdk = dogeSdk();
        const composed = await compose(sdk, { payFeeInNativeCoin: false });
        expect((sentToEncoder(sdk).customOutputs || [])).toEqual([]);
        expect(composed).toMatchObject({ payFeeInNativeCoin: false, xchainFeeChosen: true, xchainFee: '0.50000000' });
    });

    it('says nothing about a choice when no form stated one', async () => {
        const composed = await compose(dogeSdk(), {});
        expect(composed).toMatchObject({ payFeeInNativeCoin: false, xchainFeeChosen: false });
    });

    it('builds the coin output of the default as before', async () => {
        const sdk = dogeSdk();
        const composed = await compose(sdk, { payFeeInNativeCoin: true }).catch((err) => err);
        expect(sentToEncoder(sdk).customOutputs).toEqual([{ address: FEE_DESTINATION, value: 5_000_000 }]);
        expect(composed?.xchainFeeChosen ?? false).toBe(false);
    });

    it('builds the watch-only transaction without a coin output', async () => {
        const sdk = dogeSdk();
        await buildActionPsbt({
            sdkRegistry: { get: () => sdk },
            chainRegistry: { get: () => ({ coin: 'DOGE', networkKind: 'regtest' }) },
            chainId: 'dogecoin-regtest',
            from: { address: 'own', publicKey: PUBKEY, derivationPath: "m/44'/3'/0'/0/0" },
            actionData: { action: 'ISSUE', params: { TICK: 'NEWTICK' } },
            encoderOpts: { payFeeInNativeCoin: false },
        });
        expect((sentToEncoder(sdk).customOutputs || [])).toEqual([]);
    });

    it('adds no coin output on the signing path', async () => {
        const sdk = dogeSdk();
        const { encoderOpts, quote } = await applyNativeFeePreflight({
            sdk, actionData: { action: 'ISSUE', params: {} }, encoderOpts: { payFeeInNativeCoin: false, feePerKb: 7 },
        });
        expect(encoderOpts.customOutputs).toBe(undefined);
        expect(quote).toBe(null);
        expect(sdk.quoteNativeFee).not.toHaveBeenCalled();
    });

    it('prices a contract call for the XCHAIN lane, and only when that was chosen', async () => {
        const chosen = dogeSdk({ action: 'EXECUTE' });
        await compose(chosen, { payFeeInNativeCoin: false }, 'EXECUTE');
        expect(chosen.quoteNativeFee.mock.calls[0][1]).toMatchObject({ feeMode: 'xchain' });
        const unstated = dogeSdk({ action: 'EXECUTE' });
        await compose(unstated, {}, 'EXECUTE');
        expect(unstated.quoteNativeFee.mock.calls[0][1]).not.toHaveProperty('feeMode');
    });
});

describe('the check before signing', () => {
    async function modesAsked(composed) {
        const modes = [];
        const { result } = renderHook(() => useConfirmAction());
        const done = {};
        await act(async () => {
            done.promise = result.current.confirm({
                chainId: 'dogecoin-regtest',
                source: 'own',
                compose: async () => ({
                    actionString: 'ISSUE|0|NEWTICK', action: 'ISSUE', version: 0, psbt: '70736274ff', encoding: 'opreturn',
                    carrierScripts: [], quote: null, ...composed,
                }),
                preflight: async (args) => { modes.push(args.feeMode); return { verdict: 'pass', findings: [], quote: {} }; },
                onApprove: async () => ({ txid: 'aa' }),
            });
            done.promise.catch(() => {});
        });
        await waitFor(() => expect(modes.length).toBeGreaterThan(0));
        await act(async () => { await result.current.approve?.({}); });
        return modes;
    }

    it('is asked for the XCHAIN lane when the payer chose it', async () => {
        const modes = await modesAsked({ payFeeInNativeCoin: false, xchainFeeChosen: true });
        expect(new Set(modes)).toEqual(new Set(['xchain']));
    });

    it('leaves the lane to the chain when nothing was chosen', async () => {
        const modes = await modesAsked({ payFeeInNativeCoin: false, xchainFeeChosen: false });
        expect(new Set(modes)).toEqual(new Set([undefined]));
    });
});
