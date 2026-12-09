// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { checkEndpoints } from '../../../packages/core/src/flows/endpointReachability.js';

const CHAIN = { coin: 'bitcoin', networkKind: 'testnet' };

function response(body, { ok = true } = {}) {
    return { ok, json: vi.fn(async () => body) };
}

describe('checkEndpoints', () => {
    it('checks the same three service routes as the release endpoint verifier', async () => {
        const fetch = vi.fn(async (url, options) => {
            expect(options).toMatchObject({ method: 'GET', headers: { Accept: 'application/json' } });
            if (url === 'https://explorer.example/TBTC/api/status') {
                return response({ available: { TBTC: true } });
            }
            if (url === 'https://encoder.example/TBTC/status') {
                return response({ status: 'healthy', tracker_reachable: true, tracker_synced: true });
            }
            if (url === 'https://hub.example/api/v1/chain-registry') {
                return response({ descriptors: [] });
            }
            throw new Error(`unexpected URL: ${url}`);
        });

        await expect(checkEndpoints({
            explorerUrl: 'https://explorer.example/',
            encoderUrl: 'https://encoder.example/TBTC/',
            hubUrl: 'https://hub.example/TBTC',
            chain: CHAIN,
        }, { fetch })).resolves.toEqual({ ok: true, failures: [] });
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('reports a transport failure as unreachable', async () => {
        const fetch = vi.fn(async () => { throw new TypeError('fetch failed'); });

        await expect(checkEndpoints({ explorerUrl: 'https://offline.example', chain: CHAIN }, { fetch }))
            .resolves.toEqual({
                ok: false,
                failures: [{ which: 'explorer', reason: 'unreachable' }],
            });
    });

    it('reports a request that exceeds its deadline as timeout', async () => {
        const fetch = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }));

        await expect(checkEndpoints({ encoderUrl: 'https://slow.example', chain: CHAIN }, {
            fetch,
            timeoutMs: 5,
        })).resolves.toEqual({
            ok: false,
            failures: [{ which: 'encoder', reason: 'timeout' }],
        });
    });

    it('distinguishes a different explorer chain from the wrong service', async () => {
        const fetch = vi.fn(async (url) => {
            if (url.includes('other-chain')) return response({ available: { TLTC: true } });
            if (url.includes('not-encoder')) return response({ available: { TBTC: true } });
            return response({ status: 'healthy' });
        });

        await expect(checkEndpoints({
            explorerUrl: 'https://other-chain.example',
            encoderUrl: 'https://not-encoder.example',
            hubUrl: 'https://not-hub.example',
            chain: CHAIN,
        }, { fetch })).resolves.toEqual({
            ok: false,
            failures: [
                { which: 'explorer', reason: 'wrong-chain' },
                { which: 'encoder', reason: 'wrong-service' },
                { which: 'hub', reason: 'wrong-service' },
            ],
        });
    });

    it('treats an HTTP error as unreachable', async () => {
        const fetch = vi.fn(async () => response({}, { ok: false }));

        await expect(checkEndpoints({ hubUrl: 'https://hub.example', chain: CHAIN }, { fetch }))
            .resolves.toEqual({
                ok: false,
                failures: [{ which: 'hub', reason: 'unreachable' }],
            });
    });
});
