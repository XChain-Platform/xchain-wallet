// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Price lookup: §45 PRICE-oracle fiat rates for native coins.
//
// Source selection (decided 2026-07-17): the hub's on-chain
// PRICE oracle is the primary source, consumed through the explorer
// API's hub-mirrored `price_snapshots` table (finalized consensus
// rounds). CoinGecko is the fallback, used only when the oracle feed
// is stale or unreachable. When both fail, `getFiatRate` returns null
// and the UI shows no fiat value (§45.4: never fabricate a number).
//
// Split contract:
//   - `refreshFiatRates(...)` is async and does the network work,
//     populating an in-process rate cache.
//   - `getFiatRate(...)` stays synchronous and reads the memory cache,
//     hydrating the last persisted observation on its first read.
//   - `subscribeFiatRates(fn)` notifies UI code when the cache
//     changes (used by the `useFiatRate` hook).
//
// The core returned shape remains `{ rate, source, fiatCurrency, fetchedAt }`;
// token market rates can also carry their published 24-hour change.

import { tickerForCoin } from '../registry/coinTicker.js';
import { defaultRegistry } from '../registry/index.js';
import { COINGECKO_API_BASE } from '../branding/branding.js';
import {
    divideDecimalStrings,
    multiplyDecimalStrings,
} from '../shared/utils/amountFormat.js';
import {
    DEFAULT_FETCH_RETRIES,
    DEFAULT_FETCH_TIMEOUT_MS,
    fetchWithRetry,
} from '../shared/utils/fetchWithRetry.js';
import { fetchCoingeckoSpot, resetCoingecko } from './price/coingeckoClient.js';
import { EXPLORER_RATE_LIMIT_DEFAULTS } from '../sdk/explorerRateLimit.js';
import {
    isPlausibleNativeRate,
    MIN_PLAUSIBLE_NATIVE_RATE,
    minPlausibleNativeRate,
} from './price/ratePlausibility.js';

export {
    isPlausibleNativeRate,
    MIN_PLAUSIBLE_NATIVE_RATE,
    minPlausibleNativeRate,
};

// Oracle rounds finalize every ~10 minutes (ORACLE_ROUND_INTERVAL
// 600s on the hub). A snapshot older than three missed rounds means
// the feed is wedged; fall back rather than show a dead price.
const ORACLE_STALE_MS = 30 * 60 * 1000;

// Allow ordinary clock skew without letting a bad future timestamp make a
// snapshot appear fresh until wall time catches up to it.
const PRICE_TIMESTAMP_FUTURE_SKEW_MS = 5 * 60 * 1000;

// Don't re-hit the network for a coin whose cached rate is younger
// than this. Mirrors priceOracle.js's spot TTL.
const REFRESH_TTL_MS = 5 * 60 * 1000;

function isFreshRate(fetchedAtMs, nowMs) {
    const ageMs = nowMs - fetchedAtMs;
    return ageMs >= 0 && ageMs <= REFRESH_TTL_MS;
}

export const NATIVE_RATE_CACHE_MAX = 32;
export const TOKEN_RATE_CACHE_MAX = 256;

// CoinGecko id per coin family. For the launch coins the id happens to
// equal the family name; the map keeps that an implementation detail.
const COINGECKO_ID_BY_COIN = {
    bitcoin: 'bitcoin',
    litecoin: 'litecoin',
    dogecoin: 'dogecoin',
};

/**
 * @typedef {object} FiatRate
 * @property {number} rate           units of `fiatCurrency` per 1 unit of the thing priced
 * @property {string} chainCoin      coin family the rate is for (matches descriptor.coin)
 * @property {string} [tick]         token ticker, on a per-tick rate only; absent = the native coin
 * @property {string} fiatCurrency   ISO-style currency code (USD, EUR, …)
 * @property {'oracle' | 'coingecko' | 'market'} source
 * @property {string} fetchedAt      ISO timestamp of when the rate was obtained
 * @property {boolean} stale         true when the observation is older than the refresh TTL
 * @property {number | null} [change24hPct] signed 24-hour change when the source provides it
 */

const PERSISTED_RATES_KEY = 'xchain-wallet:fiat-rates:v1';

// Each entry holds a frozen public FiatRate object plus its ms
// timestamp. The public object is created once per refresh so
// `getFiatRate` returns a stable reference (required by
// useSyncExternalStore's Object.is snapshot comparison).
/** @type {Map<string, { rate: FiatRate, fetchedAtMs: number }>} */
const rateCache = new Map();

// Browser-backed shells retain public price observations across process
// starts. Hydration stays lazy so importing this module remains safe in Node
// and service-worker contexts without localStorage.
let persistedRatesHydrated = false;

// When each coin's last refresh resolved nothing (a 429 or outage on the
// explorer with the fallback off or failing too). Home re-asks on every
// balance poll, so without this a rate-limited explorer would take three
// more requests every poll for as long as it keeps refusing.
/** @type {Map<string, number>} */
const coinMissAt = new Map();

// A mounted route and the Home summary can ask for the same rate before the
// first request fills the cache. Each key owns one refresh promise so those
// consumers share the request instead of racing identical network work.
/** @type {Map<string, SharedRefresh>} */
const coinRefreshes = new Map();

/**
 * A refresh several callers share. Its own controller cancels the network
 * work, and it fires only when every caller that joined has aborted, so one
 * unmounting screen cannot cancel the request another screen still waits on.
 * @typedef {{ controller: AbortController, live: number, promise: Promise<any> }} SharedRefresh
 */

function abortError() {
    if (typeof DOMException === 'function') return new DOMException('The request was cancelled.', 'AbortError');
    return Object.assign(new Error('The request was cancelled.'), { name: 'AbortError' });
}

/** @param {(signal: AbortSignal) => Promise<any>} run @returns {SharedRefresh} */
function startSharedRefresh(run) {
    const controller = new AbortController();
    const promise = run(controller.signal);
    // A refresh every caller has abandoned (all joined signals aborted, so
    // nobody awaits it) still rejects with its abort error; mark it handled
    // so that cannot surface as an unhandled rejection. Callers that join
    // still see the rejection through their own derived promise.
    promise.catch(() => {});
    return { controller, live: 0, promise };
}

/**
 * Join a shared refresh. The returned promise settles with the shared result
 * or rejects with an AbortError as soon as this caller's own signal aborts.
 * @param {SharedRefresh} entry
 * @param {AbortSignal} [signal]
 */
