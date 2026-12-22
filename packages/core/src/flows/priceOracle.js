// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Native-coin price oracle: third-party data fetch for BTC / LTC / DOGE
// mainnet price, market cap, 24h change, 7-day sparkline, and 365-day
// daily price history. Used by the TokenDetail stats strip + chart.
//
// Privacy: this is the wallet's only opt-out telemetry. By default it
// hits api.coingecko.com to fetch USD prices when the user opens a
// native-coin detail page. The setting `privacy.priceDataEnabled`
// (default true) governs whether the call fires; the host handler
// short-circuits to `{ disabled: true }` when off. The Settings →
// Privacy section exposes the toggle with copy that explicitly names
// the third party and what's being revealed.
//
// Mitigations to keep the privacy damage minimal:
//   - Device-backed cache. 5 min for spot (price/marketCap/24h), 1 hour
//     for sparkline, and 6 hours for daily history. Reloads show the last
//     observation without another call. The tiers use the persisted keys
//     xchain-wallet:price-oracle-spot:v1,
//     xchain-wallet:price-oracle-sparkline:v1, and
//     xchain-wallet:price-oracle-history:v1.
//   - One batched spot call for all native chains. Optional chart tiers
//     make one separately cached request per coin only when requested;
//     daily-history calls are staggered by one second per coin.
//   - Testnet / regtest chains return null (no price data). No request
//     is made for them.
//
// The caller injects `fetch` and may inject `sleep` so this module is
// testable without network access or real stagger waits. In production
// the host wraps it with the global fetch from the browser / SW.

import { COINGECKO_API_BASE } from '../branding/branding.js';

import { fetchWithRetry } from '../shared/utils/fetchWithRetry.js';
import { isPlausibleNativeRate } from './price/ratePlausibility.js';

const SPOT_TTL_MS = 5 * 60 * 1000;
const SPARKLINE_TTL_MS = 60 * 60 * 1000;
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const HISTORY_STAGGER_MS = 1000;
const PERSISTED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PERSISTED_CACHE_MAX = 64;
const PERSISTED_SPOT_KEY = 'xchain-wallet:price-oracle-spot:v1';
const PERSISTED_SPARKLINE_KEY = 'xchain-wallet:price-oracle-sparkline:v1';
const PERSISTED_HISTORY_KEY = 'xchain-wallet:price-oracle-history:v1';

function isFreshAge(ageMs, ttlMs) {
    return ageMs >= 0 && ageMs <= ttlMs;
}

function abortError(signal) {
    if (signal?.reason) return signal.reason;
    if (typeof DOMException === 'function') return new DOMException('The request was cancelled.', 'AbortError');
    return Object.assign(new Error('The request was cancelled.'), { name: 'AbortError' });
}

function waitForHistoryStagger(ms, signal, sleep) {
    if (signal?.aborted) return Promise.reject(abortError(signal));
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', cancelled);
            fn(value);
        };
        const cancelled = () => finish(reject, abortError(signal));
        signal?.addEventListener('abort', cancelled, { once: true });
        Promise.resolve()
            .then(() => sleep(ms, signal))
            .then(() => finish(resolve), (err) => finish(reject, err));
    });
}

// CoinGecko's coin-id namespace. Only mainnet chains have a market
// price. Demo wallets supply their own fixture prices before this
// oracle is reached, while real testnet and regtest coins stay unpriced.
const COINGECKO_ID_BY_CHAIN = {
    'bitcoin-mainnet': 'bitcoin',
    'litecoin-mainnet': 'litecoin',
    'dogecoin-mainnet': 'dogecoin',
};

