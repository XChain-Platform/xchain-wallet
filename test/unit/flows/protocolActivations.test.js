// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PC-29 activation gate. Mainnet and testnet are active from genesis while
// regtest remains unscheduled.

import { describe, it, expect, vi } from 'vitest';

import {
    GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS,
    gateMinAmountScheduledHeight,
    isGateMinAmountActive,
    resolveGateMinAmountActive,
    WALLET_SIGNED_POLICY_UNARMED_HEIGHT,
    CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
    CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
    ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
    resolveWalletSignedPolicyActive,
    walletSignedPolicyScheduledHeight,
    walletPolicyBlockHeight,
    VOTE_BINDING_MINIMUMS_TIMES,
    VOTE_CALLBACK_TIMELOCK_TIMES,
    isVoteBindingMinimumsActive,
    isVoteCallbackTimelockActive,
    LIST_EDIT_REMOVE_ACTIVATION_TIMES,
    isListEditRemoveActive,
} from '../../../packages/core/src/flows/protocolActivations.js';

describe('wallet signed-policy activation gates', () => {
    const maps = [
        CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
        CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
        ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
    ];

    it('keeps mainnet and testnet unarmed and activates regtest from genesis', async () => {
        const readHeight = vi.fn(async () => { throw new Error('must not read'); });
        for (const heights of maps) {
            expect(heights).toEqual({
                mainnet: WALLET_SIGNED_POLICY_UNARMED_HEIGHT,
                testnet: WALLET_SIGNED_POLICY_UNARMED_HEIGHT,
                regtest: 0,
            });
            await expect(resolveWalletSignedPolicyActive({
                chainId: 'dogecoin-mainnet', heights, getBlockHeight: readHeight,
            })).resolves.toBe(false);
            await expect(resolveWalletSignedPolicyActive({
                chainId: 'dogecoin-regtest', heights, getBlockHeight: readHeight,
            })).resolves.toBe(true);
        }
        expect(readHeight).not.toHaveBeenCalled();
    });

    it('compares a future armed height inclusively and fails closed', async () => {
        const heights = { regtest: 100 };
        await expect(resolveWalletSignedPolicyActive({
            chainId: 'bitcoin-regtest', heights, getBlockHeight: async () => 99,
        })).resolves.toBe(false);
        await expect(resolveWalletSignedPolicyActive({
            chainId: 'bitcoin-regtest', heights, getBlockHeight: async () => 100,
        })).resolves.toBe(true);
        await expect(resolveWalletSignedPolicyActive({
            chainId: 'bitcoin-regtest', heights, getBlockHeight: async () => null,
        })).resolves.toBe(false);
    });

    it('lets a full chain id key arm one coin ahead of the bare network key', async () => {
        const heights = { 'litecoin-testnet': 0, testnet: WALLET_SIGNED_POLICY_UNARMED_HEIGHT };
        const readHeight = vi.fn(async () => { throw new Error('must not read'); });
        expect(walletSignedPolicyScheduledHeight('litecoin-testnet', heights)).toBe(0);
        expect(walletSignedPolicyScheduledHeight('bitcoin-testnet', heights))
            .toBe(WALLET_SIGNED_POLICY_UNARMED_HEIGHT);
        expect(walletSignedPolicyScheduledHeight('bitcoin-regtest', heights)).toBeNull();
        expect(walletSignedPolicyScheduledHeight('bitcoin-toString', {})).toBeNull();
        await expect(resolveWalletSignedPolicyActive({
            chainId: 'litecoin-testnet', heights, getBlockHeight: readHeight,
        })).resolves.toBe(true);
        await expect(resolveWalletSignedPolicyActive({
            chainId: 'bitcoin-testnet', heights, getBlockHeight: readHeight,
        })).resolves.toBe(false);
        expect(readHeight).not.toHaveBeenCalled();
    });

    it('reads only the matching indexed height and fails closed on a coin gap', async () => {
        const getStatus = vi.fn(async () => ({ last_block: { RBTC: 41, RLTC: 42 } }));
        await expect(walletPolicyBlockHeight({ explorer: { coin: 'RBTC' }, getStatus }))
            .resolves.toBe(41);
        await expect(walletPolicyBlockHeight({ explorer: { coin: 'RDOGE' }, getStatus }))
            .resolves.toBeNull();
        await expect(walletPolicyBlockHeight({ getStatus })).resolves.toBeNull();
        await expect(walletPolicyBlockHeight({ getStatus: async () => ({}) })).resolves.toBeNull();
    });
});

describe('LIST_EDIT_REMOVE activation', () => {
    it('is live from genesis on mainnet and regtest', () => {
        for (const coin of ['bitcoin', 'litecoin', 'dogecoin']) {
            for (const network of ['mainnet', 'regtest']) {
                const chainId = `${coin}-${network}`;
                expect(LIST_EDIT_REMOVE_ACTIVATION_TIMES[chainId]).toBe(0);
                expect(isListEditRemoveActive({ chainId })).toBe(true);
            }
        }
    });

    it('uses the indexer testnet block-time boundary inclusively', () => {
        const activation = 1791061097;
        for (const coin of ['bitcoin', 'litecoin', 'dogecoin']) {
            const chainId = `${coin}-testnet`;
            expect(LIST_EDIT_REMOVE_ACTIVATION_TIMES[chainId]).toBe(activation);
            expect(isListEditRemoveActive({ chainId, blockTime: activation - 1 })).toBe(false);
            expect(isListEditRemoveActive({ chainId, blockTime: activation })).toBe(true);
        }
    });

    it('fails closed for unknown chains and future scheduled times', () => {
        expect(isListEditRemoveActive({ chainId: 'unknown' })).toBe(false);
        const times = { 'bitcoin-mainnet': 100 };
        expect(isListEditRemoveActive({ chainId: 'bitcoin-mainnet', blockTime: 99, times })).toBe(false);
        expect(isListEditRemoveActive({ chainId: 'bitcoin-mainnet', blockTime: 100, times })).toBe(true);
    });
});

