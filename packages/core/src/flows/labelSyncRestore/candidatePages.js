// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Read the same-name FILE rows a label-sync restore walks.
//
// The explorer answers a name query with its newest 100 rows. A flood of 100
// or more newer rows from other sources would otherwise push the wallet's own
// publish off the only page read, so while each page comes back full, older
// pages are read through the explorer's `before` cursor, up to a page cap.
// Paging does not stop at a row that claims a wallet source: that field can
// be forged, and one forged row must not switch paging off.
//
// Metadata pages carry no file bytes; the fetch-and-decrypt attempt budget in
// candidateWalk.js is unchanged. Older pages get a share of the walk's time,
// and a page that does not answer in it is dropped, so the rows already
// listed are still walked. With no wallet addresses to look for, paging could
// not reorder anything, so only the first page is read.

/** Rows the explorer returns on one name-query page; its list maximum. */
export const LABEL_SYNC_LIST_PAGE_ROWS = 100;

/** Most name-query pages one restore reads on one chain. */
export const LABEL_SYNC_MAX_LIST_PAGES = 5;

/** Share of the time left before the walk deadline that older pages may use. */
const LABEL_SYNC_PAGE_SHARE = 0.25;

const EXPIRED = Symbol('expired');

/** Resolve to the page, or EXPIRED once `cutoff` passes first. */
async function pageBefore(promise, cutoff) {
    if (!Number.isFinite(cutoff)) return promise;
    const left = cutoff - Date.now();
    promise.catch(() => {});
    if (left <= 0) return EXPIRED;
    let timer;
    const clock = new Promise((resolve) => {
        timer = setTimeout(() => resolve(EXPIRED), left);
    });
    return Promise.race([promise, clock]).finally(() => clearTimeout(timer));
}

function pageRows(response) {
    if (Array.isArray(response)) return response;
    return response && Array.isArray(response.data) ? response.data : [];
}

/** The cursor for the next-older page: the explorer's own, else the oldest index seen. */
function olderCursor(response, rows) {
    const given = response && !Array.isArray(response) ? response.next_before : undefined;
    if (given !== undefined && given !== null && /^\d+$/.test(String(given))) return String(given);
    const indexes = rows.map((row) => Number(row?.action_index)).filter(Number.isSafeInteger);
    return indexes.length ? String(Math.min(...indexes)) : null;
}

/**
 * List the same-name rows to walk, newest page first.
 *
 * @param {Object} opts
 * @param {{ getFiles: Function }} opts.sdk
 * @param {string} opts.discoveryName
 * @param {Set<string>} [opts.preferredSources]  this wallet's address strings
 * @param {number} [opts.maxPages]
 * @param {number} [opts.deadlineAt]  the walk deadline; older pages use a share of the time before it
 * @returns {Promise<object[]>} raw explorer rows; an error on the first page throws
 */
export async function listLabelSyncRows({
    sdk,
    discoveryName,
    preferredSources,
    maxPages = LABEL_SYNC_MAX_LIST_PAGES,
    deadlineAt = Infinity,
}) {
    let response = await sdk.getFiles(discoveryName, 'name');
    let page = pageRows(response);
    const rows = [...page];
    const preferred = preferredSources instanceof Set ? preferredSources : new Set();
    if (preferred.size === 0) return rows;
    const cutoff = Number.isFinite(deadlineAt)
        ? Date.now() + Math.max(0, deadlineAt - Date.now()) * LABEL_SYNC_PAGE_SHARE
        : Infinity;
    for (let read = 1; read < maxPages; read += 1) {
        if (page.length < LABEL_SYNC_LIST_PAGE_ROWS) break;
        const cursor = olderCursor(response, page);
        if (cursor === null) break;
        try {
            const next = await pageBefore(sdk.getFiles(discoveryName, 'name', { before: cursor }), cutoff);
            if (next === EXPIRED) break;
            response = next;
        } catch {
            break;
        }
        // An explorer that ignores the cursor repeats a page; keep only older rows.
        page = pageRows(response);
        const older = page.filter((row) => Number(row?.action_index) < Number(cursor));
        if (older.length === 0) break;
        rows.push(...older);
    }
    return rows;
}