/**
 * @typedef {Object} NativePriceEntry
 * @property {number | null} priceFiat                 e.g. 67612.45 USD
 * @property {number | null} marketCapFiat             USD
 * @property {number | null} change24hPct              percent, signed
 * @property {number[] | null} sparkline               historical price points (oldest → newest); only populated when includeSparkline
 * @property {Array<[number, number]> | null} [historyDaily] daily [epoch ms, price] points (oldest to newest); only populated when includeHistory
 * @property {number} fetchedAt                        epoch ms when this entry was cached
 * @property {boolean} [stale]                         true when the returned cached observation is expired
 */

/**
 * @typedef {Object} PriceOracleResult
 * @property {boolean} [disabled]                      true when settings.privacy.priceDataEnabled = false
 * @property {Record<string, NativePriceEntry | null>} [prices]   keyed by chainId; null for chains with no price source (testnet/regtest)
 * @property {string} [error]                          present when the fetch failed; prices may still hold cached values
 */

/**
 * Build a price-oracle instance. Browser-backed shells hydrate the last
 * successful observations lazily, while Node and service-worker contexts
 * without localStorage continue to use only the in-memory cache.
 *
 * A spot price under the wallet's floor (price/ratePlausibility.js) is treated
 * as a missing price for that coin alone: nothing is stored, the last believable
 * observation stays, and the result carries the missing-price error. Chart
 * series are history, so they are not filtered. `allowLowPrices` turns the
 * floor off for a caller that reports the price itself, such as price alerts.
 *
 * @param {{ fetch: typeof fetch, now?: () => number, allowLowPrices?: boolean,
 *           sleep?: (ms: number, signal?: AbortSignal) => Promise<void> }} deps
 */