function joinSharedRefresh(entry, signal) {
    entry.live += 1;
    // A caller with no signal can never cancel, so the work always runs on.
    if (!signal) return entry.promise;
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        entry.live -= 1;
        if (entry.live === 0) entry.controller.abort();
    };
    if (signal.aborted) {
        release();
        return Promise.reject(abortError());
    }
    return new Promise((resolve, reject) => {
        const onAbort = () => {
            release();
            reject(abortError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.promise.then(
            (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
            (err) => { signal.removeEventListener('abort', onAbort); reject(err); },
        );
    });
}

/** @type {Set<() => void>} */
const listeners = new Set();

function readCacheEntry(cache, key) {
    const entry = cache.get(key);
    if (entry === undefined) return undefined;
    cache.delete(key);
    cache.set(key, entry);
    return entry;
}

function writeCacheEntry(cache, key, entry, maxSize) {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > maxSize) cache.delete(cache.keys().next().value);
}

function markCachedRateStale(cache, key, nowMs, maxSize) {
    const entry = readCacheEntry(cache, key);
    if (!entry?.rate || entry.rate.stale || isFreshRate(entry.fetchedAtMs, nowMs)) return false;
    writeCacheEntry(cache, key, {
        ...entry,
        rate: Object.freeze({ ...entry.rate, stale: true }),
    }, maxSize);
    return true;
}

// Injectable deps so tests (and shells with their own fetch policy)
// can rewire the module without touching the network.
let deps = {
    /** @type {typeof fetch | null} */
    fetch: null,
    now: () => Date.now(),
    /** @type {Record<string, string> | null}  coin -> explorer base URL (mainnet) */
    explorerUrlByCoin: null,
};

function cacheKey(chainCoin, fiatCurrency) {
    return `${chainCoin}|${fiatCurrency}`;
}

function localRateStorage() {
    try {
        const storage = globalThis.localStorage;
        return storage && typeof storage.getItem === 'function' ? storage : null;
    } catch {
        return null;
    }
}

function persistedRate(value) {
    if (!value || typeof value !== 'object') return null;
    const rate = Number(value.rate);
    const chainCoin = typeof value.chainCoin === 'string' ? value.chainCoin : '';
    const fiatCurrency = typeof value.fiatCurrency === 'string' ? value.fiatCurrency : '';
    const fetchedAtMs = Date.parse(value.fetchedAt);
    const source = value.source;
    if (!Number.isFinite(rate) || rate <= 0 || !chainCoin || !fiatCurrency) return null;
    if (!Number.isFinite(fetchedAtMs) || fetchedAtMs <= 0) return null;
    if (!['oracle', 'coingecko', 'market'].includes(source)) return null;
    const tick = value.tick == null ? null : normalizeTick(value.tick);
    if (value.tick != null && !tick) return null;
    if (!tick && !isPlausibleNativeRate(chainCoin, fiatCurrency, rate)) return null;
    return {
        rate: Object.freeze({
            rate,
            chainCoin,
            ...(tick ? { tick } : {}),
            fiatCurrency,
            source,
            fetchedAt: new Date(fetchedAtMs).toISOString(),
            stale: true,
        }),
        fetchedAtMs,
    };
}

function hydratePersistedRates() {
    if (persistedRatesHydrated) return;
    persistedRatesHydrated = true;
    const storage = localRateStorage();
    if (!storage) return;
    try {
        const parsed = JSON.parse(storage.getItem(PERSISTED_RATES_KEY) || 'null');
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.rates)) return;
        for (const value of parsed.rates) {
            const entry = persistedRate(value);
            if (!entry) continue;
            if (entry.rate.tick) {
                writeCacheEntry(tokenRateCache, tokenCacheKey(
                    entry.rate.chainCoin,
                    entry.rate.tick,
                    entry.rate.fiatCurrency,
                ), entry, TOKEN_RATE_CACHE_MAX);
            } else {
                writeCacheEntry(rateCache, cacheKey(entry.rate.chainCoin, entry.rate.fiatCurrency), entry, NATIVE_RATE_CACHE_MAX);
            }
        }
    } catch {
        // A corrupt or unavailable convenience cache never blocks pricing.
    }
}

function persistRates() {
    const storage = localRateStorage();
    if (!storage) return;
    const rates = [
        ...Array.from(rateCache.values(), (entry) => entry.rate),
        ...Array.from(tokenRateCache.values(), (entry) => entry.rate).filter(Boolean),
    ];
    try {
        storage.setItem(PERSISTED_RATES_KEY, JSON.stringify({ version: 1, rates }));
    } catch {
        // Storage quota and private-mode failures do not affect the live cache.
    }
}

function notifyListeners() {
    for (const fn of listeners) {
        try { fn(); } catch { /* listener errors must not break the refresh */ }
    }
}

function resolveFetch() {
    if (typeof deps.fetch === 'function') return deps.fetch;
    // Unbound, so every reader on the page shares one CoinGecko client.
    if (typeof globalThis.fetch === 'function') return globalThis.fetch;
    return null;
}

// Was `.replace(/\/+$/, '')`: unanchored, so js/polynomial-redos flags the
// O(n^2) worst case where the string does NOT end in '/' (the engine
// backtracks the trailing run at every start position before giving up).
// A while-loop strips the exact same trailing '/'s in one O(n) pass.
function stripTrailingSlashes(s) {
    let end = s.length;
    while (end > 0 && s.charCodeAt(end - 1) === 47 /* '/' */) end--;
    return s.slice(0, end);
}

// The oracle prices real (mainnet) coins; every coin family's rate
// comes from a mainnet explorer regardless of which network the
// user is currently on (a regtest BTC balance is still priced as BTC,
// matching priceOracle.js's chain-id mapping).
function explorerUrlForCoin(chainCoin) {
    // The explorer base is bare (no coin) by design; every explorer
    // request must carry the coin path segment. This is the coin's MAINNET
    // code (== tickerForCoin, no network prefix) since the oracle is queried
    // from mainnet. Applied to the descriptor base AND any configured override,
    // both of which are bare under the same convention.
    const raw = (deps.explorerUrlByCoin && deps.explorerUrlByCoin[chainCoin])
        || defaultRegistry().byCoin(chainCoin).find((d) => d.networkKind === 'mainnet')?.explorer?.defaultUrl;
    if (typeof raw !== 'string' || raw.length === 0) return null;
    return stripTrailingSlashes(raw) + '/' + tickerForCoin(chainCoin);
}

