// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeadlineWatcher } from '../../../packages/core/src/notifications/DeadlineWatcher.js';
import { DispenserEscrowWatcher } from '../../../packages/core/src/notifications/DispenserEscrowWatcher.js';
import { GovernancePollWatcher } from '../../../packages/core/src/notifications/GovernancePollWatcher.js';
import { PriceAlertWatcher } from '../../../packages/core/src/notifications/PriceAlertWatcher.js';
import { EXPLORER_BACKGROUND_REQUEST } from '../../../packages/core/src/sdk/explorerRateLimit.js';

const INTERVAL_MS = 60_000;

function setVisibility(value) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
}

function watcherFactories() {
    const commonAddresses = {
        getActiveAddresses: vi.fn(async () => []),
        getSdkForChain: vi.fn(),
        getSettings: vi.fn(async () => ({})),
        notify: vi.fn(),
        intervalMs: INTERVAL_MS,
    };
    return [
        ['deadline', () => new DeadlineWatcher({ ...commonAddresses })],
        ['dispenser', () => new DispenserEscrowWatcher({ ...commonAddresses })],
        ['governance', () => new GovernancePollWatcher({ ...commonAddresses })],
        ['price', () => new PriceAlertWatcher({
            getNativePrices: vi.fn(),
            listArmedAlerts: vi.fn(async () => []),
            getSettings: vi.fn(async () => ({})),
            notify: vi.fn(),
            markTriggered: vi.fn(),
            intervalMs: INTERVAL_MS,
        })],
    ];
}

beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('background watcher scheduling', () => {
    it.each(watcherFactories())('%s delays cold-open work but keeps polling while hidden', async (_name, makeWatcher) => {
        const watcher = makeWatcher();
        const poll = vi.spyOn(watcher, 'pollOnce').mockResolvedValue();

        watcher.start();
        await vi.advanceTimersByTimeAsync(7_999);
        expect(poll).not.toHaveBeenCalled();

        setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(1);
        expect(poll).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS - 8_000);
        expect(poll).toHaveBeenCalledTimes(2);

        setVisibility('visible');
        await Promise.resolve();
        expect(poll).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(poll).toHaveBeenCalledTimes(3);
        watcher.stop();
    });

    it('runs the first visible cycle after eight seconds, not on start', async () => {
        const watcher = new DeadlineWatcher({
            getActiveAddresses: vi.fn(async () => []),
            getSdkForChain: vi.fn(),
            getSettings: vi.fn(async () => ({})),
            notify: vi.fn(),
            intervalMs: INTERVAL_MS,
        });
        const poll = vi.spyOn(watcher, 'pollOnce').mockResolvedValue();

        watcher.start();
        await vi.advanceTimersByTimeAsync(7_999);
        expect(poll).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(poll).toHaveBeenCalledTimes(1);
        watcher.stop();
    });
});

describe('governance watcher request count', () => {
    async function runBalancePath(addressCount, batch) {
        const addresses = Array.from({ length: addressCount }, (_value, index) => ({
            address: `address-${index}`,
            chainId: 'bitcoin-mainnet',
            label: 'Bitcoin',
        }));
        const state = { polls: [] };
        const getPolls = vi.fn(async () => state.polls);
        const getBalances = vi.fn(async () => [{ tick: 'GOV', quantity: '1' }]);
        const getBalancesBatch = vi.fn(async (requested) => Object.fromEntries(requested.map((address) => [
            address,
            { balances: [{ tick: 'GOV', quantity: '1' }], address: {}, error: null },
        ])));
        const sdk = {
            getPolls,
            getBalances,
            ...(batch ? { getBalancesBatch } : {}),
        };
        const notify = vi.fn();
        const watcher = new GovernancePollWatcher({
            getActiveAddresses: vi.fn(async () => addresses),
            getSdkForChain: vi.fn(() => sdk),
            getSettings: vi.fn(async () => ({})),
            notify,
        });

        await watcher.pollOnce();
        state.polls = [{ action_index: 1, tick: 'GOV', poll_status: 'open' }];
        await watcher.pollOnce();

        return {
            networkCalls: getPolls.mock.calls.length
                + getBalances.mock.calls.length
                + getBalancesBatch.mock.calls.length,
            balanceCalls: getBalances.mock.calls.length + getBalancesBatch.mock.calls.length,
            notify,
        };
    }

    it('replaces per-address balance reads with one batch request', async () => {
        const before = await runBalancePath(10, false);
        const after = await runBalancePath(10, true);
        const afterTwoRows = await runBalancePath(2, true);

        expect(before.networkCalls).toBe(12);
        expect(after.networkCalls).toBe(3);
        expect(before.balanceCalls).toBe(10);
        expect(after.balanceCalls).toBe(1);
        expect(afterTwoRows.balanceCalls).toBe(1);
        expect(before.notify).toHaveBeenCalledTimes(1);
        expect(after.notify).toHaveBeenCalledTimes(1);
    });

    it('marks its explorer polls as background work', async () => {
        const getPolls = vi.fn(async () => []);
        const watcher = new GovernancePollWatcher({
            getActiveAddresses: vi.fn(async () => [{
                address: 'address-1',
                chainId: 'bitcoin-mainnet',
                label: 'Bitcoin',
            }]),
            getSdkForChain: vi.fn(() => ({ getPolls })),
            getSettings: vi.fn(async () => ({})),
            notify: vi.fn(),
        });

        await watcher.pollOnce();

        expect(getPolls).toHaveBeenCalledWith(
            'open',
            'status',
            expect.objectContaining(EXPLORER_BACKGROUND_REQUEST),
        );
    });
});

describe('per-address fallback concurrency', () => {
    it('runs dispenser listing reads four at a time instead of serially', async () => {
        const addresses = Array.from({ length: 9 }, (_value, index) => ({
            address: `address-${index}`,
            chainId: 'bitcoin-mainnet',
            label: 'Bitcoin',
        }));
        let active = 0;
        let peak = 0;
        const releases = [];
        const getDispensers = vi.fn(() => new Promise((resolve) => {
            active += 1;
            peak = Math.max(peak, active);
            releases.push(() => {
                active -= 1;
                resolve({ data: [] });
            });
        }));
        const watcher = new DispenserEscrowWatcher({
            getActiveAddresses: vi.fn(async () => addresses),
            getSdkForChain: vi.fn(() => ({ getDispensers, getAction: vi.fn() })),
            getSettings: vi.fn(async () => ({})),
            notify: vi.fn(),
        });

        const poll = watcher.pollOnce();
        for (let step = 0; step < 4; step += 1) await Promise.resolve();
        expect(getDispensers).toHaveBeenCalledTimes(4);
        expect(peak).toBe(4);

        while (getDispensers.mock.calls.length < addresses.length) {
            const wave = releases.splice(0);
            for (const release of wave) release();
            for (let step = 0; step < 4; step += 1) await Promise.resolve();
        }
        for (const release of releases.splice(0)) release();
        await poll;

        expect(getDispensers).toHaveBeenCalledTimes(9);
        expect(peak).toBe(4);
    });
});
