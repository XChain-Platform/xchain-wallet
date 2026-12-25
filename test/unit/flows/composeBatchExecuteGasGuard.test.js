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

// A deposit plus contract call as the contract form composes it, against a
// network that prices the batch instead of refusing it.

import { describe, expect, it, vi } from 'vitest';
import { buildActionPsbt } from '../../../packages/core/src/flows/buildActionPsbt.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { FEE_DESTINATION_BY_CHAIN } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { sdkWithQuote } from '../../helpers/batchExecutePsbt.js';

const DEPOSIT_AND_CALL = {
    action: 'BATCH',
    params: { VERSION: '0', COMMAND: 'DEPOSIT|0|6441|XCHAIN|1;EXECUTE|0|6441|fund' },
};
const CALL_ONLY = { action: 'BATCH', params: { VERSION: '0', COMMAND: 'EXECUTE|0|6441|spin' } };
const NATIVE_ONLY_CHAINS = ['litecoin-mainnet', 'litecoin-testnet', 'dogecoin-mainnet', 'dogecoin-testnet'];
const REACHED_ENCODER = 'reached the encoder';

function harness(chainId) {
    const sdk = sdkWithQuote(chainId, vi.fn(async (action) => ({
        supported: true,
        valid: true,
        validated: true,
        requiredFeeSats: 200_000,
        feeDestination: FEE_DESTINATION_BY_CHAIN[chainId],
        ...(typeof action === 'string' ? { estimatedGasCost: 50_000 } : {}),
    })));
    const createTx = vi.fn(async () => { throw new Error(REACHED_ENCODER); });
    Object.defineProperty(sdk, 'encoder', { value: { createTx } });
    return {
        createTx,
        base: { chainRegistry: defaultRegistry(), sdkRegistry: { get: () => sdk }, chainId },
    };
}

function compose({ base }, actionData, payFeeInNativeCoin) {
    return composeActionForConfirm({
        ...base,
        vault: { settings: { get: async () => null } },
        actionData,
        encoderOpts: { pubkey: `02${'aa'.repeat(32)}`, payFeeInNativeCoin },
        source: 'source-address',
    });
}

describe('a batched contract call paid in the native coin', () => {
    it.each(NATIVE_ONLY_CHAINS)('refuses the deposit plus call before building it on %s', async (chainId) => {
        const h = harness(chainId);
        await expect(compose(h, DEPOSIT_AND_CALL, true)).rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(h.createTx).not.toHaveBeenCalled();
    });

    it('refuses a lone batched call measured over the ceiling', async () => {
        const h = harness('litecoin-mainnet');
        await expect(compose(h, CALL_ONLY, true)).rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(h.createTx).not.toHaveBeenCalled();
    });

    it('refuses the unsigned build a watch-only wallet exports', async () => {
        const h = harness('dogecoin-mainnet');
        await expect(buildActionPsbt({
            ...h.base,
            from: { address: 'source-address', publicKey: `02${'aa'.repeat(32)}`, derivationPath: "m/44'/3'/0'/0/0" },
            actionData: DEPOSIT_AND_CALL,
            encoderOpts: { payFeeInNativeCoin: true },
        })).rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(h.createTx).not.toHaveBeenCalled();
    });
});

describe('a batched contract call paid from an XCHAIN balance', () => {
    it('still builds on Bitcoin, where that lane runs the call with full gas', async () => {
        const h = harness('bitcoin-mainnet');
        await expect(compose(h, DEPOSIT_AND_CALL, undefined)).rejects.toThrow(REACHED_ENCODER);
        expect(h.createTx).toHaveBeenCalled();
    });
});
