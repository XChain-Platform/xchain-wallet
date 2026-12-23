// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
    getFiatRate,
    getTokenFiatRate,
    refreshFiatRates,
    refreshTokenFiatRates,
} from '../../../packages/core/src/flows/priceLookup.js';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const FRESH_TS = Math.floor(NOW / 1000) - 60;
const COINS = ['bitcoin', 'litecoin', 'dogecoin'];
const ONE_HOST = Object.fromEntries(COINS.map((coin) => [coin, 'https://explorer.test']));
const FEED = [
    { coin_pair: 'XCHAIN/USD', price: '0.42', block_timestamp: FRESH_TS },
    { coin_pair: 'LTC/USD', price: '81', block_timestamp: FRESH_TS },
    { coin_pair: 'DOGE/USD', price: '0.21', block_timestamp: FRESH_TS },
    { coin_pair: 'BTC/USD', price: '70000', block_timestamp: FRESH_TS },
];

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const refused = (status) => ({ ok: false, status, json: async () => ({}) });

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

/** `snapshot(ticker, init)` answers each feed read; the reads are logged by ticker. */
function venue(snapshot, explorerUrlByCoin = ONE_HOST) {
    const reads = [];
    const others = [];
    configureFiatRateSource({
        now: () => NOW,
        explorerUrlByCoin,
        fetch: async (url, init) => {
            const feed = /\/(\w+)\/api\/price_snapshots\/FINALIZED\/status\?limit=100$/.exec(url);
            if (feed) {
                reads.push(feed[1]);
                return snapshot(feed[1], init);
            }
            others.push(url);
            if (url.includes('/api/markets/')) return ok({ data: [] });
            return ok({ bitcoin: { usd: 65000 }, litecoin: { usd: 80 }, dogecoin: { usd: 0.2 } });
        },
    });
    return { reads, others };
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

        await expect(refresh).resolves.toEqual({ updated: [] });
        expect(gates.size).toBe(5);
    });
});

