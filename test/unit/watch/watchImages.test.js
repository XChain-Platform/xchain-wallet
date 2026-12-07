// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it, vi } from 'vitest';
import {
    fetchWatchImage,
    WATCH_IMAGE_GLYPH,
} from '../../../packages/core/src/watch/watchImages.js';

const remoteSource = 'remote-token-image';

// jsdom's Blob has no text(), so read it the way a page without it would.
const blobText = (blob) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(blob);
});

function settings(privacy = {}) {
    return {
        privacy: {
            metadataFetchEnabled: true,
            torRouting: false,
            ...privacy,
        },
    };
}

describe('fetchWatchImage', () => {
    it('fetches allowed artwork in CORS mode and returns its blob', async () => {
        const blob = new Blob(['image'], { type: 'image/png' });
        const fetchImpl = vi.fn(async () => ({ ok: true, blob: async () => blob }));

        await expect(fetchWatchImage({
            source: remoteSource,
            settings: settings(),
            fetchImpl,
        })).resolves.toBe(blob);
        expect(fetchImpl).toHaveBeenCalledWith(remoteSource, { mode: 'cors' });
    });

    it.each([
        ['metadata fetching is off', settings({ metadataFetchEnabled: false })],
        ['metadata fetching is missing', { privacy: { torRouting: false } }],
        ['metadata fetching is undefined', settings({ metadataFetchEnabled: undefined })],
        ['privacy settings are missing', {}],
        ['settings have not loaded', undefined],
        ['Tor routing is on', settings({ torRouting: true })],
    ])('refuses remote artwork when %s', async (_case, walletSettings) => {
        const fetchImpl = vi.fn();

        await expect(fetchWatchImage({
            source: remoteSource,
            settings: walletSettings,
            fetchImpl,
        })).resolves.toBe(WATCH_IMAGE_GLYPH);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('reads inline artwork from the row without a request, whatever the metadata setting', async () => {
        // A data: URI makes no request, so the phone list shows it with metadata off; the
        // watch draws it too. It is never fetched: the page's connect-src refuses data:.
        const fetchImpl = vi.fn();

        const png = await fetchWatchImage({
            source: 'data:image/png;base64,aW1hZ2U=',
            settings: settings({ metadataFetchEnabled: false }),
            fetchImpl,
        });
        expect(png).toBeInstanceOf(Blob);
        expect(png.type).toBe('image/png');
        expect(await blobText(png)).toBe('image');

        const svgText = '<svg xmlns="http://www.w3.org/2000/svg"><text>EX</text></svg>';
        const svg = await fetchWatchImage({
            source: `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`,
            settings: undefined,
            fetchImpl,
        });
        expect(svg.type).toBe('image/svg+xml');
        expect(await blobText(svg)).toBe(svgText);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it.each([
        ['a non-image type', 'data:text/html,<b>x</b>'],
        ['broken base64', 'data:image/png;base64,%%%'],
        ['an empty body', 'data:image/png;base64,'],
    ])('returns the glyph for inline artwork with %s', async (_case, source) => {
        const fetchImpl = vi.fn();
        await expect(fetchWatchImage({ source, settings: settings(), fetchImpl }))
            .resolves.toBe(WATCH_IMAGE_GLYPH);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it.each([
        ['the source is empty', '', settings()],
        ['fetch is unavailable', remoteSource, settings(), null],
    ])('returns the glyph without fetching when %s', async (_case, source, walletSettings, fetchImpl = vi.fn()) => {
        await expect(fetchWatchImage({
            source,
            settings: walletSettings,
            fetchImpl,
        })).resolves.toBe(WATCH_IMAGE_GLYPH);
        if (fetchImpl) expect(fetchImpl).not.toHaveBeenCalled();
    });

    it.each([
        ['the request rejects', async () => { throw new Error('offline'); }],
        ['the response is not successful', async () => ({ ok: false })],
        ['reading the blob rejects', async () => ({
            ok: true,
            blob: async () => { throw new Error('bad body'); },
        })],
    ])('returns the glyph when %s', async (_case, implementation) => {
        await expect(fetchWatchImage({
            source: remoteSource,
            settings: settings(),
            fetchImpl: vi.fn(implementation),
        })).resolves.toBe(WATCH_IMAGE_GLYPH);
    });
});
