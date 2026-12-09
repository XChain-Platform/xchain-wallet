// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { completeBalancePages } from '../../../packages/core/src/flows/balancePages.js';
import { EXPLORER_RATE_LIMIT_DEFAULTS } from '../../../packages/core/src/sdk/explorerRateLimit.js';

const ADDRESS = 'bcrt1q4neq4jcky263n30yg42ypehfapef6zycf7qefy';

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

describe('balance continuation page concurrency', () => {
    it('loads independent pages in bounded waves and preserves page order', async () => {
        const pageSize = 2;
        const total = 18;
        const waiting = new Map();
        let active = 0;
        let peakActive = 0;
        let calls = 0;
        const sdk = {
            getBalances: async (_address, { page }) => {
                calls += 1;
                active += 1;
                peakActive = Math.max(peakActive, active);
                const gate = deferred();
                waiting.set(page, gate);
                await gate.promise;
                active -= 1;
                return {
                    total,
                    data: [
                        { tick: `T${page * 2 - 2}` },
                        { tick: `T${page * 2 - 1}` },
                    ],
                };
            },
        };
        const read = completeBalancePages({
            sdk,
            address: ADDRESS,
            first: { total, data: [{ tick: 'T0' }, { tick: 'T1' }] },
        });

        await vi.waitFor(() => {
            expect(calls).toBe(EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency);
        });
        expect(peakActive).toBe(EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency);
        for (const page of [5, 4, 3, 2]) waiting.get(page).resolve();
        await vi.waitFor(() => {
            expect(calls).toBe(EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency * 2);
        });
        for (const page of [9, 8, 7, 6]) waiting.get(page).resolve();

        const result = await read;
        expect(calls).toBe(8);
        expect(peakActive).toBe(EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency);
        expect(result.data.map((row) => row.tick)).toEqual(
            Array.from({ length: total }, (_unused, index) => `T${index}`),
        );
    });

    it('does not start another wave after a malformed continuation', async () => {
        const first = { total: 18, data: [{ tick: 'T0' }, { tick: 'T1' }] };
        let calls = 0;
        const result = await completeBalancePages({
            address: ADDRESS,
            first,
            sdk: {
                getBalances: async (_address, { page }) => {
                    calls += 1;
                    return page === 2 ? { total: 18, data: [] } : {
                        total: 18,
                        data: [{ tick: `T${page * 2 - 2}` }, { tick: `T${page * 2 - 1}` }],
                    };
                },
            },
        });

        expect(result).toBe(first);
        expect(calls).toBe(EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency);
    });
});