describe('one oracle feed read per refresh', () => {
    it('prices every coin from one read', async () => {
        const { reads, others } = venue(() => ok({ data: FEED }));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC']);
        expect(others).toEqual([]);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 81, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.21, source: 'oracle' });
    });

    it('starts immediately and shares the read between coin and token refreshes on every chain', async () => {
        const gate = deferred();
        const { reads } = venue(() => gate.promise);

        const refreshes = [
            refreshFiatRates({ chainCoins: ['litecoin'] }),
            refreshFiatRates({ chainCoins: ['bitcoin', 'dogecoin'] }),
            refreshTokenFiatRates({
                tokens: [
                    { chainCoin: 'bitcoin', tick: 'XCHAIN', nativeTicker: 'BTC' },
                    { chainCoin: 'dogecoin', tick: 'XCHAIN', nativeTicker: 'DOGE' },
                ],
            }),
        ];
        expect(reads).toEqual(['LTC']);
        gate.resolve(ok({ data: FEED }));
        await Promise.all(refreshes);

        expect(reads).toEqual(['LTC']);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('oracle');
        for (const chainCoin of ['bitcoin', 'dogecoin']) {
            expect(getTokenFiatRate({ chainCoin, tick: 'XCHAIN' })).toMatchObject({ rate: 0.42, source: 'oracle' });
        }
    });

    it('applies the fallback only to coins missing from every feed that answered', async () => {
        const { reads, others } = venue(() => ok({ data: FEED.filter((row) => row.coin_pair === 'BTC/USD') }));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC', 'LTC', 'DOGE']);
        expect(others).toHaveLength(1);
        expect(others[0]).toContain('/simple/price');
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 80, source: 'coingecko' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.2, source: 'coingecko' });
    });

    it.each([
        ['an HTTP error', () => refused(404)],
        ['a dropped connection', () => { throw new TypeError('Failed to fetch'); }],
    ])('reads the next explorer when the first fails with %s', async (_name, fail) => {
        const { reads, others } = venue((ticker) => (ticker === 'BTC' ? fail() : ok({ data: FEED })));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC', 'LTC']);
        expect(others).toEqual([]);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('oracle');
    });

    it('uses the other explorers for a coin asked for alone', async () => {
        const { reads } = venue((ticker) => (ticker === 'DOGE' ? refused(404) : ok({ data: FEED })));

        await refreshFiatRates({ chainCoins: ['dogecoin'], allowCoingeckoFallback: false });

        expect(reads).toEqual(['DOGE', 'BTC']);
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.21, source: 'oracle' });
    });

    it('asks CoinGecko once after every explorer has failed', async () => {
        const { reads, others } = venue(() => refused(404));

        await refreshFiatRates({ chainCoins: COINS });

        expect(reads).toEqual(['BTC', 'LTC', 'DOGE']);
        expect(others).toHaveLength(1);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('coingecko');
    });

    it('does not ask a rate-limiting host again through its other coins', async () => {
        const { reads } = venue((ticker) => (ticker === 'DOGE' ? ok({ data: FEED }) : refused(429)), {
            ...ONE_HOST, dogecoin: 'https://other.test',
        });

        await refreshFiatRates({ chainCoins: COINS });

        // Count BTC twice: one attempt plus its retry.
        expect(reads).toEqual(['BTC', 'BTC', 'DOGE']);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
    });

    it('keeps a user-added chain on its own explorer, apart from the shared feed', async () => {
        const { reads, others } = venue((ticker) => (ticker === 'ACME'
            ? ok({ data: [
                { coin_pair: 'ACME/USD', price: '3', block_timestamp: FRESH_TS },
                { coin_pair: 'BTC/USD', price: '999999', block_timestamp: FRESH_TS },
            ] })
            : ok({ data: FEED })), { acme: 'https://acme.test', ...ONE_HOST });

        await refreshFiatRates({ chainCoins: ['acme', 'bitcoin', 'litecoin'] });

        expect([...reads].sort()).toEqual(['ACME', 'BTC']);
        expect(others.filter((url) => url.includes('/simple/price'))).toEqual([]);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 81, source: 'oracle' });
    });

    it('never fails over between a user-added chain and the shared feed', async () => {
        const { reads } = venue(() => refused(404), { acme: 'https://acme.test', ...ONE_HOST });

        await refreshFiatRates({ chainCoins: ['acme'], allowCoingeckoFallback: false });
        expect(reads).toEqual(['ACME']);

        reads.length = 0;
        await refreshFiatRates({ chainCoins: ['bitcoin'], allowCoingeckoFallback: false });
        expect(reads).toEqual(['BTC', 'LTC', 'DOGE']);
    });

    it('asks CoinGecko only for a coin that no feed prices', async () => {
        const { reads, others } = venue(() => ok({ data: FEED.filter((row) => row.coin_pair !== 'DOGE/USD') }));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC', 'LTC', 'DOGE']);
        expect(others).toHaveLength(1);
        expect(others[0]).toContain('/simple/price');
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 81, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.2, source: 'coingecko' });
    });

    it('stops on cancel, and a refresh started right after reads the feed again', async () => {
        let hold = true;
        const { reads } = venue((_ticker, init) => (hold
            ? new Promise((_resolve, reject) => {
                init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
            })
            : ok({ data: FEED })));
        const controller = new AbortController();
        const cancelled = refreshFiatRates({ chainCoins: ['bitcoin'], signal: controller.signal });
        const outcome = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
        expect(reads).toEqual(['BTC']);

        controller.abort();
        hold = false;
        await refreshFiatRates({ chainCoins: ['litecoin'], allowCoingeckoFallback: false });
        await outcome;

        expect(reads).toEqual(['BTC', 'LTC']);
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 81, source: 'oracle' });
    });
});