async function fetchJson(fetchImpl, url, signal, onAnswer) {
    const resp = await fetchWithRetry(fetchImpl, url, { signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    onAnswer?.();
    return resp.json();
}

/**
 * Primary source: latest finalized oracle snapshot for `pair` from the
 * hub-mirrored `price_snapshots` feed. Returns a positive rate number, or
 * null when the pair has no fresh finalized snapshot. Throws on transport
 * errors (caller falls back).
 *
 * Queried via the status filter (FINALIZED) rather than the pair
 * filter because the pair contains a '/', which doesn't survive the
 * explorer's path-segment routing.
 *
 * The pair is a parameter rather than derived from the coin because
 * the same feed carries token pairs (XCHAIN/USD, published by the
 * hub's derived price source) beside the coin ones.
 */
async function fetchOracleSnapshotRate(fetchImpl, chainCoin, pair, nowMs, signal) {
    const rows = await fetchOracleSnapshotRows(fetchImpl, [chainCoin], { nowMs, signal });
    return rows ? oracleRateFromRows(rows, pair, nowMs) : null;
}

// Share one in-flight read among callers that ask at once, whichever launch
// coins they price: those coins' explorers all mirror the same feed.
/** @type {Map<string, SharedRefresh>} */
const snapshotReads = new Map();

// Price reads use fetch rather than an SDK transport, so give them their own
// host gate. An open slot calls `run` in the current turn. This preserves the
// synchronous start relied on by in-flight sharing while bounding each host to
// the same four-request ceiling as the SDK explorer transport.
/** @type {Map<string, { active: number, waiters: Array<() => void> }>} */
const snapshotReadGates = new Map();

function runBoundedSnapshotRead(host, signal, run) {
    let gate = snapshotReadGates.get(host);
    if (!gate) {
        gate = { active: 0, waiters: [] };
        snapshotReadGates.set(host, gate);
    }

    return new Promise((resolve, reject) => {
        let queued = false;
        const cleanGate = () => {
            if (gate.active === 0 && gate.waiters.length === 0 && snapshotReadGates.get(host) === gate) {
                snapshotReadGates.delete(host);
            }
        };
        const drain = () => {
            while (gate.active < EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency && gate.waiters.length > 0) {
                gate.waiters.shift()();
            }
            cleanGate();
        };
        const finish = (settle, value) => {
            gate.active = Math.max(0, gate.active - 1);
            drain();
            settle(value);
        };
        const start = () => {
            queued = false;
            signal?.removeEventListener('abort', cancel);
            if (signal?.aborted) {
                reject(abortError());
                drain();
                return;
            }
            gate.active += 1;
            let pending;
            try {
                pending = run();
            } catch (err) {
                finish(reject, err);
                return;
            }
            Promise.resolve(pending).then(
                (value) => finish(resolve, value),
                (err) => finish(reject, err),
            );
        };
        const cancel = () => {
            if (!queued) return;
            queued = false;
            const index = gate.waiters.indexOf(start);
            if (index >= 0) gate.waiters.splice(index, 1);
            signal?.removeEventListener('abort', cancel);
            cleanGate();
            reject(abortError());
        };

        if (signal?.aborted) {
            cleanGate();
            reject(abortError());
        } else if (gate.active < EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency) {
            start();
        } else {
            queued = true;
            gate.waiters.push(start);
            signal?.addEventListener('abort', cancel, { once: true });
        }
    });
}

// Read the explorer's page ceiling: the feed filters by at most one pair, and
// one round lists every pair, so a full page holds a whole round of up to 100.
const SNAPSHOT_READ_LIMIT = 100;

/** True for a launch coin; a user-added chain's explorer may serve another feed. */
function sharesOracleFeed(chainCoin) {
    return Object.hasOwn(COINGECKO_ID_BY_COIN, chainCoin);
}

// Start the next explorer's read when the current one has not answered by then.
const SNAPSHOT_HEDGE_MS = 2_000;

// Cap the whole failover at the two timed attempts one read was allowed before
// the reads were shared, so a hung host never delays the fallback longer.
const SNAPSHOT_FAILOVER_BUDGET_MS = DEFAULT_FETCH_TIMEOUT_MS * (DEFAULT_FETCH_RETRIES + 1);

/** List snapshot URLs in try order: the wanted coins' explorers, then the other
 *  launch coins' as spares; a user-added chain has no spares. */
function oracleSnapshotUrls(chainCoins) {
    const urlsOf = (coins) => coins.map(explorerUrlForCoin).filter(Boolean)
        .map((base) => `${base}/api/price_snapshots/FINALIZED/status?limit=${SNAPSHOT_READ_LIMIT}`);
    const own = urlsOf(chainCoins);
    if (own.length === 0 || !chainCoins.every(sharesOracleFeed)) return own;
    // Keep a configured venue's spares inside that venue.
    const spares = Object.keys(deps.explorerUrlByCoin || COINGECKO_ID_BY_COIN).filter(sharesOracleFeed);
    return [...new Set([...own, ...urlsOf(spares)])];
}

function snapshotRowsOf(json) {
    return Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
}

/** Merge answered feeds in try order: each pair keeps the rows of the first feed
 *  that prices it freshly, and a pair no feed prices is dropped. */
function mergeSnapshotFeeds(feeds, nowMs) {
    const taken = new Set();
    const merged = [];
    for (const rows of feeds) {
        const fresh = new Set();
        for (const row of rows) {
            const pair = row?.coin_pair;
            if (typeof pair !== 'string' || taken.has(pair) || fresh.has(pair)) continue;
            if (oracleRateFromRows(rows, pair, nowMs) != null) fresh.add(pair);
        }
        for (const row of rows) if (fresh.has(row?.coin_pair)) merged.push(row);
        for (const pair of fresh) taken.add(pair);
    }
    return merged;
}

/** Read feeds until the merged rows price every wanted pair freshly, within the
 *  failover budget; reject only when no explorer answered. */
function readSnapshotFeeds(fetchImpl, urls, wantedPairs, nowMs, signal) {
    return new Promise((resolve, reject) => {
        // Cancel losing and leftover reads apart from the callers' signal.
        const reads = new AbortController();
        const feeds = new Array(urls.length);
        const refusedHosts = new Set();
        let next = 0;
        let pending = 0;
        let failure;
        let hedge = null;
        let done = false;

        const merged = () => mergeSnapshotFeeds(feeds.filter(Boolean), nowMs);
        const finish = (settle, value) => {
            if (done) return;
            done = true;
            clearTimeout(hedge);
            clearTimeout(budget);
            signal.removeEventListener('abort', onAbort);
            reads.abort();
            settle(value);
        };
        const settleWithAnswers = () => {
            if (feeds.some(Boolean)) finish(resolve, merged());
            else finish(reject, failure || Object.assign(new Error('Price feed timed out.'), { name: 'NetworkTimeoutError' }));
        };
        const satisfied = () => {
            const rows = merged();
            return rows.length > 0 && [...wantedPairs].every((pair) => oracleRateFromRows(rows, pair, nowMs) != null);
        };
        const launch = () => {
            clearTimeout(hedge);
            while (next < urls.length && refusedHosts.has(new URL(urls[next]).host)) next += 1;
            if (next >= urls.length) {
                if (pending === 0) settleWithAnswers();
                return;
            }
            const index = next;
            next += 1;
            const url = urls[index];
            const { host } = new URL(url);
            pending += 1;
            // Hold the next read while this host is sending its answer.
            const answering = () => clearTimeout(hedge);
            runBoundedSnapshotRead(host, reads.signal, () => fetchJson(fetchImpl, url, reads.signal, answering)).then(
                (json) => { feeds[index] = snapshotRowsOf(json); },
                (err) => {
                    failure = err;
                    // Skip a refusing host's other coins: they share its rate limit.
                    if (err?.status === 429) refusedHosts.add(host);
                },
            ).then(() => {
                pending -= 1;
                if (done) return;
                if (satisfied()) finish(resolve, merged());
                else launch();
            });
            if (next < urls.length) hedge = setTimeout(launch, SNAPSHOT_HEDGE_MS);
        };
        const onAbort = () => finish(reject, abortError());
        const budget = setTimeout(settleWithAnswers, SNAPSHOT_FAILOVER_BUDGET_MS);

        if (signal.aborted) {
            onAbort();
            return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
        launch();
    });
}

/** Read snapshot rows once for launch coins or one user-added chain, each caller
 *  adding the `pairs` it needs; null when no coin has an explorer. */
async function fetchOracleSnapshotRows(fetchImpl, chainCoins, { nowMs, signal, pairs = [] }) {
    const urls = oracleSnapshotUrls(chainCoins);
    if (urls.length === 0) return null;
    const key = [...urls].sort().join(' ');
    let entry = snapshotReads.get(key);
    // Start over when every earlier caller has already cancelled the read.
    if (!entry || entry.controller.signal.aborted) {
        const wantedPairs = new Set();
        entry = Object.assign(startSharedRefresh((sharedSignal) => (
            readSnapshotFeeds(fetchImpl, urls, wantedPairs, nowMs, sharedSignal).finally(() => {
                if (snapshotReads.get(key) === entry) snapshotReads.delete(key);
            })
        )), { wantedPairs });
        snapshotReads.set(key, entry);
    }
    for (const pair of pairs) entry.wantedPairs.add(pair);
    return joinSharedRefresh(entry, signal);
}

/** The fresh positive rate for `pair` in snapshot rows, else null. */
function oracleRateFromRows(rows, pair, nowMs) {
    const row = rows.find((r) => r && r.coin_pair === pair);
    if (!row) return null;
    const rate = Number(row.price);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    // Staleness: prefer the snapshot's chain-anchored block timestamp
    // (unix seconds); fall back to the row's created_at.
    let tsMs = null;
    if (row.block_timestamp != null && Number.isFinite(Number(row.block_timestamp))) {
        tsMs = Number(row.block_timestamp) * 1000;
    } else if (row.created_at != null) {
        const parsed = Date.parse(row.created_at);
        if (Number.isFinite(parsed)) tsMs = parsed;
    }
    if (tsMs == null) return null;
    const ageMs = nowMs - tsMs;
    if (ageMs > ORACLE_STALE_MS || ageMs < -PRICE_TIMESTAMP_FUTURE_SKEW_MS) return null;
    return rate;
}

/** Return `{ rates: { coin: rate }, fetchedAt }` for the coins the shared CoinGecko fallback
 *  prices. Throws on transport errors and while a refusal is waited out. */
async function fetchCoingeckoRates(fetchImpl, chainCoins, fiatCurrency, force, signal) {
    const vs = String(fiatCurrency).toLowerCase();
    /** @type {Record<string, number>} */
    const rates = {};
    if (!chainCoins.some((c) => COINGECKO_ID_BY_COIN[c])) return { rates, fetchedAt: deps.now() };
    const { data, fetchedAt } = await fetchCoingeckoSpot(fetchImpl, vs, { now: deps.now, signal, force });
    for (const coin of chainCoins) {
        const id = COINGECKO_ID_BY_COIN[coin];
        const rate = Number(data?.[id]?.[vs]);
        if (Number.isFinite(rate) && rate > 0) rates[coin] = rate;
    }
    return { rates, fetchedAt };
}

/**
 * True for exactly the URLs this module requests: CoinGecko's simple-price
 * endpoint, and the oracle snapshot and DEX market routes under a launch
 * coin's mainnet explorer. A shell whose page cannot fetch (the desktop
 * renderer pins connect-src 'self') forwards price requests to its host
 * process, and the host fetches only what this accepts, so the forwarder
 * is never a general-purpose fetch.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isFiatRateSourceUrl(url) {
    let u;
    try {
        u = new URL(String(url));
    } catch {
        return false;
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (u.origin + u.pathname === `${COINGECKO_API_BASE}/simple/price`) return true;
    for (const coin of Object.keys(COINGECKO_ID_BY_COIN)) {
        const base = explorerUrlForCoin(coin);
        if (!base) continue;
        let b;
        try {
            b = new URL(base);
        } catch {
            continue;
        }
        if (u.origin !== b.origin || !u.pathname.startsWith(`${b.pathname}/api/`)) continue;
        const rest = u.pathname.slice(b.pathname.length);
        if (rest === '/api/price_snapshots/FINALIZED/status') return true;
        if (/^\/api\/market\/[^/]+\/[^/]+$/.test(rest)) return true;
        // Every market against one tick, the token batch's one read.
        if (/^\/api\/markets\/[^/]+$/.test(rest)) return true;
        // Home's value chart: every token's price series, one read per chain.
        if (rest === '/api/price_history') return true;
    }
    return false;
}

/** Assets one price-history read carries (the explorer refuses more). */
export const PRICE_HISTORY_ASSETS_MAX = 50;
/** Buckets one price-history read may span (the explorer refuses more). */
export const PRICE_HISTORY_BUCKETS_MAX = 1000;
const PRICE_HISTORY_INTERVAL_S = { hour: 3600, day: 86400 };

/**
 * Price series for up to 50 assets from a launch coin's mainnet explorer
 * (GET /{COIN}/api/price_history): oracle series in USD and DEX series in the
 * coin, each naming its source. The oracle feed publishes USD pairs only, so
 * the series are always asked for in USD; a caller showing another currency
 * scales them to its own rate now. `from` is clamped so the span stays within
 * the explorer's bucket ceiling. Null when the coin has no explorer. Throws on
 * transport errors and on a body that is not the route's shape.
 *
 * @param {object} args
 * @param {string} args.chainCoin             coin family, e.g. 'bitcoin'
 * @param {string[]} args.assets              tickers, at most 50
 * @param {'hour' | 'day'} args.interval
 * @param {number} args.from                  unix seconds
 * @param {number} [args.to]                  unix seconds, default now
 * @param {AbortSignal} [args.signal]
 * @returns {Promise<{ series: Array<{ asset: string, source: 'oracle' | 'dex', quote: string, points: Array<{ t: number, price: string }> }>, missing: string[], quote: string } | null>}
 */
export async function fetchPriceHistory({ chainCoin, assets, interval, from, to, signal } = {}) {
    const base = explorerUrlForCoin(chainCoin);
    if (!base) return null;
    const list = [...new Set((assets || []).map((a) => String(a || '').trim()).filter(Boolean))];
    if (list.length === 0) return { series: [], missing: [], quote: tickerForCoin(chainCoin) };
    if (list.length > PRICE_HISTORY_ASSETS_MAX) throw new Error(`fetchPriceHistory: at most ${PRICE_HISTORY_ASSETS_MAX} assets per read`);
    const step = PRICE_HISTORY_INTERVAL_S[interval];
    if (!step) throw new Error('fetchPriceHistory: interval must be hour or day');
    const toS = Math.floor(Number.isFinite(to) ? to : deps.now() / 1000);
    const floor = toS - (PRICE_HISTORY_BUCKETS_MAX - 2) * step;
    const fromS = Math.max(0, floor, Math.floor(Number.isFinite(from) ? from : floor));
    // A ticker with a comma is sent as its own repeated parameter, which the
    // route does not split.
    const params = new URLSearchParams();
    if (list.some((a) => a.includes(','))) for (const a of list) params.append('assets', a);
    else params.set('assets', list.join(','));
    params.set('interval', interval);
    params.set('from', String(fromS));
    params.set('to', String(toS));
    params.set('fiat', 'USD');
    const fetchImpl = resolveFetch();
    if (!fetchImpl) throw new Error('fetchPriceHistory: fetch unavailable');
    const json = await fetchJson(fetchImpl, `${base}/api/price_history?${params.toString()}`, signal);
    if (!json || typeof json !== 'object' || !Array.isArray(json.series)) {
        throw new Error('fetchPriceHistory: the answer is not a price history');
    }
    return {
        series: json.series.filter((s) => s && typeof s.asset === 'string' && Array.isArray(s.points)),
        missing: Array.isArray(json.missing) ? json.missing : [],
        quote: typeof json.quote === 'string' ? json.quote : tickerForCoin(chainCoin),
    };
}

/**
 * Override the module's network/clock deps. Shells call this once at
 * boot when they need a non-default fetch (or a fixed explorer URL
 * set, e.g. a regtest venue); tests use it to inject fakes.
 *
 * @param {{ fetch?: typeof fetch, now?: () => number, explorerUrlByCoin?: Record<string, string> }} next
 */
export function configureFiatRateSource(next = {}) {
    deps = {
        fetch: next.fetch ?? deps.fetch,
        now: next.now ?? deps.now,
        explorerUrlByCoin: next.explorerUrlByCoin ?? deps.explorerUrlByCoin,
    };
}

/**
 * Refresh the fiat-rate cache for the given coin families. Oracle
 * first, CoinGecko fallback per §45. Coins whose cached rate
 * is younger than REFRESH_TTL_MS are skipped unless `force`. A total
 * failure keeps any prior cached rate (better a slightly old price
 * than a blank one mid-session).
 *
 * `allowCoingeckoFallback` lets callers honor the
 * `privacy.priceDataEnabled` setting: the oracle explorer call reveals
 * nothing beyond normal wallet API traffic, but CoinGecko is a third
 * party, so an opted-out user never hits it from this path either.
 *
 * @param {object} opts
 * @param {string[]} opts.chainCoins
 * @param {string} [opts.fiatCurrency]              default 'USD'
 * @param {boolean} [opts.allowCoingeckoFallback]   default true
 * @param {boolean} [opts.force]                    default false
 * @param {AbortSignal} [opts.signal]                cancels in-flight requests and backoff
 * @returns {Promise<{ updated: string[] }>}        coins whose rate changed
 */
export async function refreshFiatRates({
    chainCoins,
    fiatCurrency = 'USD',
    allowCoingeckoFallback = true,
    force = false,
    signal,
} = {}) {
    if (!Array.isArray(chainCoins) || chainCoins.length === 0) return { updated: [] };
    hydratePersistedRates();
    const fetchImpl = resolveFetch();
    if (!fetchImpl) return { updated: [] };
    const nowMs = deps.now();

    const wanted = Array.from(new Set(chainCoins)).filter((coin) => {
        if (typeof coin !== 'string' || coin.length === 0) return false;
        if (force) return true;
        const missAt = readCacheEntry(coinMissAt, cacheKey(coin, fiatCurrency));
        if (missAt != null && nowMs - missAt <= MISS_TTL_MS) return false;
        const hit = readCacheEntry(rateCache, cacheKey(coin, fiatCurrency));
        return !hit || hit.rate.stale || !isFreshRate(hit.fetchedAtMs, nowMs);
    });
    if (wanted.length === 0) return { updated: [] };

    const refreshKey = (coin) => `${cacheKey(coin, fiatCurrency)}|fallback:${allowCoingeckoFallback}`;
    if (signal?.aborted) throw abortError();
    const owned = [];
    const joined = new Set();
    for (const coin of wanted) {
        const active = coinRefreshes.get(refreshKey(coin));
        if (active) joined.add(active);
        else owned.push(coin);
    }

    if (owned.length > 0) {
        /** @type {SharedRefresh} */
        const refresh = startSharedRefresh((sharedSignal) => refreshFiatRateBatch({
            wanted: owned,
            fiatCurrency,
            allowCoingeckoFallback,
            force,
            fetchImpl,
            nowMs,
            signal: sharedSignal,
        }).finally(() => {
            for (const coin of owned) {
                const key = refreshKey(coin);
                if (coinRefreshes.get(key) === refresh) coinRefreshes.delete(key);
            }
        }));
        for (const coin of owned) coinRefreshes.set(refreshKey(coin), refresh);
        joined.add(refresh);
    }

    const results = await Promise.all([...joined].map((entry) => joinSharedRefresh(entry, signal)));
    const updated = new Set(results.flatMap((result) => result.updated));
    return { updated: wanted.filter((coin) => updated.has(coin)) };
}

async function refreshFiatRateBatch({
    wanted,
    fiatCurrency,
    allowCoingeckoFallback,
    force,
    fetchImpl,
    nowMs,
    signal,
}) {

    /** @type {string[]} */
    const updated = [];
    const put = (coin, rate, source, fetchedAtMs = nowMs) => {
        writeCacheEntry(rateCache, cacheKey(coin, fiatCurrency), {
            rate: Object.freeze({
                rate,
                chainCoin: coin,
                fiatCurrency,
                source,
                fetchedAt: new Date(fetchedAtMs).toISOString(),
                stale: false,
            }),
            fetchedAtMs,
        }, NATIVE_RATE_CACHE_MAX);
        coinMissAt.delete(cacheKey(coin, fiatCurrency));
        updated.push(coin);
    };

    // Read one feed for all launch coins, and each user-added chain's own. The
    // on-chain feed is USD only; any other currency goes to the fallback.
    const unresolved = [];
    const rowsByCoin = new Map();
    if (fiatCurrency === 'USD') {
        const launchCoins = wanted.filter(sharesOracleFeed);
        const groups = wanted.filter((coin) => !sharesOracleFeed(coin)).map((coin) => [coin]);
        if (launchCoins.length > 0) groups.unshift(launchCoins);
        await Promise.all(groups.map(async (coins) => {
            try {
                const pairs = coins.map((coin) => `${tickerForCoin(coin)}/USD`);
                const rows = await fetchOracleSnapshotRows(fetchImpl, coins, { nowMs, signal, pairs });
                for (const coin of coins) rowsByCoin.set(coin, rows);
            } catch (err) {
                if (signal?.aborted) throw err;
            }
        }));
    }
    for (const coin of wanted) {
        const rows = rowsByCoin.get(coin);
        const rate = rows ? oracleRateFromRows(rows, `${tickerForCoin(coin)}/USD`, nowMs) : null;
        if (rate != null && isPlausibleNativeRate(coin, fiatCurrency, rate)) {
            put(coin, rate, 'oracle');
        } else {
            unresolved.push(coin);
        }
    }

    // Fallback pass, one batched call for everything the oracle
    // couldn't serve.
    if (unresolved.length > 0 && allowCoingeckoFallback) {
        try {
            const { rates, fetchedAt } = await fetchCoingeckoRates(fetchImpl, unresolved, fiatCurrency, force, signal);
            for (const [coin, rate] of Object.entries(rates)) {
                if (isPlausibleNativeRate(coin, fiatCurrency, rate)) put(coin, rate, 'coingecko', fetchedAt);
            }
        } catch (err) {
            if (signal?.aborted) throw err;
            // Keep whatever the cache already holds.
        }
    }

    let staleChanged = false;
    for (const coin of wanted) {
        if (!updated.includes(coin)) {
            writeCacheEntry(coinMissAt, cacheKey(coin, fiatCurrency), nowMs, NATIVE_RATE_CACHE_MAX);
            staleChanged = markCachedRateStale(
                rateCache,
                cacheKey(coin, fiatCurrency),
                nowMs,
                NATIVE_RATE_CACHE_MAX,
            ) || staleChanged;
        }
    }

    if (updated.length > 0) persistRates();
    if (updated.length > 0 || staleChanged) notifyListeners();
    return { updated };
}

/**
 * Look up a fiat rate for the chain's native coin. Synchronously hydrates
 * a persisted observation when available and marks it stale until
 * `refreshFiatRates` replaces it. Returns null when neither memory nor
 * persisted storage has a valid rate (§45.4: no data means no number).
 *
 * @param {object} opts
 * @param {string} opts.chainCoin
 * @param {string} [opts.fiatCurrency]   default 'USD'
 * @returns {FiatRate | null}
 */
export function getFiatRate({ chainCoin, fiatCurrency = 'USD' } = {}) {
    if (typeof chainCoin !== 'string' || chainCoin.length === 0) return null;
    hydratePersistedRates();
    const key = cacheKey(chainCoin, fiatCurrency);
    markCachedRateStale(rateCache, key, deps.now(), NATIVE_RATE_CACHE_MAX);
    const hit = readCacheEntry(rateCache, key);
    return hit ? hit.rate : null;
}

/**
 * Subscribe to rate-cache changes. Returns an unsubscribe function.
 * Used by `useFiatRate` (via useSyncExternalStore) so views re-render
 * when a refresh lands.
 *
 * @param {() => void} fn
 * @returns {() => void}
 */
export function subscribeFiatRates(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

// --- Per-tick (token) rates, ---------------------------------
//
// Everything above prices a COIN FAMILY. A token amount is a different
// question with a different answer, and answering it with the coin's
// rate is the defect exists to kill: 50,000 XCHAIN priced at the
// BTC rate renders as billions of dollars, in the same confident
// "≈ $X.XX" styling a correct number would use.
//
// Two sources, tried in this order:
//   1. the on-chain PRICE oracle, for a token that has its own USD pair
//      in the finalized feed (XCHAIN/USD, derived from realized fills
//      by the hub's XchainPriceSource),
//   2. the token's DEX market against the chain's native coin, with the
//      coin's own fiat rate applied to convert.
// A token with neither is worth exactly nothing to guess at, so it
// stays null and the UI shows no fiat (§45.4).

// A market row the indexer has not recomputed in this long means the
// feed is not being kept up, whatever its last fill said.
const MARKET_STALE_MS = 7 * 24 * 60 * 60 * 1000;

// A token with no oracle pair and no market is the COMMON case, and the
// answer costs two round trips to reach. Remember the miss for a short
// while so a form whose tick field is being typed into character by
// character does not re-ask on every keystroke. Shorter than the hit
// TTL: a market appearing is news we want reasonably soon.
const MISS_TTL_MS = 60 * 1000;

/** @type {Map<string, { rate: FiatRate | null, fetchedAtMs: number, missAtMs?: number }>} */
const tokenRateCache = new Map();

/** @type {Map<string, SharedRefresh>} */
const tokenRefreshes = new Map();

function tokenCacheKey(chainCoin, tick, fiatCurrency) {
    return `${chainCoin}|${tick}|${fiatCurrency}`;
}

function normalizeTick(tick) {
    return String(tick ?? '').trim().toUpperCase();
}

/**
 * Price of `tick` denominated in `quote` from an explorer market row.
 * The explorer normalizes a row so tick1 is the requested base, but it
 * only does that when the request named both sides, so read whichever
 * orientation the row actually arrived in. `tickN_price` is the last
 * fill's price of tickN in the OTHER tick (indexer src/db/orders/market_reads.js getPrice).
 */
function marketPriceOf(row, tick, quote) {
    const t1 = normalizeTick(row?.tick1);
    const t2 = normalizeTick(row?.tick2);
    if (t1 === tick && t2 === quote) return Number(row.tick1_price);
    if (t2 === tick && t1 === quote) return Number(row.tick2_price);
    return NaN;
}

function marketChange24hOf(row, tick, quote) {
    const t1 = normalizeTick(row?.tick1);
    const t2 = normalizeTick(row?.tick2);
    const raw = t1 === tick && t2 === quote
        ? (row?.tick1_24hr_change ?? row?.change_24h ?? row?.change24h)
        : t2 === tick && t1 === quote
            ? (row?.tick2_24hr_change ?? row?.change_24h ?? row?.change24h)
            : null;
    if (raw === null || raw === undefined || String(raw).trim() === '') return null;
    const value = Number(String(raw).replace('%', '').trim());
    return Number.isFinite(value) ? value : null;
}

/**
 * Secondary source: the token's last DEX fill price against the native
 * coin. Returns the coin price and optional 24-hour change, or null when
 * the market has no usable price. Throws on transport errors (caller gives up).
 */
async function fetchMarketPriceInCoin(fetchImpl, chainCoin, tick, nativeTicker, nowMs, signal) {
    const base = explorerUrlForCoin(chainCoin);
    if (!base) return null;
    const url = `${base}/api/market/${encodeURIComponent(tick)}/${encodeURIComponent(nativeTicker)}`;
    const json = await fetchJson(fetchImpl, url, signal);
    const rows = Array.isArray(json?.data) ? json.data
        : Array.isArray(json) ? json
            : json?.data ? [json.data] : [];
    for (const row of rows) {
        const priced = marketRowPrice(row, tick, nativeTicker, nowMs);
        if (priced) return priced;
    }
    return null;
}

/** A market row's usable price of `tick` in `quote`, or null. */
function marketRowPrice(row, tick, quote, nowMs) {
    const price = marketPriceOf(row, tick, quote);
    if (!Number.isFinite(price) || price <= 0) return null;
    // `last_updated` is the indexer's last recompute of the row (unix
    // seconds, block time), not the age of the fill it prices, so it
    // bounds how stale the DATA can be rather than the trade. That is
    // still the only freshness signal this endpoint gives us.
    const tsMs = Number(row.last_updated) * 1000;
    if (!Number.isFinite(tsMs) || tsMs <= 0) return null;
    const ageMs = nowMs - tsMs;
    if (ageMs > MARKET_STALE_MS || ageMs < -PRICE_TIMESTAMP_FUTURE_SKEW_MS) return null;
    return { price, change24hPct: marketChange24hOf(row, tick, quote) };
}

// The explorer serves at most 100 markets per list read. Its getMarkets
// reader ignores ?page= (it runs its own query without the page OFFSET), so
// a second page would only repeat the first: the batch reads one, the 100
// newest markets against the coin. A token whose market is older stays
// unpriced in the batch, as a token with no market does.
const MARKETS_LIMIT = 100;

/**
 * The batch's secondary source: every market against the native coin in one
 * read (`/api/markets/{coin}`), kept for the wanted ticks only. Returns a Map
 * of tick to `{ price, change24hPct }`. Throws on transport errors (caller
 * gives up).
 */
async function fetchMarketPricesInCoin(fetchImpl, chainCoin, nativeTicker, ticks, nowMs, signal) {
    const out = new Map();
    const base = explorerUrlForCoin(chainCoin);
    if (!base) return out;
    const url = `${base}/api/markets/${encodeURIComponent(nativeTicker)}?limit=${MARKETS_LIMIT}`;
    const json = await fetchJson(fetchImpl, url, signal);
    const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
    for (const row of rows) {
        const t1 = normalizeTick(row?.tick1);
        const t2 = normalizeTick(row?.tick2);
        const tick = t1 === nativeTicker ? t2 : t2 === nativeTicker ? t1 : '';
        if (!ticks.has(tick) || out.has(tick)) continue;
        const priced = marketRowPrice(row, tick, nativeTicker, nowMs);
        if (priced) out.set(tick, priced);
    }
    return out;
}

/** True when a token's cached rate (or its remembered miss) is due a refresh. */
function tokenRateDue(hit, nowMs) {
    if (!hit) return true;
    if (hit.rate && !hit.rate.stale && isFreshRate(hit.fetchedAtMs, nowMs)) return false;
    const missAtMs = hit.missAtMs ?? (hit.rate ? null : hit.fetchedAtMs);
    return !(missAtMs != null && nowMs - missAtMs >= 0 && nowMs - missAtMs <= MISS_TTL_MS);
}

/**
 * A token whose refresh resolved nothing keeps whatever the cache holds,
 * exactly as the coin path does: its observation timestamp stays unchanged so
 * freshness remains honest, while missAtMs throttles retries. Returns whether
 * a held rate just turned stale (listeners should hear of it).
 */
function recordTokenMiss(key, hit, nowMs) {
    if (hit?.rate) {
        markCachedRateStale(tokenRateCache, key, nowMs, TOKEN_RATE_CACHE_MAX);
        const retained = readCacheEntry(tokenRateCache, key);
        writeCacheEntry(tokenRateCache, key, { ...retained, missAtMs: nowMs }, TOKEN_RATE_CACHE_MAX);
        return Boolean(retained?.rate?.stale && !hit.rate.stale);
    }
    writeCacheEntry(tokenRateCache, key, { rate: null, fetchedAtMs: nowMs, missAtMs: nowMs }, TOKEN_RATE_CACHE_MAX);
    return false;
}

function writeTokenRate(key, { chainCoin, tick, fiatCurrency, nowMs }, rate, source, change24hPct = null) {
    writeCacheEntry(tokenRateCache, key, {
        rate: Object.freeze({
            rate,
            chainCoin,
            tick,
            fiatCurrency,
            source,
            fetchedAt: new Date(nowMs).toISOString(),
            stale: false,
            change24hPct,
        }),
        fetchedAtMs: nowMs,
    }, TOKEN_RATE_CACHE_MAX);
}

/**
 * Refresh the cached fiat rates of many tokens at once (Home's Balances
 * list). The reads follow the chains, never the tokens: one oracle snapshot
 * read for the launch coins (shared with the coins' own refresh when both run
 * at once), then per coin family the coin's rate (TTL-cached) and one read of the
 * 100 newest markets against the coin. Each token then takes its oracle
 * pair, else its market price converted through the coin rate, else stays
 * unpriced (§45.4). The same TTL, miss throttle and in-flight sharing as
 * `refreshTokenFiatRate` apply per token, and only the asked-for ticks are
 * written.
 *
 * @param {object} opts
 * @param {Array<{ chainCoin: string, tick: string, nativeTicker: string }>} opts.tokens
 * @param {string} [opts.fiatCurrency]             default 'USD'
 * @param {boolean} [opts.allowCoingeckoFallback]  default true
 * @param {boolean} [opts.force]                   default false
 * @param {AbortSignal} [opts.signal]               cancels in-flight requests and backoff
 * @returns {Promise<{ updated: string[] }>}       `${chainCoin}|${tick}` of each rate that changed
 */
export async function refreshTokenFiatRates({
    tokens,
    fiatCurrency = 'USD',
    allowCoingeckoFallback = true,
    force = false,
    signal,
} = {}) {
    if (!Array.isArray(tokens) || tokens.length === 0) return { updated: [] };
    hydratePersistedRates();
    const fetchImpl = resolveFetch();
    if (!fetchImpl) return { updated: [] };
    const nowMs = deps.now();

    // Group the due ticks by chain; a tick another refresh is already
    // reading joins that refresh instead.
    const groups = new Map();
    const joined = new Set();
    for (const token of tokens) {
        const chainCoin = token?.chainCoin;
        const t = normalizeTick(token?.tick);
        const n = normalizeTick(token?.nativeTicker);
        if (typeof chainCoin !== 'string' || chainCoin.length === 0) continue;
        if (t.length === 0 || n.length === 0 || t === n || /[/?#\\]/.test(t)) continue;
        const key = tokenCacheKey(chainCoin, t, fiatCurrency);
        const hit = readCacheEntry(tokenRateCache, key);
        if (!force && !tokenRateDue(hit, nowMs)) continue;
        const active = tokenRefreshes.get(`${key}|fallback:${allowCoingeckoFallback}`);
        if (active) {
            joined.add(active);
            continue;
        }
        const groupKey = `${chainCoin}|${n}`;
        if (!groups.has(groupKey)) groups.set(groupKey, { chainCoin, nativeTicker: n, hits: new Map() });
        groups.get(groupKey).hits.set(t, hit);
    }
    if (signal?.aborted) throw abortError();

    for (const group of groups.values()) {
        const refreshKeys = [...group.hits.keys()].map((t) => (
            `${tokenCacheKey(group.chainCoin, t, fiatCurrency)}|fallback:${allowCoingeckoFallback}`
        ));
        /** @type {SharedRefresh} */
        const refresh = startSharedRefresh((sharedSignal) => refreshChainTokenRates({
            ...group,
            fiatCurrency,
            allowCoingeckoFallback,
            fetchImpl,
            nowMs,
            signal: sharedSignal,
        }).finally(() => {
            for (const refreshKey of refreshKeys) {
                if (tokenRefreshes.get(refreshKey) === refresh) tokenRefreshes.delete(refreshKey);
            }
        }));
        for (const refreshKey of refreshKeys) tokenRefreshes.set(refreshKey, refresh);
        joined.add(refresh);
    }
    if (joined.size === 0) return { updated: [] };

    const results = await Promise.all([...joined].map((entry) => joinSharedRefresh(entry, signal)));
    // A joined single-token refresh answers `{ updated: boolean }`; only the
    // batches name what they priced.
    return { updated: [...new Set(results.flatMap((result) => (Array.isArray(result?.updated) ? result.updated : [])))] };
}

async function refreshChainTokenRates({
    chainCoin,
    nativeTicker,
    hits,
    fiatCurrency,
    allowCoingeckoFallback,
    fetchImpl,
    nowMs,
    signal,
}) {
    const updated = [];
    const keyOf = (t) => tokenCacheKey(chainCoin, t, fiatCurrency);
    const put = (t, rate, source, change24hPct) => {
        writeTokenRate(keyOf(t), { chainCoin, tick: t, fiatCurrency, nowMs }, rate, source, change24hPct);
        updated.push(`${chainCoin}|${t}`);
    };
    let remaining = [...hits.keys()];

    // The coin's rate converts market prices. Its refresh starts first so
    // its snapshot read is in flight before the token pairs ask for the same
    // feed, and the two share one read. It always settles (an error comes back
    // as the value), so an unawaited refresh never rejects unhandled.
    const coinRefresh = refreshFiatRates({ chainCoins: [chainCoin], fiatCurrency, allowCoingeckoFallback, signal })
        .then(() => null, (err) => err);

    // 1. Each token's own oracle pair, from the one shared snapshot read.
    //    The feed publishes USD pairs only.
    if (fiatCurrency === 'USD') {
        try {
            const rows = (await fetchOracleSnapshotRows(fetchImpl, [chainCoin], { nowMs, signal })) || [];
            remaining = remaining.filter((t) => {
                const rate = oracleRateFromRows(rows, `${t}/USD`, nowMs);
                if (rate == null) return true;
                put(t, rate, 'oracle', null);
                return false;
            });
        } catch (err) {
            if (signal?.aborted) throw err;
            // Fall through to the markets.
        }
    }

    // 2. The DEX markets, converted through the coin's own rate. Without it
    //    a market price is only a coin-denominated number.
    if (remaining.length > 0) {
        const coinError = await coinRefresh;
        if (coinError && signal?.aborted) throw coinError;
        // Otherwise the cache read below decides.
        const coinRate = getFiatRate({ chainCoin, fiatCurrency });
        if (coinRate) {
            try {
                const prices = await fetchMarketPricesInCoin(
                    fetchImpl, chainCoin, nativeTicker, new Set(remaining), nowMs, signal,
                );
                remaining = remaining.filter((t) => {
                    const market = prices.get(t);
                    const fiat = market ? market.price * coinRate.rate : null;
                    if (fiat == null || !Number.isFinite(fiat) || fiat <= 0) return true;
                    put(t, fiat, 'market', market.change24hPct);
                    return false;
                });
            } catch (err) {
                if (signal?.aborted) throw err;
                // Keep whatever the cache already holds.
            }
        }
    }

    let staleChanged = false;
    for (const t of remaining) staleChanged = recordTokenMiss(keyOf(t), hits.get(t), nowMs) || staleChanged;
    if (updated.length > 0) persistRates();
    if (updated.length > 0 || staleChanged) notifyListeners();
    return { updated };
}

/**
 * Refresh the cached fiat rate for one token tick on one chain. Safe to
 * call on every render pass: it is TTL-throttled, and a blank or native
 * tick is a no-op (that case belongs to `getFiatRate`, not here).
 *
 * @param {object} opts
 * @param {string} opts.chainCoin                  coin family, e.g. 'bitcoin'
 * @param {string} opts.tick                       token ticker
 * @param {string} opts.nativeTicker               the chain's coin ticker, e.g. 'BTC'
 * @param {string} [opts.fiatCurrency]             default 'USD'
 * @param {boolean} [opts.allowCoingeckoFallback]  default true
 * @param {boolean} [opts.force]                   default false
 * @param {AbortSignal} [opts.signal]               cancels in-flight requests and backoff
 * @returns {Promise<{ updated: boolean }>}
 */
export async function refreshTokenFiatRate({
    chainCoin,
    tick,
    nativeTicker,
    fiatCurrency = 'USD',
    allowCoingeckoFallback = true,
    force = false,
    signal,
} = {}) {
    const t = normalizeTick(tick);
    const n = normalizeTick(nativeTicker);
    if (typeof chainCoin !== 'string' || chainCoin.length === 0) return { updated: false };
    // No native ticker means we cannot prove this tick is NOT the coin,
    // and pricing the coin as a token against itself is nonsense.
    if (t.length === 0 || n.length === 0 || t === n) return { updated: false };
    // No real ticker carries a path separator, and one would escape the
    // explorer's path-segment routing.
    if (/[/?#\\]/.test(t)) return { updated: false };

    hydratePersistedRates();

    const fetchImpl = resolveFetch();
    if (!fetchImpl) return { updated: false };
    const nowMs = deps.now();

    const key = tokenCacheKey(chainCoin, t, fiatCurrency);
    const hit = readCacheEntry(tokenRateCache, key);
    if (!force && !tokenRateDue(hit, nowMs)) return { updated: false };
    const refreshKey = `${key}|fallback:${allowCoingeckoFallback}`;
    if (signal?.aborted) throw abortError();
    const active = tokenRefreshes.get(refreshKey);
    if (active) {
        // A batch in flight answers with the list it priced; this caller
        // asked about one tick, so it gets that tick's yes or no.
        return joinSharedRefresh(active, signal).then((result) => (Array.isArray(result?.updated)
            ? { updated: result.updated.includes(`${chainCoin}|${t}`) }
            : result));
    }

    /** @type {SharedRefresh} */
    const refresh = startSharedRefresh((sharedSignal) => refreshTokenFiatRateUncached({
        chainCoin,
        tick: t,
        nativeTicker: n,
        fiatCurrency,
        allowCoingeckoFallback,
        fetchImpl,
        nowMs,
        key,
        hit,
        signal: sharedSignal,
    }).finally(() => {
        if (tokenRefreshes.get(refreshKey) === refresh) tokenRefreshes.delete(refreshKey);
    }));
    tokenRefreshes.set(refreshKey, refresh);
    return joinSharedRefresh(refresh, signal);
}

async function refreshTokenFiatRateUncached({
    chainCoin,
    tick: t,
    nativeTicker: n,
    fiatCurrency,
    allowCoingeckoFallback,
    fetchImpl,
    nowMs,
    key,
    hit,
    signal,
}) {
    const miss = () => {
        if (recordTokenMiss(key, hit, nowMs)) notifyListeners();
        return { updated: false };
    };
    const put = (rate, source, change24hPct = null) => {
        writeTokenRate(key, { chainCoin, tick: t, fiatCurrency, nowMs }, rate, source, change24hPct);
        persistRates();
        notifyListeners();
        return { updated: true };
    };

    // 1. The token's own oracle pair. The feed publishes USD pairs only.
    if (fiatCurrency === 'USD') {
        try {
            const rate = await fetchOracleSnapshotRate(fetchImpl, chainCoin, `${t}/USD`, nowMs, signal);
            if (rate != null) return put(rate, 'oracle');
        } catch (err) {
            if (signal?.aborted) throw err;
            // Fall through to the market.
        }
    }

    // 2. The DEX market, converted through the coin's own rate. Without
    //    that rate the market price is only a coin-denominated number,
    //    which is not what the caller asked for.
    await refreshFiatRates({ chainCoins: [chainCoin], fiatCurrency, allowCoingeckoFallback, signal })
        .catch((err) => {
            if (signal?.aborted) throw err;
            // The cache read below decides.
        });
    const coinRate = getFiatRate({ chainCoin, fiatCurrency });
    if (!coinRate) return miss();
    try {
        const market = await fetchMarketPriceInCoin(fetchImpl, chainCoin, t, n, nowMs, signal);
        const fiat = market == null ? null : market.price * coinRate.rate;
        if (fiat != null && Number.isFinite(fiat) && fiat > 0) {
            return put(fiat, 'market', market.change24hPct);
        }
    } catch (err) {
        if (signal?.aborted) throw err;
        // Keep whatever the cache already holds.
    }
    return miss();
}

/**
 * Look up a token's fiat rate. Synchronously hydrates a persisted
 * observation when available and otherwise returns null until
 * `refreshTokenFiatRate` lands one. The returned object is
 * reference-stable per refresh, so it can back a useSyncExternalStore
 * snapshot.
 *
 * @param {object} opts
 * @param {string} opts.chainCoin
 * @param {string} opts.tick
 * @param {string} [opts.fiatCurrency]   default 'USD'
 * @returns {FiatRate | null}
 */
export function getTokenFiatRate({ chainCoin, tick, fiatCurrency = 'USD' } = {}) {
    if (typeof chainCoin !== 'string' || chainCoin.length === 0) return null;
    hydratePersistedRates();
    const t = normalizeTick(tick);
    if (t.length === 0) return null;
    const key = tokenCacheKey(chainCoin, t, fiatCurrency);
    markCachedRateStale(tokenRateCache, key, deps.now(), TOKEN_RATE_CACHE_MAX);
    const hit = readCacheEntry(tokenRateCache, key);
    return hit && hit.rate ? hit.rate : null;
}

/** Test-only: clear the cache and injected deps. */
export function _resetPriceLookupForTests({ preservePersistent = false } = {}) {
    rateCache.clear();
    coinMissAt.clear();
    coinRefreshes.clear();
    tokenRateCache.clear();
    tokenRefreshes.clear();
    snapshotReads.clear();
    listeners.clear();
    persistedRatesHydrated = false;
    const fetchImpl = resolveFetch();
    if (fetchImpl) resetCoingecko(fetchImpl);
    if (!preservePersistent) {
        try { localRateStorage()?.removeItem(PERSISTED_RATES_KEY); } catch { /* tolerate */ }
    }
    deps = { fetch: null, now: () => Date.now(), explorerUrlByCoin: null };
}

/**
 * Convert a coin-denominated decimal string to fiat at the given rate.
 * Caller has already obtained the rate via `getFiatRate`.
 *
 * @param {string | number} coinAmount  decimal at coin scale (NOT sats)
 * @param {FiatRate} rate
 * @returns {number | null}            null when conversion fails
 */
export function coinToFiat(coinAmount, rate) {
    const exact = coinToFiatExact(coinAmount, rate);
    if (exact === null) return null;
    const converted = Number(exact);
    return Number.isFinite(converted) ? converted : null;
}

function plainDecimalNumber(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const raw = String(value);
    if (!/[eE]/.test(raw)) return raw;

    const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(raw);
    if (!match) return null;
    const sign = match[1];
    const integer = match[2];
    const fraction = match[3] || '';
    const digits = `${integer}${fraction}`;
    const decimalIndex = integer.length + Number(match[4]);
    if (decimalIndex <= 0) return `${sign}0.${'0'.repeat(-decimalIndex)}${digits}`;
    if (decimalIndex >= digits.length) {
        return `${sign}${digits}${'0'.repeat(decimalIndex - digits.length)}`;
    }
    return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
}

/** Convert a coin amount to an exact decimal string for display and form state. */
export function coinToFiatExact(coinAmount, rate) {
    const rateDecimal = plainDecimalNumber(rate?.rate);
    if (rateDecimal === null || rate.rate <= 0) return null;
    const amountDecimal = typeof coinAmount === 'number'
        ? plainDecimalNumber(coinAmount)
        : String(coinAmount);
    if (amountDecimal === null) return null;
    return multiplyDecimalStrings(amountDecimal, rateDecimal);
}

/**
 * Inverse: convert a fiat amount to coin scale. Returns a decimal
 * string at coin scale, suitable for placing into a SEND form's
 * AMOUNT field.
 *
 * @param {string | number} fiatAmount
 * @param {FiatRate} rate
 * @param {number} [decimals]      coin scale; default 8 for BTC/LTC/DOGE
 * @returns {string | null}
 */
export function fiatToCoin(fiatAmount, rate, decimals = 8) {
    const rateDecimal = plainDecimalNumber(rate?.rate);
    if (rateDecimal === null || rate.rate <= 0) return null;
    if (!rate?.tick && !isPlausibleNativeRate(rate?.chainCoin, rate?.fiatCurrency, rate?.rate)) return null;
    const amountDecimal = typeof fiatAmount === 'number'
        ? plainDecimalNumber(fiatAmount)
        : String(fiatAmount).trim();
    if (amountDecimal === null || !/^\d+(\.\d+)?$/.test(amountDecimal)) return null;
    return divideDecimalStrings(amountDecimal, rateDecimal, decimals);
}
