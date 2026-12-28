// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWatchSync } from '../../../packages/core/src/watch/watchSync.js';

async function settle() {
    await Promise.resolve();
    await Promise.resolve();
}

function bridgeWith(sendSnapshot) {
    return {
        sendSnapshot,
        sendImage: vi.fn(),
        sendDetail: vi.fn(),
        removeWatchData: vi.fn(),
    };
}

describe('createWatchSync failed snapshot retry', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(1_000);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('retries an unchanged snapshot and records its hash only after success', async () => {
        const bridge = bridgeWith(vi.fn()
            .mockRejectedValueOnce(new Error('session not activated'))
            .mockResolvedValueOnce(true));
        const sync = createWatchSync({ bridge });
        const first = { v: 1, builtAt: 1_000, balancesAt: 10, settings: {} };

        expect(sync.sendSnapshot(first)).toBe(true);
        await settle();
        expect(sync.sendSnapshot({ ...first, builtAt: 2_000 })).toBe(true);

        await vi.advanceTimersByTimeAsync(250);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
        expect(bridge.sendSnapshot).toHaveBeenLastCalledWith({ ...first, builtAt: 2_000 });

        expect(sync.sendSnapshot({ ...first, builtAt: 3_000 })).toBe(false);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
    });

    it('retries a resolved false result from the native bridge', async () => {
        const bridge = bridgeWith(vi.fn()
            .mockResolvedValueOnce(false)
            .mockResolvedValueOnce(true));
        const sync = createWatchSync({ bridge });
        const current = { v: 1, builtAt: 1_000, balancesAt: 10, settings: {} };

        sync.sendSnapshot(current);
        await vi.advanceTimersByTimeAsync(250);

        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
        expect(sync.sendSnapshot({ ...current, builtAt: 2_000 })).toBe(false);
    });

    it('bounds retries and restarts a pending failure when availability changes', async () => {
        const bridge = bridgeWith(vi.fn().mockResolvedValue(false));
        const sync = createWatchSync({ bridge });

        sync.sendSnapshot({ v: 1, builtAt: 1_000, balancesAt: 10, settings: {} });
        await vi.advanceTimersByTimeAsync(4_250);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(4);
        expect(vi.getTimerCount()).toBe(0);

        expect(sync.watchState({ appVersion: '900.0.0' })).toBe(true);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(5);
        await settle();

        sync.setActivated(false);
        sync.setActivated(true);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(6);

        sync.cancel();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not accelerate unsent or resend delivered snapshots on new state', async () => {
        const bridge = bridgeWith(vi.fn().mockResolvedValue(true));
        const sync = createWatchSync({ bridge });
        const first = { v: 1, builtAt: 1_000, balancesAt: 10, settings: {} };

        sync.sendSnapshot(first);
        await settle();
        sync.sendSnapshot({ ...first, balancesAt: 20 });

        sync.setReachable(true);
        sync.setReachable(false);
        sync.setActivated(false);
        sync.setActivated(true);
        expect(sync.watchState({ appVersion: '900.0.0' })).toBe(true);
        expect(bridge.sendSnapshot).toHaveBeenCalledOnce();

        await vi.advanceTimersByTimeAsync(30_000);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
        await settle();

        sync.setReachable(false);
        sync.setActivated(false);
        sync.setActivated(true);
        expect(sync.watchState({ appVersion: '900.0.1' })).toBe(true);
        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
    });

    it('keeps the established false-to-true reachability resend', async () => {
        const bridge = bridgeWith(vi.fn().mockResolvedValue(true));
        const sync = createWatchSync({ bridge });

        sync.sendSnapshot({ v: 1, builtAt: 1_000, balancesAt: 10, settings: {} });
        await settle();
        sync.setReachable(false);
        sync.setReachable(true);
        await vi.advanceTimersByTimeAsync(30_000);

        expect(bridge.sendSnapshot).toHaveBeenCalledTimes(2);
    });
});
