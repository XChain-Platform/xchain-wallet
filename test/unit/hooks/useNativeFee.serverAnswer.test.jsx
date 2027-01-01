// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The chain's servers say whether a protocol fee may be paid from an XCHAIN
// balance. These cases feed the hook every answer a server can give.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useNativeFee } from '../../../packages/core/src/shared/hooks/useNativeFee.js';
import {
    __clearFeeScheduleCache, useFeeSchedule,
} from '../../../packages/core/src/shared/hooks/useFeeSchedule.js';

const BASE = { gasSchedule: { ISSUE: 50_000 }, gasPrice: '0.00001' };
const COIN_CHAINS = ['litecoin-mainnet', 'dogecoin-mainnet'];
const CHAINS = ['bitcoin-mainnet', ...COIN_CHAINS];

const serverOf = (answers) => ({
    getFeeSchedule: vi.fn(async ({ chainId }) => (typeof answers === 'function' ? answers(chainId) : answers)),
});

function mount(messaging, chainId) {
    return renderHook(({ chain }) => useNativeFee(chain, { messaging, chainId: chain }), {
        initialProps: { chain: chainId },
    });
}

const settled = (messaging) => waitFor(() => expect(messaging.getFeeSchedule).toHaveBeenCalled())
    .then(() => act(async () => {}));

beforeEach(() => __clearFeeScheduleCache());

describe('a server that does not offer XCHAIN leaves every chain as it was', () => {
    const oldServers = [
        ['a schedule without the field', { ...BASE }],
        ['no answer at all', null],
        ['an answer that is not a yes', { ...BASE, xchainFeeAccepted: 'true' }],
    ];
    for (const chain of CHAINS) {
        it.each(oldServers)(`${chain}: %s`, async (_name, schedule) => {
            const messaging = serverOf(schedule);
            const { result } = mount(messaging, chain);
            const shape = ({ payFeeInNativeCoin, mandatory, flag }) => ({ payFeeInNativeCoin, mandatory, flag });
            const { result: before } = renderHook(() => useNativeFee(chain));
            expect(shape(result.current)).toEqual(shape(before.current));
            await settled(messaging);
            expect(shape(result.current)).toEqual(shape(before.current));

            for (const next of [false, true]) {
                act(() => { result.current.setPayFeeInNativeCoin(next); before.current.setPayFeeInNativeCoin(next); });
                expect(shape(result.current)).toEqual(shape(before.current));
            }
            const coinOnly = COIN_CHAINS.includes(chain);
            expect(result.current.mandatory).toBe(coinOnly);
            act(() => result.current.setPayFeeInNativeCoin(false));
            expect(result.current.flag).toBe(coinOnly ? true : undefined);
        });
    }

    it.each(COIN_CHAINS)('%s: a server that says no keeps coin as the only way', async (chain) => {
        const messaging = serverOf({ ...BASE, xchainFeeAccepted: false });
        const { result } = mount(messaging, chain);
        await settled(messaging);
        act(() => result.current.setPayFeeInNativeCoin(false));
        expect(result.current).toMatchObject({ mandatory: true, payFeeInNativeCoin: true, flag: true });
    });
});

