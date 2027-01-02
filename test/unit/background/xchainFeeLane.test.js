// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// The host prices a contract call for the lane a form names, and names no lane
// itself. A website's batched contract call without a coin fee is measured as
// a coin payment only where the chain's servers do not take XCHAIN.

import { describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signPsbtFlow } from '../../../packages/core/src/flows/signFlows.js';
import { psbtCarrying, sdkWithQuote } from '../../helpers/batchExecutePsbt.js';

const CALL = { action: 'EXECUTE', params: { CONTRACT_INDEX: '12', METHOD: 'run' } };

function hostFor(sdk) {
    return createBackgroundHost({
        vault: {}, chainRegistry: {}, sdkRegistry: { get: () => sdk },
        broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
    });
}

describe.each([
    ['action.quoteProtocolFee', { actionData: CALL }],
    ['action.requoteNativeFee', { actionString: 'EXECUTE|0|12|run' }],
])('%s', (type, body) => {
    it.each([
        ['names the XCHAIN lane when asked', { feeMode: 'xchain' }, { source: 'own', feeMode: 'xchain' }],
        ['names no lane otherwise', {}, { source: 'own' }],
        ['ignores any other lane', { feeMode: 'native' }, { source: 'own' }],
    ])('%s', async (_name, extra, options) => {
        const quoteNativeFee = vi.fn(async () => ({ supported: true, valid: null, xchainFee: '0.1' }));
        const answer = await hostFor({ quoteNativeFee }).handle({
            type, request: { chainId: 'dogecoin-regtest', source: 'own', ...body, ...extra },
        });
        expect(answer.ok).toBe(true);
        expect(quoteNativeFee.mock.calls[0][1]).toEqual(options);
    });
});

describe('a batched contract call without a coin fee, on Litecoin', () => {
    async function sign(getFeeSchedule) {
        const chainId = 'litecoin-mainnet';
        const sdk = sdkWithQuote(chainId, vi.fn(async () => ({
            supported: true, valid: true, validated: true, estimatedGasCost: 50_000,
        })));
        sdk.getFeeSchedule = getFeeSchedule;
        const { psbtHex } = psbtCarrying({ sdk, action: 'BATCH|0|EXECUTE|0|6441|spin' });
        const signer = { signPsbt: vi.fn(async () => ({ signedPsbtHex: 'signed' })) };
        const outcome = await signPsbtFlow({
            vault: {}, chainRegistry: {}, sdkRegistry: { get: () => sdk }, chainId, psbtHex,
            signingPaths: [{ inputIndex: 0, path: "m/84'/2'/0'/0/0" }], signer,
        }).catch((err) => err);
        return { outcome, signer };
    }

    it('is signed where the servers take the fee in XCHAIN', async () => {
        const { signer } = await sign(async () => ({ gasSchedule: {}, xchainFeeAccepted: true }));
        expect(signer.signPsbt).toHaveBeenCalledOnce();
    });

    it.each([
        ['say nothing', async () => ({ gasSchedule: {} })],
        ['say no', async () => ({ gasSchedule: {}, xchainFeeAccepted: false })],
        ['do not answer', async () => { throw new Error('offline'); }],
    ])('is refused as before where they %s', async (_name, getFeeSchedule) => {
        const { outcome, signer } = await sign(getFeeSchedule);
        expect(outcome).toMatchObject({ name: 'BatchExecuteGasError' });
        expect(signer.signPsbt).not.toHaveBeenCalled();
    });
});
