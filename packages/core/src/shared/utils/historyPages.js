// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The explorer answers an address list with one page of at most 100 rows plus
// the `total` it holds. History lists every row of the wallet, so it follows
// the pages until `total` is covered. A page-1 read alone shows the newest 100
// actions of an address and hides the rest with nothing to say so.
//
// The 20 second refresh beat re-reads page 1 only. While `total` and the head
// of the list are unchanged the older pages cannot have changed either, so the
// rows read earlier are reused; a new, dropped or reordered row changes one of
// the two and sends the read back through every page.

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g16.js';

/** Pages followed per address and chain: 10,000 rows at 100 a page. */
export const HISTORY_MAX_PAGES = 100;
const PAGE_CONCURRENCY = 4;

/** Addresses accepted by one POST /history request. */
export const HISTORY_BATCH_ADDRESS_LIMIT = 20;
/** Rows accepted by one POST /history page. */
export const HISTORY_BATCH_PAGE_SIZE = 100;

// Include support belongs to the explorer deployment, not to a wallet or a
// chain. A custom endpoint can move a chain between old and new explorers in
// one session, so callers key this cache by the configured explorer host.
const batchIncludeCapabilities = new Map();

function errorCode(error) {
    return error?.code
        || error?.data?.code
        || error?.response?.data?.code
        || error?.cause?.code
        || null;
}

function hasIncludedSummaries(answer) {
    if (!answer || !Array.isArray(answer.actions)) return false;
    if (answer.actions.length === 0) return null;
    return answer.actions.every((action) => action
        && typeof action === 'object'
        && Object.prototype.hasOwnProperty.call(action, 'details')
        && Object.prototype.hasOwnProperty.call(action, 'status'));
}

function pageSignature(answer) {
    return (answer?.actions || [])
        .map((action) => String(action?.action_index ?? action?.actionIndex ?? ''))
        .join('|');
}

function nextCursor(answer) {
    const cursor = answer?.next_cursor;
    return cursor === undefined || cursor === null || cursor === '' ? null : String(cursor);
}

function sameAddresses(left, right) {
    return Array.isArray(left)
        && Array.isArray(right)
        && left.length === right.length
        && left.every((address, index) => address === right[index]);
}

function compareActionIndexes(left, right) {
    const leftText = String(left ?? '');
    const rightText = String(right ?? '');
    if (leftText.length !== rightText.length) return leftText.length - rightText.length;
    return leftText < rightText ? -1 : leftText > rightText ? 1 : 0;
}

export function compareHistoryPosition(left, right) {
    const leftTime = Number(left?.timestamp ?? left?.block_time ?? 0);
    const rightTime = Number(right?.timestamp ?? right?.block_time ?? 0);
    if (leftTime !== rightTime) return leftTime - rightTime;
    return compareActionIndexes(
        left?.action_index ?? left?.actionIndex,
        right?.action_index ?? right?.actionIndex,
    );
}