describe('a server that offers XCHAIN', () => {
    const messaging = () => serverOf({ ...BASE, xchainFeeAccepted: true });

    it.each(COIN_CHAINS)('%s: the choice opens with coin as the default', async (chain) => {
        const { result } = mount(messaging(), chain);
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        expect(result.current).toMatchObject({ payFeeInNativeCoin: true, flag: true });
        expect(result.current.toggleProps).toMatchObject({ checked: true, mandatory: false });

        act(() => result.current.toggleProps.onChange(false));
        expect(result.current).toMatchObject({ payFeeInNativeCoin: false, flag: false });
        act(() => result.current.toggleProps.onChange(true));
        expect(result.current).toMatchObject({ payFeeInNativeCoin: true, flag: true });
    });

    it('Bitcoin keeps XCHAIN as its default and states nothing for it', async () => {
        const server = messaging();
        const { result } = mount(server, 'bitcoin-mainnet');
        await settled(server);
        expect(result.current).toMatchObject({ mandatory: false, payFeeInNativeCoin: false, flag: undefined });
        act(() => result.current.setPayFeeInNativeCoin(true));
        act(() => result.current.setPayFeeInNativeCoin(false));
        expect(result.current.flag).toBe(undefined);
    });

    it('keeps the choice of one chain away from the others', async () => {
        const { result, rerender } = mount(messaging(), 'dogecoin-mainnet');
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        act(() => result.current.setPayFeeInNativeCoin(false));
        expect(result.current.flag).toBe(false);

        rerender({ chain: 'litecoin-mainnet' });
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        expect(result.current.flag).toBe(true);
        rerender({ chain: 'bitcoin-mainnet' });
        await act(async () => {});
        expect(result.current.flag).toBe(undefined);
        rerender({ chain: 'dogecoin-mainnet' });
        expect(result.current.flag).toBe(false);
    });

    it('never carries one chain\'s yes onto a chain that has not answered', async () => {
        const server = serverOf((chainId) => (chainId === 'dogecoin-mainnet'
            ? { ...BASE, xchainFeeAccepted: true } : { ...BASE }));
        const seen = [];
        const { result, rerender } = renderHook(({ chain }) => {
            const fee = useNativeFee(chain, { messaging: server, chainId: chain });
            seen.push([chain, fee.mandatory]);
            return fee;
        }, { initialProps: { chain: 'dogecoin-mainnet' } });
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        rerender({ chain: 'litecoin-mainnet' });
        await act(async () => {});
        expect(seen.filter(([chain]) => chain === 'litecoin-mainnet').every(([, mandatory]) => mandatory)).toBe(true);
    });

    it('restores a draft against the draft\'s own chain', async () => {
        const { result, rerender } = mount(messaging(), 'bitcoin-mainnet');
        await act(async () => {});
        act(() => result.current.setPayFeeInNativeCoin(false, 'dogecoin-mainnet'));
        expect(result.current.flag).toBe(undefined);
        rerender({ chain: 'dogecoin-mainnet' });
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        expect(result.current.flag).toBe(false);

        act(() => result.current.setPayFeeInNativeCoin(false, 'bitcoin-mainnet'));
        rerender({ chain: 'litecoin-mainnet' });
        await waitFor(() => expect(result.current.mandatory).toBe(false));
        expect(result.current.flag).toBe(true);
    });
});

describe('the schedule read', () => {
    it('is one request for every reader of a chain', async () => {
        const messaging = serverOf({ ...BASE, xchainFeeAccepted: true });
        const { result } = renderHook(() => ({
            schedule: useFeeSchedule({ messaging, chainId: 'dogecoin-mainnet' }),
            fee: useNativeFee('DOGE', { messaging, chainId: 'dogecoin-mainnet' }),
        }));
        await waitFor(() => expect(result.current.fee.mandatory).toBe(false));
        expect(result.current.schedule.gasPrice).toBe('0.00001');
        expect(messaging.getFeeSchedule).toHaveBeenCalledTimes(1);
    });

    it('is not remembered when it fails, and the rule by coin stands', async () => {
        const messaging = { getFeeSchedule: vi.fn(async () => { throw new Error('offline'); }) };
        const first = mount(messaging, 'dogecoin-mainnet');
        await settled(messaging);
        expect(first.result.current.mandatory).toBe(true);
        first.unmount();
        messaging.getFeeSchedule.mockResolvedValue({ ...BASE, xchainFeeAccepted: true });
        const second = mount(messaging, 'dogecoin-mainnet');
        await waitFor(() => expect(second.result.current.mandatory).toBe(false));
    });
});
