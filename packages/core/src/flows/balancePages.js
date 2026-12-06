// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/**
 * The explorer serves `/balances/` in pages and its `total` counts every row.
 * One request therefore reads a prefix of an address that holds more token rows
 * than the page cap. This reader takes the first page the caller already has and
 * fetches the rest, so the token list is whole before it is shaped.
 *
 * It never invents completeness: a later page that fails, names another scope,
 * comes back short or malformed, or a ledger past the page ceiling returns the
 * first page untouched, and the caller marks the token half unavailable.
 */

import { EXPLORER_RATE_LIMIT_DEFAULTS } from '../sdk/explorerRateLimit.js';

// Most later pages one address may cost, so a huge ledger is not a request storm.
export const BALANCES_MAX_PAGES = 10;

function pageRows(page) {
    return page && typeof page === 'object' && Array.isArray(page.data) ? page.data : null;
}

/**
 * @param {{ sdk: { getBalances: Function }, address: string, first: unknown,
 *   opts?: object, acceptsPage?: (page: unknown) => boolean }} args
 * @returns {Promise<unknown>} `first`, or a copy of it whose `data` holds every row
 */
export async function completeBalancePages({ sdk, address, first, opts, acceptsPage }) {
    const rows = pageRows(first);
    if (!rows || rows.length === 0) return first;
    const total = Number(/** @type {any} */ (first).total);
    if (!Number.isSafeInteger(total) || total <= rows.length) return first;
    const limit = rows.length;
    const pages = Math.ceil(total / limit);
    if (pages > BALANCES_MAX_PAGES) return first;

    // Keyed by tick so a row that shifted onto the next page while the walk ran
    // is not counted twice; a row that shifted away leaves the list short, and a
    // short list is reported as partial by the caller.
    const byTick = new Map();
    const take = (list) => list.forEach((row, index) => byTick.set(row?.tick ?? `row-${byTick.size}-${index}`, row));
    take(rows);
    try {
        const pendingPages = Array.from({ length: pages - 1 }, (_unused, index) => index + 2);
        for (let offset = 0; offset < pendingPages.length; offset += EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency) {
            const batch = pendingPages.slice(offset, offset + EXPLORER_RATE_LIMIT_DEFAULTS.maxConcurrency);
            const bodies = await Promise.all(batch.map((page) => (
                sdk.getBalances(address, { ...(opts || {}), page, limit })
            )));
            for (const body of bodies) {
                const more = pageRows(body);
                if (!more || more.length === 0 || (acceptsPage && !acceptsPage(body))) return first;
                take(more);
            }
        }
    } catch {
        return first;
    }
    return { ...(/** @type {any} */ (first)), data: Array.from(byTick.values()) };
}