export function createPriceOracle({
    fetch,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    allowLowPrices = false,
}) {
    if (typeof fetch !== 'function') {
        throw new Error('createPriceOracle: fetch is required');
    }
    /** @type {Map<string, NativePriceEntry>} */
    const cache = new Map();
    /** @type {Map<string, { sparkline: number[], fetchedAt: number }>} */
    const sparklineCache = new Map();
    /** @type {Map<string, { historyDaily: Array<[number, number]>, fetchedAt: number }>} */
    const historyCache = new Map();
    /** @type {Map<string, Promise<{ error: string | null, aborted?: unknown }>>} */
    const spotRefreshes = new Map();
    /** @type {Map<string, Promise<{ error: string | null, aborted?: unknown }>>} */
    const sparklineRefreshes = new Map();
    /** @type {Map<string, Promise<{ error: string | null, aborted?: unknown }>>} */
    const historyRefreshes = new Map();
    /** @type {Map<string, number>} */
    const spotRefreshAttemptAt = new Map();
    /** @type {Map<string, number>} */
    const sparklineRefreshAttemptAt = new Map();
    /** @type {Map<string, number>} */
    const historyRefreshAttemptAt = new Map();
    /** @type {Map<string, string>} */
    const historyRefreshErrors = new Map();
    let persistedCachesHydrated = false;

    function hydratePersistedCaches(tNow) {
        if (persistedCachesHydrated) return;
        persistedCachesHydrated = true;
        const storage = localPriceStorage();
        if (!storage) return;
        try {
            const parsed = JSON.parse(storage.getItem(PERSISTED_SPOT_KEY) || 'null');
            if (parsed?.version === 1 && Array.isArray(parsed.entries)) {
                let dropped = false;
                for (const value of parsed.entries) {
                    const entry = persistedSpotEntry(value, tNow);
                    if (!entry) { dropped = true; continue; }
                    cache.set(entry.key, entry.value);
                }
                trimCache(cache, tNow);
                if (dropped || cache.size !== parsed.entries.length) persistSpotCache(cache, tNow);
            }
        } catch {
            // A corrupt or unavailable convenience cache never blocks pricing.
        }
        try {
            const parsed = JSON.parse(storage.getItem(PERSISTED_SPARKLINE_KEY) || 'null');
            if (parsed?.version === 1 && Array.isArray(parsed.entries)) {
                let dropped = false;
                for (const value of parsed.entries) {
                    const entry = persistedSparklineEntry(value, tNow);
                    if (!entry) { dropped = true; continue; }
                    sparklineCache.set(entry.key, entry.value);
                }
                trimCache(sparklineCache, tNow);
                if (dropped || sparklineCache.size !== parsed.entries.length) persistSparklineCache(sparklineCache, tNow);
            }
        } catch {
            // A corrupt or unavailable convenience cache never blocks pricing.
        }
        try {
            const parsed = JSON.parse(storage.getItem(PERSISTED_HISTORY_KEY) || 'null');
            if (parsed?.version === 1 && Array.isArray(parsed.entries)) {
                let dropped = false;
                for (const value of parsed.entries) {
                    const entry = persistedHistoryEntry(value, tNow);
                    if (!entry) { dropped = true; continue; }
                    historyCache.set(entry.key, entry.value);
                }
                trimCache(historyCache, tNow);
                if (dropped || historyCache.size !== parsed.entries.length) persistHistoryCache(historyCache, tNow);
            }
        } catch {
            // A corrupt or unavailable convenience cache never blocks pricing.
        }
    }

    function entryFor(key, tNow, includeSparkline = false, includeHistory = false) {
        const spot = cache.get(key);
        const chart = sparklineCache.get(key);
        const history = historyCache.get(key);
        if (!spot && !chart && !history) return undefined;
        const entry = /** @type {NativePriceEntry} */ ({
            ...(spot ?? {
                priceFiat: null,
                marketCapFiat: null,
                change24hPct: null,
                fetchedAt: tNow - SPOT_TTL_MS - 1,
            }),
            sparkline: chart?.sparkline ?? null,
        });
        if (includeHistory) entry.historyDaily = history?.historyDaily ?? null;
        const spotFresh = spot && isFreshAge(tNow - spot.fetchedAt, SPOT_TTL_MS);
        const chartFresh = !includeSparkline || (chart && isFreshAge(tNow - chart.fetchedAt, SPARKLINE_TTL_MS));
        const historyFresh = !includeHistory || (history && isFreshAge(tNow - history.fetchedAt, HISTORY_TTL_MS));
        if (!spotFresh || !chartFresh || !historyFresh) entry.stale = true;
        return entry;
    }

    async function refreshSpot(lookups, vsCurrency, tNow, signal) {
        try {
            const idsParam = lookups.map((s) => s.coingeckoId).join(',');
            const url = `${COINGECKO_API_BASE}/simple/price?ids=${encodeURIComponent(idsParam)}&vs_currencies=${encodeURIComponent(vsCurrency)}&include_market_cap=true&include_24hr_change=true`;
            const resp = await fetchWithRetry(fetch, url, { signal });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            let lowPriceError = null;
            const entries = lookups.flatMap((lk) => {
                const key = cacheKey(lk.chainId, vsCurrency);
                const row = data?.[lk.coingeckoId];
                const priceFiat = numOrNull(row?.[vsCurrency]);
                if (priceFiat === null || priceFiat <= 0) {
                    throw new Error(noPriceMessage(lk.coingeckoId, vsCurrency));
                }
                if (!allowLowPrices && !isPlausibleNativeRate(lk.coingeckoId, vsCurrency, priceFiat)) {
                    lowPriceError ||= noPriceMessage(lk.coingeckoId, vsCurrency);
                    return [];
                }
                return [{
                    key,
                    entry: {
                        priceFiat,
                        marketCapFiat: numOrNull(row?.[`${vsCurrency}_market_cap`]),
                        change24hPct: numOrNull(row?.[`${vsCurrency}_24h_change`]),
                        sparkline: null,
                        fetchedAt: tNow,
                    },
                }];
            });
            for (const { key, entry } of entries) cache.set(key, entry);
            if (entries.length > 0) persistSpotCache(cache, tNow);
            return { error: lowPriceError };
        } catch (err) {
            if (signal?.aborted) return { error: null, aborted: err };
            return { error: err && err.message ? String(err.message) : String(err) };
        }
    }

    function startSpotRefresh(lookups, vsCurrency, tNow, signal) {
        const pending = new Set();
        const start = [];
        for (const lk of lookups) {
            const key = cacheKey(lk.chainId, vsCurrency);
            const active = spotRefreshes.get(key);
            if (active) { pending.add(active); continue; }
            start.push(lk);
        }
        if (start.length > 0) {
            let promise;
            promise = refreshSpot(start, vsCurrency, tNow, signal).finally(() => {
                for (const lk of start) {
                    const key = cacheKey(lk.chainId, vsCurrency);
                    if (spotRefreshes.get(key) === promise) spotRefreshes.delete(key);
                }
            });
            for (const lk of start) {
                const key = cacheKey(lk.chainId, vsCurrency);
                spotRefreshAttemptAt.set(key, tNow);
                spotRefreshes.set(key, promise);
            }
            pending.add(promise);
        }
        return [...pending];
    }

    async function refreshSparkline(lk, vsCurrency, tNow, signal) {
        try {
            const url = `${COINGECKO_API_BASE}/coins/${encodeURIComponent(lk.coingeckoId)}/market_chart?vs_currency=${encodeURIComponent(vsCurrency)}&days=7`;
            const resp = await fetchWithRetry(fetch, url, { signal });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            const series = Array.isArray(data?.prices)
                ? data.prices.map((pt) => Number(pt?.[1])).filter((price) => Number.isFinite(price) && price > 0)
                : null;
            if (!series || series.length === 0) {
                throw new Error(`CoinGecko returned no valid price history for ${lk.coingeckoId}`);
            }
            sparklineCache.set(cacheKey(lk.chainId, vsCurrency), { sparkline: series, fetchedAt: tNow });
            persistSparklineCache(sparklineCache, tNow);
            return { error: null };
        } catch (err) {
            if (signal?.aborted) return { error: null, aborted: err };
            return { error: err && err.message ? String(err.message) : String(err) };
        }
    }

    function startSparklineRefresh(lookups, vsCurrency, tNow, signal) {
        const pending = new Set();
        for (const lk of lookups) {
            const key = cacheKey(lk.chainId, vsCurrency);
            const active = sparklineRefreshes.get(key);
            if (active) { pending.add(active); continue; }
            let promise;
            promise = refreshSparkline(lk, vsCurrency, tNow, signal).finally(() => {
                if (sparklineRefreshes.get(key) === promise) sparklineRefreshes.delete(key);
            });
            sparklineRefreshAttemptAt.set(key, tNow);
            sparklineRefreshes.set(key, promise);
            pending.add(promise);
        }
        return [...pending];
    }

    async function refreshHistory(lk, vsCurrency, tNow, signal, delayMs = 0) {
        const key = cacheKey(lk.chainId, vsCurrency);
        try {
            if (delayMs > 0) await waitForHistoryStagger(delayMs, signal, sleep);
            if (signal?.aborted) throw abortError(signal);
            // CoinGecko's public API refuses days=max, so All uses the longest
            // window it serves: the complete 365-day daily series.
            const url = `${COINGECKO_API_BASE}/coins/${encodeURIComponent(lk.coingeckoId)}/market_chart?vs_currency=${encodeURIComponent(vsCurrency)}&days=365`;
            const resp = await fetchWithRetry(fetch, url, { signal });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            const points = normalizeHistoryPoints(data?.prices);
            if (points.length < 2) {
                throw new Error(`CoinGecko returned no valid daily price history for ${lk.coingeckoId}`);
            }
            historyCache.set(key, { historyDaily: points, fetchedAt: tNow });
            historyRefreshErrors.delete(key);
            persistHistoryCache(historyCache, tNow);
            return { error: null };
        } catch (err) {
            if (signal?.aborted) return { error: null, aborted: err };
            const error = err && err.message ? String(err.message) : String(err);
            historyRefreshErrors.set(key, error);
            return { error };
        }
    }

    function startHistoryRefresh(lookups, vsCurrency, tNow, signal) {
        const pending = new Set();
        let startIndex = 0;
        for (const lk of lookups) {
            const key = cacheKey(lk.chainId, vsCurrency);
            const active = historyRefreshes.get(key);
            if (active) { pending.add(active); continue; }
            const delayMs = startIndex * HISTORY_STAGGER_MS;
            startIndex += 1;
            let promise;
            promise = refreshHistory(lk, vsCurrency, tNow, signal, delayMs).finally(() => {
                if (historyRefreshes.get(key) === promise) historyRefreshes.delete(key);
            });
            historyRefreshAttemptAt.set(key, tNow);
            historyRefreshes.set(key, promise);
            pending.add(promise);
        }
        return [...pending];
    }

    /**
     * Fetch (or return cached) prices for the supplied chainIds in the
     * given fiat currency. Returns `null` entries for chains we can't
     * map to a CoinGecko id (anything not on mainnet). `includeSparkline`
     * triggers an additional per-coin chart fetch. `includeHistory` triggers
     * one additional 365-day daily-history fetch per coin.
     *
     * @param {{ chainIds: string[], fiatCurrency?: string, includeSparkline?: boolean, includeHistory?: boolean, signal?: AbortSignal }} opts
     * @returns {Promise<PriceOracleResult>}
     */
    async function getNativePrices({ chainIds, fiatCurrency = 'usd', includeSparkline = false, includeHistory = false, signal }) {
        if (!Array.isArray(chainIds)) {
            throw new Error('getNativePrices: chainIds must be an array');
        }
        if (chainIds.some((id) => typeof id !== 'string' || id.length === 0)) {
            throw new Error('getNativePrices: chainIds must contain non-empty strings');
        }
        const vsCurrency = String(fiatCurrency).trim().toLowerCase();
        if (!/^[a-z]{3}$/.test(vsCurrency)) {
            throw new Error('getNativePrices: fiatCurrency must be a three-letter currency code');
        }
        /** @type {Record<string, NativePriceEntry | null>} */
        const out = {};
        const tNow = now();
        hydratePersistedCaches(tNow);
        if (trimCache(cache, tNow)) persistSpotCache(cache, tNow);
        if (trimCache(sparklineCache, tNow)) persistSparklineCache(sparklineCache, tNow);
        if (trimCache(historyCache, tNow)) persistHistoryCache(historyCache, tNow);

        // Partition: chains we know how to look up vs. chains we don't.
        // Unknown chains get a null entry; UI shows "no price data".
        const lookups = [];
        for (const id of chainIds) {
            const cgId = COINGECKO_ID_BY_CHAIN[id];
            if (!cgId) {
                out[id] = null;
                continue;
            }
            lookups.push({ chainId: id, coingeckoId: cgId });
        }
        if (lookups.length === 0) return { prices: out };

        // Spot and sparkline data use separate freshness windows so a chart
        // request does not refetch fresh spot data.
        const spotCandidates = [];
        let missingSpot = false;
        for (const lk of lookups) {
            const key = cacheKey(lk.chainId, vsCurrency);
            const cached = cache.get(key);
            if (!cached) {
                missingSpot = true;
                spotCandidates.push(lk);
                continue;
            }
            out[lk.chainId] = entryFor(key, tNow, includeSparkline, includeHistory);
            if (!isFreshAge(tNow - cached.fetchedAt, SPOT_TTL_MS)
                && refreshAllowed(spotRefreshAttemptAt.get(key), tNow, SPOT_TTL_MS)) {
                spotCandidates.push(lk);
            }
        }

        // One batched spot call covers every missing or stale chain. Cached
        // stale observations are returned now while this refresh continues.
        let spotErr = null;
        if (spotCandidates.length > 0) {
            const refreshes = startSpotRefresh(spotCandidates, vsCurrency, tNow, signal);
            if (missingSpot) {
                const settled = await Promise.all(refreshes);
                const aborted = settled.find((result) => result.aborted)?.aborted;
                if (aborted) throw aborted;
                spotErr = settled.find((result) => result.error)?.error ?? null;
            }
        }
        for (const lk of lookups) {
            const entry = entryFor(cacheKey(lk.chainId, vsCurrency), tNow, includeSparkline, includeHistory);
            if (entry) out[lk.chainId] = entry;
        }

        // Sparkline pass: only when requested, and only for chains whose
        // cached chart is missing or stale. Each chain costs one request.
        // Stale charts return immediately while a single refresh continues.
        let sparklineErr = null;
        if (includeSparkline) {
            const sparklineCandidates = [];
            let missingSparkline = false;
            for (const lk of lookups) {
                const key = cacheKey(lk.chainId, vsCurrency);
                const chart = sparklineCache.get(key);
                if (!chart) {
                    missingSparkline = true;
                    sparklineCandidates.push(lk);
                } else if (!isFreshAge(tNow - chart.fetchedAt, SPARKLINE_TTL_MS)
                    && refreshAllowed(sparklineRefreshAttemptAt.get(key), tNow, SPARKLINE_TTL_MS)) {
                    sparklineCandidates.push(lk);
                }
            }
            if (sparklineCandidates.length > 0) {
                const refreshes = startSparklineRefresh(sparklineCandidates, vsCurrency, tNow, signal);
                if (missingSparkline) {
                    const settled = await Promise.all(refreshes);
                    const aborted = settled.find((result) => result.aborted)?.aborted;
                    if (aborted) throw aborted;
                    sparklineErr = settled.find((result) => result.error)?.error ?? null;
                }
            }
            for (const lk of lookups) {
                const entry = entryFor(cacheKey(lk.chainId, vsCurrency), tNow, true, includeHistory);
                if (entry) out[lk.chainId] = entry;
            }
        }

        // Daily-history pass: independently cached and requested only by
        // callers that need a range longer than the seven-day sparkline.
        // Stale history returns immediately while one refresh continues.
        let historyErr = null;
        if (includeHistory) {
            const historyCandidates = [];
            let missingHistory = false;
            for (const lk of lookups) {
                const key = cacheKey(lk.chainId, vsCurrency);
                const history = historyCache.get(key);
                if (!history) {
                    missingHistory = true;
                    historyCandidates.push(lk);
                } else if (!isFreshAge(tNow - history.fetchedAt, HISTORY_TTL_MS)
                    && refreshAllowed(historyRefreshAttemptAt.get(key), tNow, HISTORY_TTL_MS)) {
                    historyCandidates.push(lk);
                }
            }
            if (historyCandidates.length > 0) {
                const refreshes = startHistoryRefresh(historyCandidates, vsCurrency, tNow, signal);
                if (missingHistory) {
                    const settled = await Promise.all(refreshes);
                    const aborted = settled.find((result) => result.aborted)?.aborted;
                    if (aborted) throw aborted;
                    historyErr = settled.find((result) => result.error)?.error ?? null;
                }
            }
            for (const lk of lookups) {
                const key = cacheKey(lk.chainId, vsCurrency);
                const entry = entryFor(key, tNow, includeSparkline, true);
                if (entry) out[lk.chainId] = entry;
                historyErr ||= historyRefreshErrors.get(key) ?? null;
            }
        }

        const result = /** @type {PriceOracleResult} */ ({ prices: out });
        if (spotErr || sparklineErr || historyErr) result.error = spotErr || sparklineErr || historyErr;
        return result;
    }

    function clearCache() {
        cache.clear();
        sparklineCache.clear();
        historyCache.clear();
        spotRefreshAttemptAt.clear();
        sparklineRefreshAttemptAt.clear();
        historyRefreshAttemptAt.clear();
        historyRefreshErrors.clear();
        const storage = localPriceStorage();
        if (!storage) return;
        try {
            if (typeof storage.removeItem === 'function') storage.removeItem(PERSISTED_SPOT_KEY);
        } catch { /* tolerate unavailable storage */ }
        try {
            if (typeof storage.removeItem === 'function') storage.removeItem(PERSISTED_SPARKLINE_KEY);
        } catch { /* tolerate unavailable storage */ }
        try {
            if (typeof storage.removeItem === 'function') storage.removeItem(PERSISTED_HISTORY_KEY);
        } catch { /* tolerate unavailable storage */ }
    }

    return { getNativePrices, clearCache };
}

