// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    publishHomeState,
    startWatchHost,
    stopWatchHost,
} from '../../../packages/core/src/watch/watchHost.js';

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

function row(tick, imageUrl) {
    return {
        chainId: 'bitcoin-mainnet',
        tick,
        kind: 'token',
        displayName: tick,
        quantity: '1',
        divisibility: 0,
        fiatRate: 1,
        imageUrl,
    };
}

describe('watchHost details', () => {
    afterEach(() => stopWatchHost());

    it('sends each priced token detail and each distinct icon hash once', async () => {
        const watchBridge = bridge();
        const rasterIcon = vi.fn(async () => ({
            kind: 'image',
            hash: 'shared-icon-hash',
            name: 'shared-icon-hash.png',
            blob: new Blob(['icon'], { type: 'image/png' }),
        }));
        await startWatchHost({
            target,
            bridge: watchBridge,
            fetchImage: vi.fn(async () => new Blob(['source'])),
            rasterIcon,
        });
        const tokenPrices = new Map([['bitcoin-mainnet|hour', {
            byTick: new Map([
                ['ONE', { oracle: [[1, 1], [2, 2]] }],
                ['TWO', { oracle: [[1, 3], [2, 4]] }],
            ]),
            coinOracle: null,
        }]]);
        const state = {
            rows: [row('ONE', 'one.png'), row('TWO', 'two.png')],
            tokenPrices,
            settings: {
                privacy: { metadataFetchEnabled: true, torRouting: false },
                watch: { enabled: true },
            },
        };

        publishHomeState(state);
        await vi.waitFor(() => expect(watchBridge.sendDetail).toHaveBeenCalledTimes(2));

        expect(watchBridge.sendDetail.mock.calls.map(([detail]) => detail)).toEqual([
            expect.objectContaining({
                tokenId: 'bitcoin-mainnet:ONE',
                artworkHash: 'shared-icon-hash',
                chart: { points: [1, 2], up: true },
            }),
            expect.objectContaining({
                tokenId: 'bitcoin-mainnet:TWO',
                artworkHash: 'shared-icon-hash',
                chart: { points: [3, 4], up: true },
            }),
        ]);
        expect(watchBridge.sendImage).toHaveBeenCalledOnce();

        publishHomeState(state);
        await vi.waitFor(() => expect(rasterIcon).toHaveBeenCalledTimes(4));
        expect(watchBridge.sendDetail).toHaveBeenCalledTimes(2);
        expect(watchBridge.sendImage).toHaveBeenCalledOnce();
    });

    it('sends the bundled chain icon for a native coin even with metadata fetching off', async () => {
        const watchBridge = bridge();
        const fetchImage = vi.fn(async () => new Blob(['source']));
        await startWatchHost({
            target,
            bridge: watchBridge,
            fetchImage,
            rasterIcon: vi.fn(async () => ({
                kind: 'image',
                hash: 'btc-icon-hash',
                name: 'btc-icon-hash.png',
                blob: new Blob(['icon'], { type: 'image/png' }),
            })),
        });

        publishHomeState({
            rows: [{ ...row('BTC', null), kind: 'native' }],
            settings: {
                privacy: { metadataFetchEnabled: false, torRouting: false },
                watch: { enabled: true },
            },
        });
        await vi.waitFor(() => expect(watchBridge.sendImage).toHaveBeenCalledOnce());

        expect(fetchImage).toHaveBeenCalledWith(expect.objectContaining({
            source: expect.stringContaining('bitcoin-mainnet-icon-20.png'),
            bundled: true,
        }));
        await vi.waitFor(() => expect(watchBridge.sendDetail).toHaveBeenCalledWith(
            expect.objectContaining({ tokenId: 'bitcoin-mainnet:BTC', artworkHash: 'btc-icon-hash' }),
        ));
    });
});
