// Copyright © 2025–2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// tokenIcons.index and tokenIcons.picture read only from the explorer in force for a
// chain, take no address from the page, and refuse whatever is not a small PNG.

import { describe, expect, it, vi } from 'vitest';
import {
    createTokenIconHandlers, TOKEN_ICON_INDEX_MAX_BYTES, TOKEN_ICON_MAX_BYTES,
} from '../../../packages/extension/src/background/tokenIconFetch.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const BTC = 'bitcoin-mainnet';
const MARK = '0123456789ab';

function png(width, height = width, length = 64) {
    const bytes = new Uint8Array(length);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return bytes;
}

function deps(settings = {}) {
    return {
        chainRegistry: defaultRegistry(),
        vault: { settings: { get: async () => { if (settings instanceof Error) throw settings; return settings; } } },
    };
}

const answering = (body, init) => vi.fn(async () => new Response(body, init));
const list = (icons) => JSON.stringify({ v: 1, icons });

describe('tokenIcons.index', () => {
    it('reads the list of the chain and network from the explorer in force', async () => {
        const fetch = vi.fn(async () => new Response(list([['ARVIK', MARK]])));
        const { index } = createTokenIconHandlers({ fetch });
        expect(await index({ chainId: BTC }, deps())).toEqual({ ok: true, source: 'https://explorer.xchain.io', icons: [['ARVIK', MARK]] });
        await index({ chainId: 'dogecoin-testnet' }, deps());
        await index({ chainId: BTC }, deps({ sdkEndpoints: { [BTC]: { custom: true, explorerUrl: 'https://my.explorer.example/x/' } } }));
        expect(fetch.mock.calls.map(([url]) => url)).toEqual([
            'https://explorer.xchain.io/icon/BTC/mainnet/index.json',
            expect.stringMatching(/\/icon\/DOGE\/testnet\/index\.json$/),
            'https://my.explorer.example/x/icon/BTC/mainnet/index.json',
        ]);
        expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    });

    it('asks nobody while the settings cannot be read or the chain is unknown', async () => {
        const fetch = answering(list([]));
        const { index, picture } = createTokenIconHandlers({ fetch });
        for (const [chainId, held] of [[BTC, new Error('locked')], [BTC, null], ['nowhere-mainnet', {}], [undefined, {}]]) {
            expect((await index({ chainId }, deps(held))).ok).toBe(false);
            expect((await picture({ chainId, tick: 'ARVIK', mark: MARK }, deps(held))).ok).toBe(false);
        }
        expect(fetch).not.toHaveBeenCalled();
    });

    it('keeps only names with a proper mark', async () => {
        const { index } = createTokenIconHandlers({ fetch: answering(list([['A', MARK], ['B', ''], ['C', '../../x'], [7, MARK], null, ['D']])) });
        expect((await index({ chainId: BTC }, deps())).icons).toEqual([['A', MARK]]);
    });

    it('refuses a list that is missing, no list, or too long', async () => {
        for (const fetch of [
            answering('no', { status: 404 }), answering(png(64)), answering('{"v":2,"icons":[]}'), answering('{"v":1}'), answering('null'),
            answering('x', { headers: { 'content-length': String(TOKEN_ICON_INDEX_MAX_BYTES + 1) } }),
            answering(new Uint8Array(TOKEN_ICON_INDEX_MAX_BYTES + 1)),
            vi.fn(async () => { throw new TypeError('offline'); }),
        ]) {
            expect((await createTokenIconHandlers({ fetch }).index({ chainId: BTC }, deps())).ok).toBe(false);
        }
    });

    it('gives up on an explorer that does not answer', async () => {
        const fetch = vi.fn((url, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); }));
        expect(await createTokenIconHandlers({ fetch, timeoutMs: 5 }).index({ chainId: BTC }, deps())).toMatchObject({ ok: false });
    });
});

describe('tokenIcons.picture', () => {
    it('asks for the small file, the large file, and a name with a slash', async () => {
        const fetch = vi.fn(async (url) => new Response(png(url.includes('s=64') ? 64 : 256)));
        const { picture } = createTokenIconHandlers({ fetch });
        expect(await picture({ chainId: BTC, tick: 'ARVIK', mark: MARK }, deps()))
            .toMatchObject({ ok: true, source: 'https://explorer.xchain.io', src: expect.stringMatching(/^data:image\/png;base64,iVBORw0KGgo/) });
        expect((await picture({ chainId: BTC, tick: 'A.B C', mark: MARK, large: true }, deps())).ok).toBe(true);
        expect((await picture({ chainId: BTC, tick: 'A/../B', mark: MARK }, deps())).ok).toBe(true);
        expect(fetch.mock.calls.map(([url]) => url)).toEqual([
            `https://explorer.xchain.io/icon/BTC/mainnet/ARVIK.png?v=${MARK}&s=64`,
            `https://explorer.xchain.io/icon/BTC/mainnet/A.B%20C.png?v=${MARK}`,
            `https://explorer.xchain.io/icon/BTC/mainnet/_.png?v=${MARK}&s=64&t=A%2F..%2FB`,
        ]);
    });

    it('never asks without a mark from the list', async () => {
        const fetch = answering(png(64));
        const { picture } = createTokenIconHandlers({ fetch });
        for (const mark of [undefined, '', 'https://x', '0123456789AB', `${MARK}0`]) {
            expect((await picture({ chainId: BTC, tick: 'ARVIK', mark }, deps())).ok).toBe(false);
        }
        expect((await picture({ chainId: BTC, tick: '\ud800', mark: MARK }, deps())).ok).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('refuses anything that is not a PNG of the size asked for', async () => {
        const svg = new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(40)}</svg>`);
        for (const body of [svg, png(65), png(64, 65), png(0), png(64).slice(0, 20), png(64, 64, TOKEN_ICON_MAX_BYTES + 1)]) {
            expect((await createTokenIconHandlers({ fetch: answering(body) }).picture({ chainId: BTC, tick: 'A', mark: MARK }, deps())).ok).toBe(false);
        }
        const large = createTokenIconHandlers({ fetch: answering(png(257)) });
        expect((await large.picture({ chainId: BTC, tick: 'A', mark: MARK, large: true }, deps())).ok).toBe(false);
    });
});

describe('the host', () => {
    it('answers both routes', () => {
        const none = { list: async () => [], get: async () => null, put: async () => {} };
        const host = createBackgroundHost({
            vault: { wallets: none, accounts: none, addresses: none, signers: none, settings: none },
            chainRegistry: defaultRegistry(),
            sdkRegistry: { get: () => ({}) },
            signerPool: { get: () => null, has: () => false },
            broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
        });
        expect(host.types()).toEqual(expect.arrayContaining(['tokenIcons.index', 'tokenIcons.picture']));
    });
});