function localPriceStorage() {
    try {
        const storage = globalThis.localStorage;
        return storage
            && typeof storage.getItem === 'function'
            && typeof storage.setItem === 'function'
            ? storage
            : null;
    } catch {
        return null;
    }
}

function validPersistedKey(key) {
    if (typeof key !== 'string') return false;
    const split = key.lastIndexOf('|');
    if (split <= 0) return false;
    const chainId = key.slice(0, split);
    const currency = key.slice(split + 1);
    return Boolean(COINGECKO_ID_BY_CHAIN[chainId]) && /^[a-z]{3}$/.test(currency);
}

function isPlausibleSpot(key, priceFiat) {
    const split = key.lastIndexOf('|');
    return isPlausibleNativeRate(COINGECKO_ID_BY_CHAIN[key.slice(0, split)], key.slice(split + 1), priceFiat);
}

function noPriceMessage(coingeckoId, vsCurrency) {
    return `CoinGecko returned no valid ${vsCurrency.toUpperCase()} price for ${coingeckoId}`;
}

function validFetchedAt(value, tNow) {
    return Number.isFinite(value) && value >= 0 && tNow - value <= PERSISTED_MAX_AGE_MS;
}

function persistedSpotEntry(value, tNow) {
    if (!value || typeof value !== 'object' || !validPersistedKey(value.key)) return null;
    const priceFiat = numOrNull(value.priceFiat);
    const marketCapFiat = numOrNull(value.marketCapFiat);
    const change24hPct = numOrNull(value.change24hPct);
    if (priceFiat === null || priceFiat <= 0 || !validFetchedAt(value.fetchedAt, tNow)) return null;
    if (!isPlausibleSpot(value.key, priceFiat)) return null;
    if (value.marketCapFiat != null && marketCapFiat === null) return null;
    if (value.change24hPct != null && change24hPct === null) return null;
    return {
        key: value.key,
        value: { priceFiat, marketCapFiat, change24hPct, sparkline: null, fetchedAt: value.fetchedAt },
    };
}

