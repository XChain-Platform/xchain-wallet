// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The wallet's only CoinGecko caller. Readers that pass the same fetch share
// one spot request for every coin, its recent answer, and one retry pause.

import { COINGECKO_API_BASE } from '../../branding/branding.js';
import { fetchWithRetry } from '../../shared/utils/fetchWithRetry.js';

const SPOT_IDS = ['bitcoin', 'litecoin', 'dogecoin'];

// Match CoinGecko's own public cache time: asking sooner repeats the answer.
const SPOT_SHARE_MS = 60 * 1000;
const RETRY_BASE_MS = 10 * 1000;
const RETRY_MAX_MS = 5 * 60 * 1000;

/**
 * @typedef {{ failures: number, retryAt: number, error: unknown, round: number,
 *             spot: Map<string, { data: any, fetchedAt: number }> }} ClientState
 */

/** @type {WeakMap<Function, ClientState>} */
const states = new WeakMap();

function stateFor(fetchImpl) {
    let state = states.get(fetchImpl);
    if (!state) {
        state = { failures: 0, retryAt: 0, error: null, round: 0, spot: new Map() };
        states.set(fetchImpl, state);
    }
    return state;
}

async function requestJson(fetchImpl, url, { signal, now, force = false }) {
    const state = stateFor(fetchImpl);
    const waitMs = state.retryAt - now();
    // Ignore a pause longer than the cap: the device clock moved back.
    if (!force && waitMs > 0 && waitMs <= RETRY_MAX_MS) throw state.error;
    const round = state.round;
    try {
        const resp = await fetchWithRetry(fetchImpl, url, { signal });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        state.failures = 0;
        state.retryAt = 0;
        return data;
    } catch (err) {
        // Count requests refused together as one refusal.
        if (!signal?.aborted && state.round === round) {
            state.round += 1;
            state.failures += 1;
            state.retryAt = now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * (2 ** (state.failures - 1)));
            state.error = err;
        }
        throw err;
    }
}

/**
 * Spot price, market cap and 24h change of every supported coin, in one
 * request whichever coins the caller wants. `fetchedAt` is when the shared
 * answer was asked for. Throws without a request while the retry pause lasts.
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} currency
 * @param {{ now: () => number, signal?: AbortSignal, force?: boolean }} opts
 * @returns {Promise<{ data: any, fetchedAt: number }>}
 */
export async function fetchCoingeckoSpot(fetchImpl, currency, { now, signal, force = false }) {
    const vs = String(currency).toLowerCase();
    const { spot } = stateFor(fetchImpl);
    const fetchedAt = now();
    const held = spot.get(vs);
    if (!force && held && fetchedAt >= held.fetchedAt && fetchedAt - held.fetchedAt < SPOT_SHARE_MS) return held;
    const url = `${COINGECKO_API_BASE}/simple/price?ids=${encodeURIComponent(SPOT_IDS.join(','))}&vs_currencies=${encodeURIComponent(vs)}&include_market_cap=true&include_24hr_change=true`;
    const entry = { data: await requestJson(fetchImpl, url, { signal, now, force }), fetchedAt };
    spot.set(vs, entry);
    return entry;
}

/**
 * One coin's price series over `days`. Shares the spot request's retry pause.
 *
 * @param {typeof fetch} fetchImpl
 * @param {{ coinId: string, currency: string, days: number }} chart
 * @param {{ now: () => number, signal?: AbortSignal }} opts
 */
export function fetchCoingeckoChart(fetchImpl, { coinId, currency, days }, { now, signal }) {
    const url = `${COINGECKO_API_BASE}/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=${encodeURIComponent(currency)}&days=${days}`;
    return requestJson(fetchImpl, url, { signal, now });
}

/** Forget the shared answers and retry pause held for this fetch. */
export function resetCoingecko(fetchImpl) {
    states.delete(fetchImpl);
}
