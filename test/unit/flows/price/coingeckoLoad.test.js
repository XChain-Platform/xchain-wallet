// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// How many CoinGecko requests a Home load sends. The coin price route and the
// fiat-rate lookup run side by side there, so each count covers both of them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';
import { createPriceOracle } from '../../../../packages/core/src/flows/priceOracle.js';
import {
    _resetPriceLookupForTests,
    getFiatRate,
    refreshFiatRates,
} from '../../../../packages/core/src/flows/priceLookup.js';
import { chainRegistry, memCollection } from '../../background/_addressesByChainFixture.js';

const START = 1_800_000_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const BTC = 'bitcoin-mainnet';
const ALL = [BTC, 'litecoin-mainnet', 'dogecoin-mainnet'];
const COINS = ['bitcoin', 'litecoin', 'dogecoin'];
const SPOT = {
    bitcoin: { usd: 70_000, usd_market_cap: 1, usd_24h_change: 1 },
    litecoin: { usd: 80, usd_market_cap: 1, usd_24h_change: 2 },
    dogecoin: { usd: 0.1, usd_market_cap: 1, usd_24h_change: 3 },
};

const answer = (data) => ({ ok: true, status: 200, headers: {}, json: async () => data });

/** A network whose explorer has no fresh rates and whose CoinGecko can refuse. */
function network({ refused = false } = {}) {
    const state = { refused, calls: [] };
    state.fetch = vi.fn(async (input) => {
        const url = String(input);
        if (!url.startsWith('https://api.coingecko.com/')) return answer({ data: [] });
        state.calls.push(url);
        // A refusal without CORS headers reaches the page as a TypeError.
        if (state.refused) throw new TypeError('Failed to fetch');
        return answer(url.includes('/market_chart') ? { prices: [[1, 1], [2, 2]] } : SPOT);
    });
    state.spot = () => state.calls.filter((url) => url.includes('/simple/price')).length;
    state.charts = () => state.calls.filter((url) => url.includes('/market_chart')).length;
    return state;
}

function makeHost() {
    const collections = Object.fromEntries(['wallets', 'accounts', 'addresses', 'signers']
        .map((name) => [name, memCollection()]));
    return createBackgroundHost({
        vault: {
            ...collections,
            settings: { get: async () => ({ schemaVersion: 1, activeNetwork: 'mainnet', privacy: {} }), put: async () => {} },
        },
        chainRegistry,
        sdkRegistry: { get: () => ({}) },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

async function prices(host, chainIds) {
    const reply = await host.handle({ type: 'prices.native', request: { chainIds, includeSparkline: true } });
    return reply.result;
}

/** Balances land chain by chain, so Home asks for BTC and then for all three. */
async function loadHome(host) {
    const [, , last] = await Promise.all([
        prices(host, [BTC]),
        refreshFiatRates({ chainCoins: COINS }),
        prices(host, ALL),
    ]);
    return last;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    globalThis.localStorage.clear();
    _resetPriceLookupForTests();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    _resetPriceLookupForTests();
});

describe('CoinGecko requests in one Home load', () => {
    it('reads every coin price in one shared request', async () => {
        const net = network();
        vi.stubGlobal('fetch', net.fetch);
        const result = await loadHome(makeHost());

        expect(result.prices[BTC].priceFiat).toBe(70_000);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70_000, source: 'coingecko' });
        expect({ spot: net.spot(), charts: net.charts() }).toEqual({ spot: 1, charts: 3 });
    });

    it('shares a recent answer with a second reader and keeps its real age', async () => {
        const net = network();
        vi.stubGlobal('fetch', net.fetch);
        await prices(makeHost(), ALL);
        vi.setSystemTime(START + 30 * SECOND);
        await refreshFiatRates({ chainCoins: COINS });

        expect(net.spot()).toBe(1);
        expect(getFiatRate({ chainCoin: 'bitcoin' }).fetchedAt).toBe(new Date(START).toISOString());
    });

    it('stops at the first refusal instead of asking for every chart too', async () => {
        const net = network({ refused: true });
        vi.stubGlobal('fetch', net.fetch);
        const host = makeHost();
        await loadHome(host);
        await loadHome(host);

        expect(net.calls).toHaveLength(1);
    });

    it('keeps the last good price across a reload that is refused', async () => {
        const net = network();
        vi.stubGlobal('fetch', net.fetch);
        await loadHome(makeHost());

        net.refused = true;
        vi.setSystemTime(START + 60 * MINUTE);
        _resetPriceLookupForTests({ preservePersistent: true });
        const result = await loadHome(makeHost());

        expect(result.prices[BTC]).toMatchObject({ priceFiat: 70_000, change24hPct: 1, stale: true });
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70_000, stale: true });
    });
});

describe('CoinGecko retry pacing', () => {
    it('doubles the wait after each refusal up to five minutes', async () => {
        const net = network({ refused: true });
        let now = START;
        const oracle = createPriceOracle({ fetch: net.fetch, now: () => now });
        const sentAt = [];
        for (; now <= START + 25 * MINUTE; now += 5 * SECOND) {
            const before = net.calls.length;
            await oracle.getNativePrices({ chainIds: ALL, includeSparkline: true });
            if (net.calls.length > before) sentAt.push(now);
        }
        expect(net.calls).toHaveLength(sentAt.length);
        expect(sentAt.slice(1).map((at, i) => (at - sentAt[i]) / SECOND))
            .toEqual([10, 20, 40, 80, 160, 300, 300, 300]);
    });

    it('returns to the first wait once a request succeeds', async () => {
        const net = network({ refused: true });
        let now = START;
        const oracle = createPriceOracle({ fetch: net.fetch, now: () => now });
        const ask = () => oracle.getNativePrices({ chainIds: ALL });
        await ask();
        now += 10 * SECOND;
        await ask();
        net.refused = false;
        now += 20 * SECOND;
        expect((await ask()).prices[BTC].priceFiat).toBe(70_000);

        net.refused = true;
        oracle.clearCache();
        await ask();
        const sent = net.calls.length;
        now += 10 * SECOND;
        await ask();
        expect(net.calls).toHaveLength(sent + 1);
    });

    it('retries a refused chart within minutes while the held chart stays', async () => {
        const net = network();
        let now = START;
        const oracle = createPriceOracle({ fetch: net.fetch, now: () => now });
        const ask = async () => {
            const result = await oracle.getNativePrices({ chainIds: [BTC], includeSparkline: true });
            await new Promise((resolve) => { setTimeout(resolve, 0); });
            return result.prices[BTC];
        };
        await ask();
        net.refused = true;
        now += 61 * MINUTE;
        expect((await ask()).sparkline).toEqual([1, 2]);
        const refusedCharts = net.charts();
        net.refused = false;
        now += 5 * MINUTE;
        await ask();
        expect(net.charts()).toBe(refusedCharts + 1);
        expect((await ask()).stale).toBeUndefined();
    });
});
