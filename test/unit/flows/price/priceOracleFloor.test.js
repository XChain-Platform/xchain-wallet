// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The native price oracle treats a price under the wallet's floor as a missing
// price for that coin, so no screen reading the oracle can value a coin at it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COINGECKO_SUPPORTED_CHAINS, createPriceOracle } from '../../../../packages/core/src/flows/priceOracle.js';
import { minPlausibleNativeRate } from '../../../../packages/core/src/flows/price/ratePlausibility.js';
import { SUPPORTED_DISPLAY_CURRENCIES } from '../../../../packages/core/src/shared/utils/displayCurrency.js';

const SPOT_KEY = 'xchain-wallet:price-oracle-spot:v1';
const START = 1_800_000_000_000;
const BTC = 'bitcoin-mainnet';
const LTC = 'litecoin-mainnet';
const DOGE = 'dogecoin-mainnet';
const SERIES = [[1, 5_100], [2, 5_000]];

const row = (usd) => (usd == null ? undefined : { usd, usd_market_cap: 1_000_000, usd_24h_change: 2 });

/** A CoinGecko stand-in whose spot prices the test can change. */
function feed(prices) {
    const state = { prices };
    const fetch = vi.fn(async (url) => ({
        ok: true,
        status: 200,
        json: async () => (String(url).includes('/market_chart')
            ? { prices: SERIES }
            : Object.fromEntries(Object.entries(state.prices).map(([coin, usd]) => [coin, row(usd)]))),
    }));
    return { fetch, state };
}

async function read(prices, request = {}, options = {}) {
    globalThis.localStorage.clear();
    const oracle = createPriceOracle({ fetch: feed(prices).fetch, now: () => START, ...options });
    return oracle.getNativePrices({ chainIds: [BTC], ...request });
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => { globalThis.localStorage.clear(); });

describe('priceOracle price floor', () => {
    it('answers a low price exactly as it answers a missing one', async () => {
        for (const request of [{}, { includeSparkline: true }, { includeHistory: true }]) {
            const missing = await read({ bitcoin: null }, request);
            const low = await read({ bitcoin: 5_000 }, request);
            expect(low).toEqual(missing);
            expect(low.error).toBe('CoinGecko returned no valid USD price for bitcoin');
            expect(low.prices[BTC]?.priceFiat ?? null).toBeNull();
        }
    });

    it('keeps the other coins priced when one coin is low', async () => {
        const result = await read({ bitcoin: 5_000, litecoin: 80, dogecoin: 0.1 }, { chainIds: [BTC, LTC, DOGE] });
        expect(result.prices[BTC]).toBeUndefined();
        expect(result.prices[LTC].priceFiat).toBe(80);
        expect(result.prices[DOGE].priceFiat).toBe(0.1);
    });

    it('accepts a price at the floor and refuses one just under it', async () => {
        const floor = minPlausibleNativeRate('bitcoin', 'USD');
        expect((await read({ bitcoin: floor })).prices[BTC].priceFiat).toBe(floor);
        expect((await read({ bitcoin: floor - 0.01 })).prices[BTC]).toBeUndefined();
    });

    it('keeps the last believable price, marked stale, when a low one arrives', async () => {
        let now = START;
        const { fetch, state } = feed({ bitcoin: 70_000 });
        const oracle = createPriceOracle({ fetch, now: () => now });
        await oracle.getNativePrices({ chainIds: [BTC] });

        state.prices = { bitcoin: 5_000 };
        now += 6 * 60_000;
        await oracle.getNativePrices({ chainIds: [BTC] });
        await settle();

        expect((await oracle.getNativePrices({ chainIds: [BTC] })).prices[BTC])
            .toMatchObject({ priceFiat: 70_000, fetchedAt: START, stale: true });
    });

    it('drops a low price an earlier build stored', async () => {
        globalThis.localStorage.setItem(SPOT_KEY, JSON.stringify({
            version: 1,
            entries: [{ key: `${BTC}|usd`, priceFiat: 5_000, marketCapFiat: 1, change24hPct: 0, fetchedAt: START }],
        }));
        const { fetch } = feed({ bitcoin: 70_000 });
        const oracle = createPriceOracle({ fetch, now: () => START });
        expect((await oracle.getNativePrices({ chainIds: [BTC] })).prices[BTC].priceFiat).toBe(70_000);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('allowLowPrices reports the price as it came and never stores it for the other readers', async () => {
        const { fetch } = feed({ bitcoin: 5_000, litecoin: 80 });
        const oracle = createPriceOracle({ fetch, now: () => START, allowLowPrices: true });
        const result = await oracle.getNativePrices({ chainIds: [BTC, LTC] });
        expect(result.error).toBeUndefined();
        expect(result.prices[BTC].priceFiat).toBe(5_000);
        expect(JSON.parse(globalThis.localStorage.getItem(SPOT_KEY)).entries.map((entry) => entry.key))
            .toEqual([`${LTC}|usd`]);
    });

    it('has a floor for every coin it prices in every display currency', () => {
        for (const chainId of COINGECKO_SUPPORTED_CHAINS) {
            for (const currency of SUPPORTED_DISPLAY_CURRENCIES) {
                expect(minPlausibleNativeRate(chainId.split('-')[0], currency), `${chainId} ${currency}`).toBeGreaterThan(0);
            }
        }
    });
});
