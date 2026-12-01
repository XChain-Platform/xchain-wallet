// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    publishHomeState,
    sendWatchTestAlert,
    startWatchHost,
    stopWatchHost,
} from '../../../packages/core/src/watch/watchHost.js';

const NOW = 1_700_000_000_000;
const nativeTarget = () => ({ Capacitor: { isNativePlatform: () => true } });

function bridgeStub() {
    return {
        isAvailable: vi.fn(async () => true),
        sendSnapshot: vi.fn(async () => true),
        sendImage: vi.fn(),
        sendDetail: vi.fn(),
        removeWatchData: vi.fn(),
    };
}

function homeState(balancesFetchedAt = NOW - 1_000) {
    const rows = Array.from({ length: 5 }, (_, index) => ({
        id: `bitcoin-mainnet:T${index}`,
        chainId: 'bitcoin-mainnet',
        tick: index === 0 ? 'BTC' : `T${index}`,
        kind: index === 0 ? 'native' : 'token',
        displayName: index === 0 ? 'Bitcoin' : `Token ${index}`,
        quantity: String((index + 1) * 100_000_000),
        pendingQuantity: '0',
        divisibility: 8,
        fiatRate: index + 1,
        change24hPct: 1,
        fiatRateSource: 'market',
        address: `bc1q-watch-${index}`,
        explorerBaseUrl: '/explorer',
        balances: { confirmed: String(index + 1), pending: '0' },
    }));
    rows[0].id = 'bitcoin-mainnet:BTC';
    return {
        walletId: 'wallet-1',
        accountId: 'account-1',
        rows,
        pinnedKeys: new Set(),
        hideSmallBalances: false,
        balancesFetchedAt,
        nativePriceMap: {},
        inbox: [{
            id: 'existing-alert', family: 'orders', kind: 'order-fill',
            title: 'Order filled', body: 'Your order filled.', at: NOW - 2_000, read: false,
        }],
    };
}

const entry = {
    id: `watch-test-${NOW}`,
    family: 'priceAlerts',
    kind: 'price-alert',
    title: 'Test alert',
    body: 'Your watch is getting alerts.',
    at: NOW,
    read: false,
};

describe('watchHost test alert', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        stopWatchHost();
        vi.useRealTimers();
    });

    it('keeps Home balances and the test alert until its 15 minute expiry', async () => {
        let now = NOW;
        const watchBridge = bridgeStub();
        const setTimer = vi.fn((callback, delay) => setTimeout(callback, delay));
        const clearTimer = vi.fn((timer) => clearTimeout(timer));

        expect(sendWatchTestAlert(entry)).toBe(false);
        expect(watchBridge.sendSnapshot).not.toHaveBeenCalled();

        await startWatchHost({
            target: nativeTarget(),
            bridge: watchBridge,
            now: () => now,
            setTimer,
            clearTimer,
        });
        expect(sendWatchTestAlert(entry)).toBe(false);
        expect(watchBridge.sendSnapshot).not.toHaveBeenCalled();

        publishHomeState(homeState());
        const originalSnapshot = watchBridge.sendSnapshot.mock.calls[0][0];
        expect(originalSnapshot.rows).toHaveLength(5);

        expect(sendWatchTestAlert(entry)).toBe(true);
        expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(2);
        expect(watchBridge.sendSnapshot.mock.calls[1][0]).toMatchObject({
            rows: originalSnapshot.rows,
            inbox: [entry, homeState().inbox[0]],
        });

        publishHomeState(homeState(NOW));
        expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(2);
        now += 30_000;
        vi.advanceTimersByTime(30_000);
        expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(3);
        expect(watchBridge.sendSnapshot.mock.calls[2][0].inbox[0]).toEqual(entry);

        now = entry.at + (15 * 60 * 1000);
        publishHomeState(homeState(NOW + 1));
        expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(4);
        expect(watchBridge.sendSnapshot.mock.calls[3][0].inbox).toEqual(homeState().inbox);

        stopWatchHost();
        expect(sendWatchTestAlert(entry)).toBe(false);
        expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(4);
    });

    it('clears a held test alert when a new host starts', async () => {
        const firstBridge = bridgeStub();
        await startWatchHost({ target: nativeTarget(), bridge: firstBridge, now: () => NOW });
        publishHomeState(homeState());
        expect(sendWatchTestAlert(entry)).toBe(true);

        const secondBridge = bridgeStub();
        await startWatchHost({ target: nativeTarget(), bridge: secondBridge, now: () => NOW });
        publishHomeState(homeState(NOW));

        expect(secondBridge.sendSnapshot).toHaveBeenCalledOnce();
        expect(secondBridge.sendSnapshot.mock.calls[0][0].inbox).toEqual(homeState().inbox);
    });
});