function persistedSparklineEntry(value, tNow) {
    if (!value || typeof value !== 'object' || !validPersistedKey(value.key)) return null;
    if (!validFetchedAt(value.fetchedAt, tNow) || !Array.isArray(value.sparkline)) return null;
    const sparkline = value.sparkline.map(Number).filter((price) => Number.isFinite(price) && price > 0);
    if (sparkline.length === 0 || sparkline.length !== value.sparkline.length) return null;
    return { key: value.key, value: { sparkline, fetchedAt: value.fetchedAt } };
}

function persistedHistoryEntry(value, tNow) {
    if (!value || typeof value !== 'object' || !validPersistedKey(value.key)) return null;
    if (!validFetchedAt(value.fetchedAt, tNow) || !Array.isArray(value.points) || value.points.length < 2) return null;
    let previousTimestamp = -Infinity;
    /** @type {Array<[number, number]>} */
    const points = [];
    for (const point of value.points) {
        if (!Array.isArray(point) || point.length < 2) return null;
        const timestamp = point[0];
        const price = point[1];
        if (!Number.isFinite(timestamp) || timestamp <= previousTimestamp
            || !Number.isFinite(price) || price <= 0) return null;
        points.push([timestamp, price]);
        previousTimestamp = timestamp;
    }
    return { key: value.key, value: { historyDaily: points, fetchedAt: value.fetchedAt } };
}