describe('shipped GATE_MIN_AMOUNT map (mainnet and testnet genesis-active)', () => {
    const ACTIVE = [
        'bitcoin-mainnet', 'bitcoin-testnet',
        'litecoin-mainnet', 'litecoin-testnet',
        'dogecoin-mainnet', 'dogecoin-testnet',
    ];

    it('covers all nine chains', () => {
        expect(Object.keys(GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS)).toHaveLength(9);
    });

    it('activates mainnet and testnet from block 0', () => {
        for (const id of ACTIVE) {
            expect(GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS[id]).toBe(0);
            expect(gateMinAmountScheduledHeight(id)).toBe(0);
            expect(isGateMinAmountActive({ chainId: id, blockHeight: 0 })).toBe(true);
        }
    });

    it('leaves every regtest chain unscheduled', () => {
        const ids = Object.keys(GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS).filter((id) => !ACTIVE.includes(id));
        expect(ids).toHaveLength(3);
        for (const id of ids) {
            expect(GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS[id]).toBeNull();
            expect(gateMinAmountScheduledHeight(id)).toBeNull();
            expect(isGateMinAmountActive({ chainId: id, blockHeight: Number.MAX_SAFE_INTEGER })).toBe(false);
        }
    });

    it('is frozen (a height cannot be poked in at runtime)', () => {
        expect(Object.isFrozen(GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS)).toBe(true);
        expect(() => { GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS['bitcoin-mainnet'] = 1; }).toThrow();
    });

    it('treats unknown chains as unscheduled', () => {
        expect(gateMinAmountScheduledHeight('not-a-chain')).toBeNull();
        expect(isGateMinAmountActive({ chainId: 'not-a-chain', blockHeight: 1 })).toBe(false);
    });

    it('resolveGateMinAmountActive never fetches a height for unscheduled regtest', async () => {
        const getBlockHeight = vi.fn(async () => { throw new Error('must not be called'); });
        await expect(resolveGateMinAmountActive({ chainId: 'bitcoin-regtest', getBlockHeight }))
            .resolves.toBe(false);
        expect(getBlockHeight).not.toHaveBeenCalled();
    });
});

describe('scheduled behavior (test override map)', () => {
    const HEIGHTS = { 'bitcoin-regtest': 100 };

    it('activation is inclusive at the pinned height', () => {
        const at = (blockHeight) => isGateMinAmountActive({ chainId: 'bitcoin-regtest', blockHeight, heights: HEIGHTS });
        expect(at(99)).toBe(false);
        expect(at(100)).toBe(true);
        expect(at(101)).toBe(true);
    });

    it('a null/garbage height reads as not active', () => {
        const at = (blockHeight) => isGateMinAmountActive({ chainId: 'bitcoin-regtest', blockHeight, heights: HEIGHTS });
        expect(at(null)).toBe(false);
        expect(at(undefined)).toBe(false);
        expect(at(NaN)).toBe(false);
    });

    it('resolveGateMinAmountActive fetches once and compares', async () => {
        const getBlockHeight = vi.fn(async () => 100);
        await expect(resolveGateMinAmountActive({ chainId: 'bitcoin-regtest', getBlockHeight, heights: HEIGHTS }))
            .resolves.toBe(true);
        expect(getBlockHeight).toHaveBeenCalledTimes(1);
    });

    it('resolve fails closed on a fetch error or null watermark', async () => {
        await expect(resolveGateMinAmountActive({
            chainId: 'bitcoin-regtest', heights: HEIGHTS,
            getBlockHeight: async () => { throw new Error('explorer down'); },
        })).resolves.toBe(false);
        await expect(resolveGateMinAmountActive({
            chainId: 'bitcoin-regtest', heights: HEIGHTS,
            getBlockHeight: async () => null,
        })).resolves.toBe(false);
    });
});

// PC-42: the two VOTE flag-days use block timestamps, not heights.
describe('VOTE binding-poll flag-days (PC-42)', () => {
    it('uses the mainnet flag day and activates testnet and regtest from genesis', () => {
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-mainnet']).toBe(1786060800);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['litecoin-mainnet']).toBe(1786060800);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['dogecoin-mainnet']).toBe(1786060800);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-regtest']).toBe(0);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-testnet']).toBe(0);
        // The two changes activate together today.
        expect(VOTE_BINDING_MINIMUMS_TIMES).toEqual(VOTE_CALLBACK_TIMELOCK_TIMES);
    });

    it('is live on test networks at any nonnegative block time', () => {
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-regtest', blockTime: 1 })).toBe(true);
        expect(isVoteBindingMinimumsActive({ chainId: 'bitcoin-testnet', blockTime: 1 })).toBe(true);
    });

    it('activates mainnet inclusively at the flag-day boundary', () => {
        const flagDay = 1786060800;
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: flagDay - 1 })).toBe(false);
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: flagDay })).toBe(true);
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: flagDay + 1 })).toBe(true);
    });

    it('fails closed on an unusable block time or an unknown chain', () => {
        // A status outage must withhold the field, never emit one the chain drops.
        for (const blockTime of [null, undefined, NaN, 'soon']) {
            expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-regtest', blockTime })).toBe(false);
        }
        expect(isVoteCallbackTimelockActive({ chainId: 'ethereum-mainnet', blockTime: 9e9 })).toBe(false);
    });
});
