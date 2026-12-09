// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from 'vitest';
import {
    publishHomeState,
    startWatchHost,
    stopWatchHost,
} from '../../../packages/core/src/watch/watchHost.js';

afterEach(() => {
    stopWatchHost();
});

it('publishes the latest Home state once when the watch host starts', async () => {
    const watchBridge = {
        isAvailable: vi.fn(async () => true),
        sendSnapshot: vi.fn(async () => true),
        sendImage: vi.fn(),
        sendDetail: vi.fn(),
        removeWatchData: vi.fn(),
    };
    publishHomeState({
        rows: [],
        activeByChain: {},
        inbox: [],
        settings: {
            activeNetwork: 'mainnet',
            watch: { enabled: true, showTotal: false, startIn: 'fiat' },
        },
    });

    await startWatchHost({
        target: { Capacitor: { isNativePlatform: () => true } },
        bridge: watchBridge,
        now: () => 1_700_000_000_000,
    });

    expect(watchBridge.sendSnapshot).toHaveBeenCalledOnce();
    expect(watchBridge.sendSnapshot).toHaveBeenCalledWith(expect.objectContaining({
        v: 1,
        builtAt: 1_700_000_000_000,
        rows: [],
        session: 'unlocked',
    }));
});