function trimCache(cache, tNow) {
    let changed = false;
    for (const [key, entry] of cache) {
        if (!Number.isFinite(entry?.fetchedAt) || tNow - entry.fetchedAt > PERSISTED_MAX_AGE_MS) {
            cache.delete(key);
            changed = true;
        }
    }
    if (cache.size <= PERSISTED_CACHE_MAX) return changed;
    const keep = [...cache.entries()]
        .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        .slice(0, PERSISTED_CACHE_MAX);
    cache.clear();
    for (const [key, entry] of keep) cache.set(key, entry);
    return true;
}

function persistSpotCache(cache, tNow) {
    trimCache(cache, tNow);
    const storage = localPriceStorage();
    if (!storage) return;
    // Every instance on the page shares this store, so one without the floor
    // must not leave a low price in it.
    const entries = [...cache.entries()]
        .filter(([key, entry]) => entry.fetchedAt >= 0 && isPlausibleSpot(key, entry.priceFiat))
        .map(([key, entry]) => ({
            key,
            priceFiat: entry.priceFiat,
            marketCapFiat: entry.marketCapFiat,
            change24hPct: entry.change24hPct,
            fetchedAt: entry.fetchedAt,
        }));
    try {
        storage.setItem(PERSISTED_SPOT_KEY, JSON.stringify({ version: 1, entries }));
    } catch {
        // Storage quota and private-mode failures do not affect the live cache.
    }
}

