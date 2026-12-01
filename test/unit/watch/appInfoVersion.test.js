// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { resolveAppInfoVersion } from '../../../packages/core/src/watch/watchBridge.js';

describe('resolveAppInfoVersion', () => {
    it('formats the installed native version and build', async () => {
        const appInfo = vi.fn(async () => ({ version: '9.8.7', build: '9080700' }));
        const getPlugin = vi.fn(() => ({ appInfo }));

        await expect(resolveAppInfoVersion('1.2.3', { getPlugin }))
            .resolves.toBe('9.8.7 (9080700)');
        expect(getPlugin).toHaveBeenCalledWith('XChainWatch', { method: 'appInfo' });
        expect(appInfo).toHaveBeenCalledOnce();
    });

    it.each([
        ['no native plugin', () => null],
        ['missing native values', () => ({ appInfo: async () => ({ version: '', build: '' }) })],
        ['native failure', () => ({ appInfo: async () => { throw new Error('unavailable'); } })],
    ])('keeps the fallback for %s', async (_label, getPlugin) => {
        await expect(resolveAppInfoVersion('1.2.3', { getPlugin }))
            .resolves.toBe('1.2.3');
    });
});
