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
    VOTE_BINDING_MINIMUMS_TIMES,
    VOTE_CALLBACK_TIMELOCK_TIMES,
    isVoteBindingMinimumsActive,
    isVoteCallbackTimelockActive,
    LIST_EDIT_REMOVE_ACTIVATION_HEIGHTS,
    isListEditRemoveActive,
} from '../../../packages/core/src/flows/protocolActivations.js';

describe('LIST_EDIT_REMOVE activation', () => {
    it('is live from genesis on regtest only', () => {
        for (const coin of ['bitcoin', 'litecoin', 'dogecoin']) {
            expect(LIST_EDIT_REMOVE_ACTIVATION_HEIGHTS[`${coin}-regtest`]).toBe(0);
            expect(isListEditRemoveActive({ chainId: `${coin}-regtest` })).toBe(true);
            expect(isListEditRemoveActive({ chainId: `${coin}-testnet`, blockHeight: 9e9 })).toBe(false);
            expect(isListEditRemoveActive({ chainId: `${coin}-mainnet`, blockHeight: 9e9 })).toBe(false);
        }
    });

    it('fails closed for unknown chains and future scheduled heights', () => {
        expect(isListEditRemoveActive({ chainId: 'unknown' })).toBe(false);
        const heights = { 'bitcoin-mainnet': 100 };
        expect(isListEditRemoveActive({ chainId: 'bitcoin-mainnet', blockHeight: 99, heights })).toBe(false);
        expect(isListEditRemoveActive({ chainId: 'bitcoin-mainnet', blockHeight: 100, heights })).toBe(true);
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
    it('activates mainnet, testnet, and regtest from genesis', () => {
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-mainnet']).toBe(0);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['litecoin-mainnet']).toBe(0);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['dogecoin-mainnet']).toBe(0);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-regtest']).toBe(0);
        expect(VOTE_CALLBACK_TIMELOCK_TIMES['bitcoin-testnet']).toBe(0);
        // The two changes activate together today.
        expect(VOTE_BINDING_MINIMUMS_TIMES).toEqual(VOTE_CALLBACK_TIMELOCK_TIMES);
    });

    it('is live on every network at any nonnegative block time', () => {
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: 0 })).toBe(true);
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-regtest', blockTime: 1 })).toBe(true);
        expect(isVoteBindingMinimumsActive({ chainId: 'bitcoin-testnet', blockTime: 1 })).toBe(true);
    });

    it('keeps mainnet active across the former flag-day boundary', () => {
        const formerFlagDay = 1786060800;
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: formerFlagDay - 1 })).toBe(true);
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: formerFlagDay })).toBe(true);
        expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-mainnet', blockTime: formerFlagDay + 1 })).toBe(true);
    });

    it('fails closed on an unusable block time or an unknown chain', () => {
        // A status outage must withhold the field, never emit one the chain drops.
        for (const blockTime of [null, undefined, NaN, 'soon']) {
            expect(isVoteCallbackTimelockActive({ chainId: 'bitcoin-regtest', blockTime })).toBe(false);
        }
        expect(isVoteCallbackTimelockActive({ chainId: 'ethereum-mainnet', blockTime: 9e9 })).toBe(false);
    });
});
