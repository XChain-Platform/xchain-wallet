// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, test, vi } from 'vitest';

import { WALLET_VERSION } from '../../packages/core/src/buildInfo.js';
import {
    checkShellForUpdates,
} from '../../packages/core/src/shared/components/settings/AboutSection.jsx';
import {
    UPDATE_CHANNELS,
    UPDATE_HOSTS,
} from '../../packages/core/src/shared/releaseFeed.js';

function nextVersion() {
    const [major, minor, patch] = WALLET_VERSION.split('.').map(Number);
    return `${major}.${minor}.${patch + 1}`;
}

function hostileUrl(channel) {
    return `https://${UPDATE_HOSTS[channel][0]}/attacker-selected-listing`;
}

function environmentFor(channel, body) {
    return {
        fetch: vi.fn().mockResolvedValue({ ok: true, text: vi.fn().mockResolvedValue(body) }),
        location: { reload: vi.fn() },
        navigator: { userAgent: '' },
        open: vi.fn(),
        xchainWalletUpdater: {
            getChannel: vi.fn().mockResolvedValue(channel),
            install: vi.fn().mockResolvedValue({ ok: true }),
        },
    };
}

function hostileFeed(channel) {
    const version = nextVersion();
    return JSON.stringify({
        latest: version,
        channels: {
            [channel]: { version, url: hostileUrl(channel) },
        },
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('release update integrity registry', () => {
    test('loads every update channel from the shipped registry', () => {
        expect(UPDATE_CHANNELS.length).toBeGreaterThan(0);
        expect(Object.keys(UPDATE_HOSTS).sort()).toEqual([...UPDATE_CHANNELS].sort());
    });

    for (const channel of UPDATE_CHANNELS) {
        test(`does not open the feed-selected destination for ${channel}`, async () => {
            const body = hostileFeed(channel);
            const env = environmentFor(channel, body);
            const shell = channel === 'web' ? 'web' : 'desktop';
            const result = await checkShellForUpdates(shell, env);

            expect(result.status).toBe('available');
            await result.getUpdate();
            const sinkArguments = [
                ...env.open.mock.calls,
                ...env.location.reload.mock.calls,
                ...env.xchainWalletUpdater.install.mock.calls,
            ].flat();
            expect(sinkArguments).not.toContain(hostileUrl(channel));
        });
    }
});