function persistSparklineCache(cache, tNow) {
    trimCache(cache, tNow);
    const storage = localPriceStorage();
    if (!storage) return;
    const entries = [...cache.entries()]
        .filter(([, entry]) => entry.fetchedAt >= 0)
        .map(([key, entry]) => ({ key, ...entry }));
    try {
        storage.setItem(PERSISTED_SPARKLINE_KEY, JSON.stringify({ version: 1, entries }));
    } catch {
        // Storage quota and private-mode failures do not affect the live cache.
    }
}

function persistHistoryCache(cache, tNow) {
    trimCache(cache, tNow);
    const storage = localPriceStorage();
    if (!storage) return;
    const entries = [...cache.entries()]
        .filter(([, entry]) => entry.fetchedAt >= 0)
        .map(([key, entry]) => ({
            key,
            points: entry.historyDaily,
            fetchedAt: entry.fetchedAt,
        }));
    try {
        storage.setItem(PERSISTED_HISTORY_KEY, JSON.stringify({ version: 1, entries }));
    } catch {
        // Storage quota and private-mode failures do not affect the live cache.
    }
}

function refreshAllowed(lastAttemptAt, tNow, ttlMs) {
    if (lastAttemptAt === undefined) return true;
    const ageMs = tNow - lastAttemptAt;
    return ageMs < 0 || ageMs >= ttlMs;
}

function cacheKey(chainId, vsCurrency) {
    return `${chainId}|${vsCurrency}`;
}

function numOrNull(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * @param {unknown} value
 * @returns {Array<[number, number]>}
 */
function normalizeHistoryPoints(value) {
    if (!Array.isArray(value)) return [];
    /** @type {Array<[number, number]>} */
    const points = [];
    for (const point of value) {
        if (!Array.isArray(point)) continue;
        const timestamp = point[0];
        const price = point[1];
        if (!Number.isFinite(timestamp) || !Number.isFinite(price) || price <= 0) continue;
        points.push([timestamp, price]);
    }
    points.sort((a, b) => a[0] - b[0]);
    return points.filter(([timestamp], index) => index === 0 || timestamp > points[index - 1][0]);
}

export const COINGECKO_SUPPORTED_CHAINS = Object.keys(COINGECKO_ID_BY_CHAIN);
