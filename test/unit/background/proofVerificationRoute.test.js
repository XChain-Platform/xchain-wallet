// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

function proofHost(verifyAction) {
    return createBackgroundHost({
        vault: {},
        chainRegistry: {},
        sdkRegistry: {
            get: () => ({
                light: { verifyAction, getPinnedCheckpoint: () => null },
                explorer: { baseUrl: 'https://explorer.example.test', coin: 'RBTC' },
            }),
        },
        signerPool: {},
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

function verify(host) {
    return host.handle({
        type: 'history.verify',
        request: { chainId: 'bitcoin-regtest', actionIndex: 662 },
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('background action proof verification route', () => {
    it('carries an HTTP 429 retry classification and Retry-After through the service worker result', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: false,
            status: 429,
            headers: new Headers({ 'Retry-After': '45' }),
        })));
        const host = proofHost(async ({ fetchImpl }) => {
            const response = await fetchImpl('https://explorer.example.test/proof');
            throw Object.assign(new Error(`LightClient: explorer returned HTTP ${response.status}`), {
                status: response.status,
            });
        });

        const response = await verify(host);

        expect(response).toMatchObject({
            ok: true,
            result: {
                status: 'unavailable',
                reason: 'LightClient: explorer returned HTTP 429',
                retryable: true,
                retryAfterMs: 45_000,
            },
        });
    });

    it.each([500, 503, 599])('carries HTTP %i as a retryable service worker result', async (status) => {
        const host = proofHost(async () => {
            throw Object.assign(new Error(`LightClient: explorer returned HTTP ${status}`), { status });
        });

        expect(await verify(host)).toMatchObject({
            ok: true,
            result: { status: 'unavailable', retryable: true },
        });
    });

    it.each([
        ['a network error', Object.assign(new TypeError('fetch failed'), { code: 'ERR_NETWORK' })],
        ['a timeout', Object.assign(new Error('request timed out'), { name: 'TimeoutError' })],
    ])('carries %s as a retryable service worker result', async (_label, error) => {
        const host = proofHost(async () => { throw error; });

        expect(await verify(host)).toMatchObject({
            ok: true,
            result: { status: 'unavailable', retryable: true },
        });
    });

    it('does not classify a permanent HTTP refusal as retryable', async () => {
        const host = proofHost(async () => {
            throw Object.assign(new Error('LightClient: explorer returned HTTP 404'), { status: 404 });
        });

        const response = await verify(host);

        expect(response).toMatchObject({ ok: true, result: { status: 'unavailable' } });
        expect(response.result).not.toHaveProperty('retryable');
    });
});
