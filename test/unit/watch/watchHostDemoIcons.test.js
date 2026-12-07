// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The watch drew letters for every coin and token on a real Pixel Watch: the phone
// never sent it an icon. These pin the phone side of that path with the demo wallet's
// own rows: coins with bundled icons, inline SVG token tiles, and the platform token.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_TOKEN_ICONS } from '../../../packages/core/src/flows/demoFixtures.js';
import {
    publishHomeState,
    resendWatchArtwork,
    startWatchHost,
    stopWatchHost,
} from '../../../packages/core/src/watch/watchHost.js';
import { fetchWatchImage } from '../../../packages/core/src/watch/watchImages.js';

const target = { Capacitor: { isNativePlatform: () => true } };

function bridge() {
    return {
        isAvailable: vi.fn(async () => true),
        sendSnapshot: vi.fn(async () => true),
        sendImage: vi.fn(async () => true),
        sendDetail: vi.fn(async () => true),
        removeWatchData: vi.fn(),
    };
}

const coin = (chainId, tick, displayName) => ({
    chainId, tick, kind: 'native', displayName, quantity: '12345678', divisibility: 8, fiatRate: 95000,
});
const token = (tick, displayName, imageUrl) => ({
    chainId: 'bitcoin-mainnet', tick, kind: 'token', displayName, quantity: '100', divisibility: 0, fiatRate: 0.5, imageUrl,
});

function demoState(extra = {}) {
    return {
        walletId: 'demo',
        session: 'unlocked',
        // The demo wallet leaves metadata fetching off.
        settings: { watch: { enabled: true }, privacy: { metadataFetchEnabled: false } },
        rows: [
            coin('bitcoin-mainnet', 'BTC', 'Bitcoin'),
            coin('litecoin-mainnet', 'LTC', 'Litecoin'),
            coin('dogecoin-mainnet', 'DOGE', 'Dogecoin'),
            token('EXAMPLE', 'Example Token', DEMO_TOKEN_ICONS.EXAMPLE),
            token('XCHAIN', 'XChain'),
        ],
        tokenPrices: null,
        nativePriceMap: {},
        ...extra,
    };
}

/** A raster stand-in that names each source by a stable hash; while `hold` is set it waits for release. */
function raster() {
    const hashes = new Map();
    const waiting = [];
    const control = { hold: false };
    const rasterIcon = vi.fn(async (source) => {
        if (control.hold) await new Promise((resolve) => waiting.push(resolve));
        const key = source instanceof Blob ? `${source.type}:${await source.text()}` : String(source);
        if (!hashes.has(key)) hashes.set(key, String(hashes.size + 1).padStart(64, '0'));
        return { kind: 'image', hash: hashes.get(key), name: 'icon.png', blob: new Blob(['png']) };
    });
    control.rasterIcon = rasterIcon;
    control.release = (count = waiting.length) => waiting.splice(0, count).forEach((resolve) => resolve());
    control.releaseNewest = (count) => waiting.splice(-count).forEach((resolve) => resolve());
    return control;
}

// Bundled icons resolve to file: URLs under test; read them as the app would read its own asset.
const fetchImage = (args) => fetchWatchImage({
    ...args,
    fetchImpl: async (source) => ({ ok: true, blob: async () => new Blob([String(source)], { type: 'image/png' }) }),
});

const lastSnapshot = (watchBridge) => watchBridge.sendSnapshot.mock.calls.at(-1)[0];
const iconHashes = (snapshot) => Object.fromEntries(snapshot.rows.map((row) => [row.tick, row.iconHash]));