function answerTotal(answer) {
    const total = Number(answer?.total);
    return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function oldestLoadedAction(batch) {
    let oldest = null;
    for (const page of batch.pages) {
        for (const action of page.actions) {
            if (oldest === null || compareHistoryPosition(action, oldest) < 0) oldest = action;
        }
    }
    return oldest;
}

function mergeWatermark(batches) {
    let watermark = null;
    for (const batch of batches) {
        if (batch.nextCursor === null) continue;
        const oldest = oldestLoadedAction(batch);
        if (oldest && (watermark === null || compareHistoryPosition(oldest, watermark) > 0)) {
            watermark = oldest;
        }
    }
    return watermark;
}

function visibleActions(batches) {
    const watermark = mergeWatermark(batches);
    const actions = batches.flatMap((batch) => batch.pages.flatMap((page) => page.actions));
    if (watermark === null) return { actions, watermark: null };
    return {
        actions: actions.filter((action) => compareHistoryPosition(action, watermark) >= 0),
        watermark,
    };
}

function laggingBatchIndexes(batches) {
    const watermark = mergeWatermark(batches);
    if (watermark === null) return [];
    const indexes = [];
    batches.forEach((batch, index) => {
        if (batch.nextCursor === null) return;
        const oldest = oldestLoadedAction(batch);
        if (oldest && compareHistoryPosition(oldest, watermark) === 0) indexes.push(index);
    });
    return indexes;
}

function rowsByAddress(actions, addresses) {
    const requested = new Map(addresses.map((address) => [String(address).toLowerCase(), address]));
    const out = new Map(addresses.map((address) => [address, []]));
    for (const action of actions) {
        const touched = Array.isArray(action?.addresses)
            ? action.addresses
            : Array.isArray(action?.effects)
                ? action.effects.map((effect) => effect?.address)
                : [];
        const seen = new Set();
        for (const value of touched) {
            const address = requested.get(String(value || '').toLowerCase());
            if (!address || seen.has(address)) continue;
            seen.add(address);
            out.get(address).push(action);
        }
    }
    return out;
}

/** Clear only the process-local capability memo. Intended for isolated tests. */
export function resetHistoryBatchCapabilitiesForTests() {
    batchIncludeCapabilities.clear();
}

/**
 * Read the requested number of merged POST /history pages for one chain.
 *
 * The first request probes include support. An old explorer either rejects
 * include with INVALID_INCLUDE or silently omits the two requested fields; in
 * both cases the host is memoized as legacy and the caller can use its existing
 * per-address path. Once supported, each additional page is fetched only when
 * pageCount grows.
 *
 * @param {object} args
 * @param {(request: object) => Promise<any>} args.readBatch
 * @param {string[]} args.addresses
 * @param {string} args.capabilityKey configured explorer host
 * @param {number} [args.pageCount]
 * @param {any} [args.previous]
 * @param {boolean} [args.refresh]
 */
export async function readBatchedHistoryPages({
    readBatch,
    addresses,
    capabilityKey,
    pageCount = 1,
    previous = null,
    refresh = false,
}) {
    const wanted = Array.isArray(addresses)
        ? addresses.map((address) => String(address)).filter(Boolean)
        : [];
    const targetPages = Math.max(1, Math.min(HISTORY_MAX_PAGES, Number(pageCount) || 1));
    if (wanted.length === 0) {
        return { supported: true, rowsByAddress: new Map(), hasMore: false, state: null };
    }
    if (batchIncludeCapabilities.get(capabilityKey) === false) {
        return { supported: false, rowsByAddress: null, hasMore: false, state: null };
    }

    const chunks = [];
    for (let index = 0; index < wanted.length; index += HISTORY_BATCH_ADDRESS_LIMIT) {
        chunks.push(wanted.slice(index, index + HISTORY_BATCH_ADDRESS_LIMIT));
    }
    const reusable = previous
        && previous.capabilityKey === capabilityKey
        && previous.batches?.length === chunks.length
        && previous.batches.every((batch, index) => sameAddresses(batch.addresses, chunks[index]));
    let batches = reusable ? previous.batches.map((batch) => ({
        addresses: [...batch.addresses],
        pages: [...batch.pages],
        firstCursor: batch.firstCursor,
        nextCursor: batch.nextCursor,
        total: batch.total ?? null,
    })) : [];
    let expansionDepth = reusable
        ? (previous.expansionDepth || Math.max(1, ...batches.map((batch) => batch.pages.length)))
        : 1;

    const requestPage = async (chunk, before = null) => {
        const answer = await readBatch({
            addresses: chunk,
            before: before || undefined,
            limit: HISTORY_BATCH_PAGE_SIZE,
            include: ['details', 'status'],
        });
        const support = hasIncludedSummaries(answer);
        if (support === false) return { unsupported: true };
        if (support === true) batchIncludeCapabilities.set(capabilityKey, true);
        return {
            answer,
            page: {
                actions: answer.actions,
                signature: pageSignature(answer),
            },
            cursor: nextCursor(answer),
            total: answerTotal(answer),
        };
    };

    try {
        if (!reusable || refresh) {
            // Probe one chunk first. If the host is old, no other batch request
            // is spent before the per-address fallback begins.
            const first = await requestPage(chunks[0]);
            if (first.unsupported) {
                batchIncludeCapabilities.set(capabilityKey, false);
                return { supported: false, rowsByAddress: null, hasMore: false, state: null };
            }
            const rest = await Promise.all(chunks.slice(1).map((chunk) => requestPage(chunk)));
            if (rest.some((result) => result.unsupported)) {
                batchIncludeCapabilities.set(capabilityKey, false);
                return { supported: false, rowsByAddress: null, hasMore: false, state: null };
            }
            const firstPages = [first, ...rest];
            let everyHeadUnchanged = reusable;
            batches = firstPages.map((result, index) => {
                const old = reusable ? previous.batches[index] : null;
                const unchanged = old
                    && old.pages[0]?.signature === result.page.signature
                    && old.pages[0]?.actions?.length === result.page.actions.length
                    && old.firstCursor === result.cursor;
                everyHeadUnchanged = everyHeadUnchanged && unchanged;
                return {
                    addresses: chunks[index],
                    pages: unchanged ? [result.page, ...old.pages.slice(1)] : [result.page],
                    firstCursor: result.cursor,
                    nextCursor: unchanged ? old.nextCursor : result.cursor,
                    total: result.total ?? (result.cursor === null ? result.page.actions.length : null),
                };
            });
            if (!everyHeadUnchanged) expansionDepth = 1;
        }

        while (expansionDepth < targetPages) {
            const lagging = laggingBatchIndexes(batches);
            if (lagging.length === 0) break;
            const results = await Promise.all(lagging.map((index) => {
                const batch = batches[index];
                return requestPage(batch.addresses, batch.nextCursor);
            }));
            if (results.some((result) => result.unsupported)) {
                batchIncludeCapabilities.set(capabilityKey, false);
                return { supported: false, rowsByAddress: null, hasMore: false, state: null };
            }
            results.forEach((result, resultIndex) => {
                const index = lagging[resultIndex];
                const batch = batches[index];
                batches[index] = {
                    ...batch,
                    pages: [...batch.pages, result.page],
                    nextCursor: result.cursor,
                    total: result.total ?? (result.cursor === null
                        ? [...batch.pages, result.page].reduce((sum, page) => sum + page.actions.length, 0)
                        : batch.total),
                };
            });
            expansionDepth += 1;
        }
    } catch (error) {
        if (['INVALID_INCLUDE', 'EXPLORER_BATCH_UNSUPPORTED'].includes(errorCode(error))) {
            batchIncludeCapabilities.set(capabilityKey, false);
            return { supported: false, rowsByAddress: null, hasMore: false, state: null };
        }
        throw error;
    }

    const visible = visibleActions(batches);
    const state = { capabilityKey, batches, expansionDepth };
    const totals = batches.map((batch) => batch.total);
    return {
        supported: true,
        rowsByAddress: rowsByAddress(visible.actions, wanted),
        hasMore: batches.some((batch) => batch.nextCursor !== null),
        watermark: visible.watermark,
        total: totals.every((total) => total !== null)
            ? totals.reduce((sum, total) => sum + total, 0)
            : null,
        state,
    };
}

function rowsOf(response) {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    if (Array.isArray(response.data)) return response.data;
    if (Array.isArray(response.rows)) return response.rows;
    return [];
}

function rowIdentity(row) {
    if (!row || typeof row !== 'object') return null;
    const index = row.action_index ?? row.actionIndex;
    return index == null || index === '' ? null : String(index);
}

function headSignature(rows) {
    return rows.map((row) => `${rowIdentity(row)}:${row?.block_index ?? row?.blockIndex ?? ''}`).join('|');
}

/**
 * Read every page of one address list.
 *
 * @param {(page: number | null) => Promise<any>} read  one explorer read; `null` is the first page
 * @param {{ total: number, head: string, rows: any[] } | null} [previous]
 *        the snapshot a completed earlier read of the same list returned
 * @returns {Promise<{ rows: any[], snapshot: { total: number, head: string, rows: any[] } | null }>}
 *          `snapshot` is null when the list was not paged (no usable total)
 */
export async function readAllListPages(read, previous = null) {
    try {
        return await readListOnce(read, previous);
    } catch (err) {
        // A row that lands mid-read moves the list under the pages already
        // read; one fresh read from page 1 sees the list after the move.
        if (!(err instanceof ListMovedError)) throw err;
        return readListOnce(read, null);
    }
}

class ListMovedError extends Error {}

async function readListOnce(read, previous) {
    const first = await read(null);
    const firstRows = rowsOf(first);
    const total = Number(first?.total);
    if (Array.isArray(first) || !Number.isFinite(total) || firstRows.length === 0 || firstRows.length >= total) {
        return { rows: firstRows, snapshot: null };
    }
    const head = headSignature(firstRows);
    if (previous && previous.total === total && previous.head === head) {
        const rows = [...firstRows, ...previous.rows.slice(firstRows.length)];
        return { rows, snapshot: { total, head, rows } };
    }
    const pageSize = firstRows.length;
    const pages = Math.min(Math.ceil(total / pageSize), HISTORY_MAX_PAGES);
    // The rows the followed pages must cover: the stated total, or the page cap.
    const expected = Math.min(total, pages * pageSize);
    const shortPage = () => new Error(t('screen.historyPages.shortPage', { total }, 'The explorer sent a short page of {total} rows.'));
    // A row that lands while the pages are read shifts the later pages by one,
    // so the same action can arrive on two pages; it is kept once.
    const seen = new Set();
    const unique = [];
    let duplicates = 0;
    const keep = (row) => {
        const id = rowIdentity(row);
        if (id !== null) {
            if (seen.has(id)) {
                duplicates += 1;
                return false;
            }
            seen.add(id);
        }
        unique.push(row);
        return true;
    };
    firstRows.forEach(keep);
    let rowsRead = firstRows.length;
    for (let start = 2; start <= pages; start += PAGE_CONCURRENCY) {
        const batch = [];
        for (let page = start; page < start + PAGE_CONCURRENCY && page <= pages; page += 1) {
            batch.push(read(page));
        }
        for (const response of await Promise.all(batch)) {
            if (!response || (!Array.isArray(response) && !Array.isArray(response.data))) {
                throw new Error(t('screen.historyPages.unreadablePage', { total }, 'The explorer sent an unreadable page of {total} rows.'));
            }
            const pageRows = rowsOf(response);
            // An empty page below the stated total ends the list early.
            if (pageRows.length === 0 && rowsRead < expected) throw shortPage();
            rowsRead += pageRows.length;
            // An insert shifts a page by the rows it adds, so a page that adds
            // no new row at all repeats an earlier page: the explorer is stale.
            let added = 0;
            for (const row of pageRows) if (keep(row)) added += 1;
            if (added === 0 && pageRows.length > 0) throw shortPage();
        }
    }
    // Each duplicate a shift explains pushes one older row past the last
    // page, so the read holds fewer unique rows than the stated total. That
    // list is missing rows and never passes as complete.
    if (unique.length < expected - duplicates) throw shortPage();
    if (unique.length < expected) {
        throw new ListMovedError(t('screen.historyPages.listMoved', {
            total, count: unique.length,
        }, 'The explorer list of {total} rows moved while it was read; {count} rows arrived.'));
    }
    return { rows: unique, snapshot: { total, head, rows: unique } };
}
