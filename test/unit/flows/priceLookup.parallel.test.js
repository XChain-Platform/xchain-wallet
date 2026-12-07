// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
    getFiatRate,
    refreshFiatRates,
} from '../../../packages/core/src/flows/priceLookup.js';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const FRESH_TS = Math.floor(NOW / 1000) - 60;

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

beforeEach(() => _resetPriceLookupForTests());
afterEach(() => _resetPriceLookupForTests());

describe('native price concurrency', () => {
    it('starts immediately and limits one host to four active oracle reads', async () => {
        const coins = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
        const gates = new Map();
        let active = 0;
        let peakActive = 0;
        configureFiatRateSource({
            now: () => NOW,
            explorerUrlByCoin: Object.fromEntries(coins.map((coin) => [coin, 'https://explorer.test'])),
            fetch: async (url) => {
                const coin = coins.find((candidate) => url.includes(`/${candidate.toUpperCase()}/`));
                const gate = deferred();
                gates.set(coin, gate);
                active += 1;
                peakActive = Math.max(peakActive, active);
                await gate.promise;
                active -= 1;
                return {
                    ok: true,
                    json: async () => ({
                        data: [{
                            coin_pair: `${coin.toUpperCase()}/USD`,
                            price: '1',
                            block_timestamp: FRESH_TS,
                        }],
                    }),
                };
            },
        });

        const refresh = refreshFiatRates({
            chainCoins: coins,
            allowCoingeckoFallback: false,
        });

        expect(gates.size).toBe(4);
        expect(peakActive).toBe(4);
        gates.get('alpha').resolve();
        await vi.waitFor(() => expect(gates.size).toBe(5));
        expect(peakActive).toBe(4);
        for (const coin of coins.slice(1)) gates.get(coin).resolve();

        await expect(refresh).resolves.toEqual({ updated: coins });
        expect(gates.size).toBe(5);
    });

    it('loads per-coin oracles together and falls back only for unresolved coins', async () => {
        const oracleGates = new Map();
        const urls = [];
        configureFiatRateSource({
            now: () => NOW,
            explorerUrlByCoin: {
                bitcoin: 'https://explorer.test',
                litecoin: 'https://explorer.test',
                dogecoin: 'https://explorer.test',
            },
            fetch: async (url) => {
                urls.push(url);
                if (url.includes('/api/price_snapshots/')) {
                    const coin = url.includes('/BTC/') ? 'bitcoin'
                        : url.includes('/LTC/') ? 'litecoin' : 'dogecoin';
                    const gate = deferred();
                    oracleGates.set(coin, gate);
                    return gate.promise;
                }
                expect(url).toContain('ids=litecoin%2Cdogecoin');
                expect(url).not.toContain('bitcoin');
                return {
                    ok: true,
                    json: async () => ({ litecoin: { usd: 80 }, dogecoin: { usd: 0.2 } }),
                };
            },
        });

        const refresh = refreshFiatRates({
            chainCoins: ['bitcoin', 'litecoin', 'dogecoin'],
        });
        await Promise.resolve();
        await Promise.resolve();
        expect(oracleGates.size).toBe(3);

        oracleGates.get('dogecoin').resolve({ ok: true, json: async () => ({ data: [] }) });
        oracleGates.get('litecoin').resolve({ ok: true, json: async () => ({ data: [] }) });
        oracleGates.get('bitcoin').resolve({
            ok: true,
            json: async () => ({ data: [{ coin_pair: 'BTC/USD', price: '70000', block_timestamp: FRESH_TS }] }),
        });

        await expect(refresh).resolves.toEqual({ updated: ['bitcoin', 'litecoin', 'dogecoin'] });
        expect(urls.filter((url) => url.includes('/api/price_snapshots/'))).toHaveLength(3);
        expect(urls.filter((url) => url.includes('/simple/price'))).toHaveLength(1);
        expect(urls).toHaveLength(4);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 80, source: 'coingecko' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.2, source: 'coingecko' });
    });
});