describe('watch host icons for the demo wallet', () => {
    afterEach(() => stopWatchHost());

    it('sends a real icon for every coin, the inline SVG token and the platform token', async () => {
        const watchBridge = bridge();
        const { rasterIcon } = raster();
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });

        publishHomeState(demoState());
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));

        const svgSource = rasterIcon.mock.calls.map(([source]) => source).find((source) => source?.type === 'image/svg+xml');
        expect(await svgSource.text()).toContain('<svg');
        expect(watchBridge.sendDetail.mock.calls.map(([detail]) => detail.tokenId)).toEqual([
            'bitcoin-mainnet:BTC',
            'litecoin-mainnet:LTC',
            'dogecoin-mainnet:DOGE',
            'bitcoin-mainnet:EXAMPLE',
            'bitcoin-mainnet:XCHAIN',
        ]);
        await vi.waitFor(() => expect(Object.values(iconHashes(lastSnapshot(watchBridge))).every(Boolean)).toBe(true));
    });

    it('still sends the icons when a newer publish lands before the icon pass finishes', async () => {
        // A slow phone that republishes faster than it rasters used to throw every pass away.
        const watchBridge = bridge();
        const icons = raster();
        icons.hold = true;
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon: icons.rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });

        publishHomeState(demoState());
        await vi.waitFor(() => expect(icons.rasterIcon).toHaveBeenCalledTimes(5));
        publishHomeState(demoState({ balancesFetchedAt: 2 }));
        await vi.waitFor(() => expect(icons.rasterIcon).toHaveBeenCalledTimes(10));
        // Only the first pass finishes; the newer one is still running.
        icons.release(5);

        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));
        await vi.waitFor(() => expect(iconHashes(lastSnapshot(watchBridge)).BTC).toMatch(/^0+\d+$/));
    });

    it('never lets a late older pass overwrite a newer detail', async () => {
        const watchBridge = bridge();
        const icons = raster();
        icons.hold = true;
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon: icons.rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });
        const prices = (sparkline) => ({ 'bitcoin-mainnet': { sparkline, change24hPct: 1 } });

        publishHomeState(demoState({ nativePriceMap: prices([1, 2]) }));
        await vi.waitFor(() => expect(icons.rasterIcon).toHaveBeenCalledTimes(5));
        publishHomeState(demoState({ nativePriceMap: prices([3, 4, 5]) }));
        await vi.waitFor(() => expect(icons.rasterIcon).toHaveBeenCalledTimes(10));

        icons.releaseNewest(5);
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));
        icons.release();
        await new Promise((resolve) => setTimeout(resolve, 20));

        const btcCharts = watchBridge.sendDetail.mock.calls
            .map(([detail]) => detail)
            .filter((detail) => detail.tokenId === 'bitcoin-mainnet:BTC')
            .map((detail) => detail.chart.points);
        expect(btcCharts).toEqual([[3, 4, 5]]);
    });

    it('keeps the icon hashes in the snapshot sent for a later publish', async () => {
        const watchBridge = bridge();
        const icons = raster();
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon: icons.rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });

        publishHomeState(demoState());
        await vi.waitFor(() => expect(iconHashes(lastSnapshot(watchBridge)).BTC).toBeTruthy());
        const sent = watchBridge.sendSnapshot.mock.calls.length;
        // The next icon pass is still running when the refreshed balances go out.
        icons.hold = true;

        publishHomeState(demoState({ balancesFetchedAt: 99 }));
        await vi.waitFor(() => expect(watchBridge.sendSnapshot.mock.calls.length).toBeGreaterThan(sent));
        const next = watchBridge.sendSnapshot.mock.calls.slice(sent).map(([snapshot]) => snapshot);
        for (const snapshot of next) expect(Object.values(iconHashes(snapshot)).every(Boolean)).toBe(true);
    });

    it('sends the icons again when the watch reports in, as after a reinstall', async () => {
        const watchBridge = bridge();
        const { rasterIcon } = raster();
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });

        publishHomeState(demoState());
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));

        // The same state again sends nothing new: each image goes once per phone session.
        publishHomeState(demoState());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(watchBridge.sendImage).toHaveBeenCalledTimes(5);

        expect(resendWatchArtwork()).toBe(true);
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(10));
        expect(watchBridge.sendDetail).toHaveBeenCalledTimes(10);
    });

    it('sends once for the two reports a starting watch makes, and again after a pause', async () => {
        const watchBridge = bridge();
        const { rasterIcon } = raster();
        let clock = 1_000_000;
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon, now: () => clock, setTimer: (fn) => setTimeout(fn, 0) });

        publishHomeState(demoState());
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));

        resendWatchArtwork();
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(10));
        clock += 5_000;
        resendWatchArtwork();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(watchBridge.sendImage).toHaveBeenCalledTimes(10);

        clock += 60_000;
        resendWatchArtwork();
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(15));
    });

    it('keeps the other icons when one row throws', async () => {
        const watchBridge = bridge();
        const { rasterIcon } = raster();
        await startWatchHost({ target, bridge: watchBridge, fetchImage, rasterIcon, setTimer: (fn) => setTimeout(fn, 0) });
        // Reading one chain's price history throws; only that chain's token row is affected.
        const tokenPrices = {
            get(key) {
                if (key === 'dogecoin-mainnet|hour') throw new Error('bad price entry');
                return undefined;
            },
        };
        const state = demoState({ tokenPrices });
        state.rows = [...state.rows, { ...token('BROKEN', 'Broken'), chainId: 'dogecoin-mainnet' }];

        publishHomeState(state);
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledTimes(5));
        expect(watchBridge.sendDetail.mock.calls.map(([detail]) => detail.tokenId))
            .not.toContain('dogecoin-mainnet:BROKEN');
    });

    it('does nothing when the watch has not been started', () => {
        expect(resendWatchArtwork()).toBe(false);
    });
});