describe('failover on an unusable or slow feed', () => {
    const STALE_TS = FRESH_TS - 60 * 60;
    const hang = (_ticker, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });

    afterEach(() => vi.useRealTimers());

    it.each([
        ['stale rows', FEED.map((row) => ({ ...row, block_timestamp: STALE_TS }))],
        ['no rows', []],
    ])('reads the next explorer when the first answers with %s', async (_name, firstRows) => {
        const { reads, others } = venue((ticker) => ok({ data: ticker === 'BTC' ? firstRows : FEED }));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC', 'LTC']);
        expect(others).toEqual([]);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('oracle');
    });

    it.each([
        ['missing from', FEED.filter((row) => row.coin_pair !== 'DOGE/USD')],
        ['stale in', FEED.map((row) => (row.coin_pair === 'DOGE/USD' ? { ...row, block_timestamp: STALE_TS } : row))],
    ])('looks a coin %s the first feed up in the next one', async (_name, firstRows) => {
        const { reads, others } = venue((ticker) => ok({ data: ticker === 'BTC' ? firstRows : FEED }));

        await expect(refreshFiatRates({ chainCoins: COINS })).resolves.toEqual({ updated: COINS });

        expect(reads).toEqual(['BTC', 'LTC']);
        expect(others).toEqual([]);
        expect(getFiatRate({ chainCoin: 'bitcoin' })).toMatchObject({ rate: 70000, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.21, source: 'oracle' });
    });

    it('looks up a coin that joins a read another coin started', async () => {
        const gate = deferred();
        const { reads, others } = venue((ticker) => (ticker === 'LTC'
            ? gate.promise
            : ok({ data: FEED })));

        const litecoin = refreshFiatRates({ chainCoins: ['litecoin'] });
        const dogecoin = refreshFiatRates({ chainCoins: ['dogecoin'] });
        expect(reads).toEqual(['LTC']);
        gate.resolve(ok({ data: FEED.filter((row) => row.coin_pair !== 'DOGE/USD') }));
        await Promise.all([litecoin, dogecoin]);

        expect(reads).toEqual(['LTC', 'BTC']);
        expect(others).toEqual([]);
        expect(getFiatRate({ chainCoin: 'litecoin' })).toMatchObject({ rate: 81, source: 'oracle' });
        expect(getFiatRate({ chainCoin: 'dogecoin' })).toMatchObject({ rate: 0.21, source: 'oracle' });
    });

    it('does not read further feeds for tokens the feed does not price', async () => {
        const { reads } = venue(() => ok({ data: FEED }));

        await refreshTokenFiatRates({
            tokens: [{ chainCoin: 'bitcoin', tick: 'NOPAIR', nativeTicker: 'BTC' }],
            allowCoingeckoFallback: false,
        });

        expect(reads).toEqual(['BTC']);
    });

    it('prices from the next explorer within a few seconds when the first host hangs', async () => {
        vi.useFakeTimers();
        const { reads, others } = venue((ticker, init) => (ticker === 'BTC' ? hang(ticker, init) : ok({ data: FEED })));
        let settled = false;
        const refresh = refreshFiatRates({ chainCoins: COINS }).finally(() => { settled = true; });

        await vi.advanceTimersByTimeAsync(3_000);

        expect(settled).toBe(true);
        await expect(refresh).resolves.toEqual({ updated: COINS });
        expect(reads).toEqual(['BTC', 'LTC']);
        expect(others).toEqual([]);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('oracle');
    });

    it('reaches CoinGecko within the old 16 s worst case when every host hangs', async () => {
        vi.useFakeTimers();
        const { reads, others } = venue(hang);
        let settled = false;
        const refresh = refreshFiatRates({ chainCoins: COINS }).finally(() => { settled = true; });

        // Match the old per-coin reads: two 8 s attempts plus 125 to 375 ms of
        // backoff put CoinGecko at 16.1 s at the soonest.
        await vi.advanceTimersByTimeAsync(16_000);

        expect(settled).toBe(true);
        await expect(refresh).resolves.toEqual({ updated: COINS });
        expect(new Set(reads)).toEqual(new Set(['BTC', 'LTC', 'DOGE']));
        expect(others).toHaveLength(1);
        for (const coin of COINS) expect(getFiatRate({ chainCoin: coin })?.source).toBe('coingecko');
    });

    it('reads once when the first explorer answers well', async () => {
        vi.useFakeTimers();
        const gate = deferred();
        const { reads } = venue(() => gate.promise);
        const refresh = refreshFiatRates({ chainCoins: COINS });

        await vi.advanceTimersByTimeAsync(1_000);
        gate.resolve(ok({ data: FEED }));

        await expect(refresh).resolves.toEqual({ updated: COINS });
        expect(reads).toEqual(['BTC']);
    });

    it('reads once when the first explorer answers at once but sends its body slowly', async () => {
        vi.useFakeTimers();
        const later = (ms, value) => new Promise((resolve) => { setTimeout(() => resolve(value), ms); });
        const { reads } = venue(() => later(1_000, {
            ok: true, status: 200, json: () => later(4_000, { data: FEED }),
        }));
        const refresh = refreshFiatRates({ chainCoins: COINS });

        await vi.advanceTimersByTimeAsync(6_000);

        await expect(refresh).resolves.toEqual({ updated: COINS });
        expect(reads).toEqual(['BTC']);
    });
});
