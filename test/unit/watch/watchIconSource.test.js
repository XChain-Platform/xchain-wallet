// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { watchIconSource } from '../../../packages/core/src/watch/watchIconSource.js';
import { fetchWatchImage, WATCH_IMAGE_GLYPH } from '../../../packages/core/src/watch/watchImages.js';

describe('watchIconSource', () => {
    it('uses the bundled chain icon for a native coin', () => {
        const icon = watchIconSource({ kind: 'native', chainId: 'bitcoin-mainnet', tick: 'BTC' });
        expect(icon.bundled).toBe(true);
        expect(icon.url).toContain('bitcoin-mainnet-icon-20.png');
    });

    it('uses a token image when the token has one', () => {
        expect(watchIconSource({ kind: 'token', chainId: 'bitcoin-mainnet', tick: 'PEPE', imageUrl: 'https://img.example/pepe.png' }))
            .toEqual({ url: 'https://img.example/pepe.png', bundled: false });
    });

    it('uses the bundled platform token icon when the platform token has no image', () => {
        const icon = watchIconSource({ kind: 'token', chainId: 'bitcoin-mainnet', tick: 'XCHAIN' });
        expect(icon.bundled).toBe(true);
        expect(icon.url).toContain('xchain-token-500.png');
    });

    it('returns null for a token with no image and an unmapped native chain', () => {
        expect(watchIconSource({ kind: 'token', chainId: 'bitcoin-mainnet', tick: 'NOPE' })).toBeNull();
        expect(watchIconSource({ kind: 'native', chainId: 'unknown-chain', tick: 'UNK' })).toBeNull();
        expect(watchIconSource(null)).toBeNull();
    });
});

describe('fetchWatchImage bundled artwork', () => {
    it('loads bundled artwork with metadata fetching off and remote images still gated', async () => {
        const fetchImpl = vi.fn(async () => ({ ok: true, blob: async () => 'bytes' }));
        const settings = { privacy: { metadataFetchEnabled: false, torRouting: true } };

        await expect(fetchWatchImage({ source: 'capacitor://localhost/assets/btc.png', settings, bundled: true, fetchImpl }))
            .resolves.toBe('bytes');
        await expect(fetchWatchImage({ source: 'https://img.example/pepe.png', settings, fetchImpl }))
            .resolves.toBe(WATCH_IMAGE_GLYPH);
        expect(fetchImpl).toHaveBeenCalledOnce();
    });
});
