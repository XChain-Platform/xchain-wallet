// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Advanced history filtering for the History route (§28.6).
//
// The chain / cross-chain / multisig chips and the Grouped / Flat
// toggle live in History.jsx state (those are bookkeeping for the
// upstream data fetch and the post-filter render. This util handles
// the four §28.6 filters that operate on the already-fetched entry
// list:
//
//   - Action-type checkboxes (Send, Receive, Issue, Mint, ...).
//   - Status chips (Pending, Confirmed, Failed).
//   - Date range (from / to, inclusive on both ends).
//   - Free-text search over ACTION code, addresses, txHash, and a
//     curated set of payload fields (tick, memo, destination, ...).
//
// All inputs are passed in explicitly so the function stays pure and
// testable without mocking React state.

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/walletMenu.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/verifySignature.js';
import '../../i18n/locales/en/screens/g05.js';
import { entryTimeMs, pendingDisplayState } from './pendingHistory.js';

/**
 * @typedef {{
 *   key: string, chainId: string, address: string, actionIndex: string,
 *   action: string, blockIndex: number, timestamp: number,
 *   txHash: string, source: string, raw: any, link: any | null,
 * }} HistoryEntry
 */

/**
 * Spec-canonical action-type buckets. Send vs Receive split by checking
 * whether the entry's source is one of the wallet's own addresses.
 */
export const ACTION_TYPE_OPTIONS = [
    { id: 'send', get label() { return t('walletMenu.row.send', undefined, 'Send'); } },
    { id: 'receive', get label() { return t('walletMenu.row.receive', undefined, 'Receive'); } },
    { id: 'issue', get label() { return t('components.confirmSummary.verbIssue', undefined, 'Issue'); } },
    { id: 'mint', get label() { return t('routes.manageToken.mint', undefined, 'Mint'); } },
    { id: 'destroy', get label() { return t('routes.manageToken.destroy', undefined, 'Destroy'); } },
    { id: 'sweep', get label() { return t('components.confirmSummary.verbSweep', undefined, 'Sweep'); } },
    { id: 'dispenser', get label() { return t('routes.manageToken.dispenser', undefined, 'Dispenser'); } },
    { id: 'dispense', get label() { return t('history.filters.typeDispense', undefined, 'Dispense'); } },
    { id: 'order', get label() { return t('screen.CreateOrderForm.order', undefined, 'Order'); } },
    { id: 'swap', get label() { return t('components.placeOrderPanel.swap', undefined, 'Swap'); } },
    { id: 'dividend', get label() { return t('routes.manageToken.dividend', undefined, 'Dividend'); } },
    { id: 'broadcast', get label() { return t('history.filters.typeAnnouncement', undefined, 'Announcement'); } },
    { id: 'message', get label() { return t('verifySignature.message', undefined, 'Message'); } },
    { id: 'link', get label() { return t('components.confirmSummary.verbLink', undefined, 'Link'); } },
    { id: 'crosschain', get label() { return t('history.filters.typeCrossChainLink', undefined, 'Cross-chain link'); } },
];

/**
 * Tell whether a LINK row, or a row a LINK names, spans two chains (Attach Content links on one chain).
 * Row tickers decide first, then the peer chain (a null peer is an unknown coin); neither claims nothing.
 *
 * @param {HistoryEntry} entry
 * @returns {boolean}
 */
export function isCrossChainLink(entry) {
    const raw = entry?.raw || {};
    const coin1 = String(raw.coin1 ?? raw.COIN1 ?? '').trim().toUpperCase();
    const coin2 = String(raw.coin2 ?? raw.COIN2 ?? '').trim().toUpperCase();
    if (coin1 && coin2) return coin1 !== coin2;
    const link = entry?.link;
    if (!link) return false;
    return link.peerChainId !== entry.chainId;
}

// The `id` values are `confirmed` / `failed` because `classifyEntryStatus`
// emits those bucket names from the raw row payload; the labels below are
// the plain-language copy shown to the user.
export const STATUS_OPTIONS = [
    { id: 'pending', get label() { return t('history.status.pending', undefined, 'Pending'); } },
    { id: 'confirmed', get label() { return t('history.status.confirmed', undefined, 'Confirmed'); } },
    { id: 'failed', get label() { return t('history.status.failed', undefined, 'Failed'); } },
];

/**
 * Map an entry's raw ACTION string into one of the spec-canonical
 * buckets. Unknown actions fall through to `'other'` and are filtered
 * out only when the user has explicitly checked some boxes (i.e., an
 * empty action-type filter still matches everything).
 *
 * @param {HistoryEntry} entry
 * @param {Set<string>} walletAddresses lowercase wallet addresses
 */
export function classifyEntryAction(entry, walletAddresses) {
    const a = String(entry?.action || '').toUpperCase();
    if (a === 'SEND') {
        const src = entrySource(entry).toLowerCase();
        if (src) return walletAddresses && walletAddresses.has(src) ? 'send' : 'receive';
        // An explorer SEND row can carry no source, only the destination. The
        // row was fetched for one of this wallet's addresses, so a destination
        // that is not the wallet's own means the value left it.
        const dest = entryDestination(entry).toLowerCase();
        const own = String(entry?.address || '').toLowerCase();
        if (dest && dest !== own && !(walletAddresses && walletAddresses.has(dest))) return 'send';
        return 'receive';
    }
    if (a === 'ISSUE' || a === 'ISSUANCE') return 'issue';
    if (a === 'MINT') return 'mint';
    if (a === 'DESTROY' || a === 'BURN') return 'destroy';
    if (a === 'SWEEP') return 'sweep';
    if (a === 'DISPENSER') return 'dispenser';
    if (a === 'DISPENSE') return 'dispense';
    if (['ORDER', 'ORDER_MATCH', 'ORDERFILL', 'ORDER_FILL', 'ORDER_CANCEL', 'ORDER_EDIT', 'ORDER_EXPIRE']
        .includes(a)) return 'order';
    if (['SWAP', 'SWAP_MATCH', 'SWAP_CANCEL', 'SWAP_EDIT', 'SWAP_EXPIRE'].includes(a)) return 'swap';
    if (a === 'DIVIDEND') return 'dividend';
    if (a === 'BROADCAST') return 'broadcast';
    if (a === 'MESSAGE') return 'message';
    if (a === 'LINK') return isCrossChainLink(entry) ? 'crosschain' : 'link';
    return 'other';
}

/**
 * Pending / confirmed / failed classification.
 * - Failed wins when the row carries an explicit invalid / failed flag
 *   from the explorer.
 * - blockIndex > 0 → confirmed.
 * - A blockless entry whose own record proves a block (`pending.chainConfirmed`)
 *   → confirmed: the wallet retired it itself, and no explorer row will
 *   ever arrive to say so in the usual way.
 * - A transaction absent after a successful mempool sighting and its grace
 *   period → failed. The row retains its dropped explanation, while the
 *   status badge and filter stop calling it pending forever.
 * - Anything else → pending.
 *
 * @param {HistoryEntry} entry
 * @param {number} [nowMs]
 */
export function classifyEntryStatus(entry, nowMs = Date.now()) {
    if (!entry) return 'pending';
    const raw = entry.raw || {};
    const statusField = String(raw.status || raw.STATUS || '').trim().toLowerCase();
    if (statusField === 'invalid' || statusField.startsWith('invalid:')
        || ['failed', 'out_of_resource', 'reverted'].includes(statusField)) return 'failed';
    if (raw.valid === 0 || raw.valid === false) return 'failed';
    if (Number(entry.blockIndex) > 0) return 'confirmed';
    if (entry.pending?.chainConfirmed === true) return 'confirmed';
    if (entry.pending) {
        const state = pendingDisplayState(entry, nowMs);
        // Another transaction spent this one's coins, so it can never
        // confirm: like a dropped send, it is over, not waiting.
        if (state === 'dropped' || state === 'replaced-elsewhere') return 'failed';
    }
    return 'pending';
}

/**
 * `classifyEntryStatus` for a screen that holds no mempool read of its own,
 * such as the Send done card. "Dropped" means a mempool listed the transaction
 * and no longer does; with no current read that claim has nothing behind it,
 * and a send still waiting for its block would read as failed 90 seconds after
 * its first sighting. Such an entry stays pending. A failed local record and an
 * explorer row marked invalid still read as failed.
 *
 * @param {HistoryEntry} entry
 * @param {number} [nowMs]
 */
export function classifyEntryStatusWithoutMempool(entry, nowMs = Date.now()) {
    const status = classifyEntryStatus(entry, nowMs);
    if (status !== 'failed' || !entry?.pending) return status;
    return pendingDisplayState(entry, nowMs) === 'dropped' ? 'pending' : status;
}

/**
 * Apply all four §28.6 filters in one pass. Each parameter is optional;
 * an empty / null value disables that filter so callers can supply only
 * the dimensions the user has actually touched.
 *
 * @param {HistoryEntry[]} entries
 * @param {{
 *   searchQuery?: string,
 *   actionTypes?: Set<string> | null,
 *   statusSet?: Set<string> | null,
 *   dateFromMs?: number | null,
 *   dateToMs?: number | null,
 *   walletAddresses?: Set<string>,
 *   contactNamesByAddress?: Map<string, string>,
 * }} opts
 */
export function applyHistoryFilters(entries, opts) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const {
        searchQuery = '',
        actionTypes = null,
        statusSet = null,
        dateFromMs = null,
        dateToMs = null,
        walletAddresses = new Set(),
        contactNamesByAddress = new Map(),
    } = opts || {};

    const q = String(searchQuery || '').trim().toLowerCase();
    const hasActionFilter = actionTypes && actionTypes.size > 0;
    const hasStatusFilter = statusSet && statusSet.size > 0;
    const hasDateFilter = dateFromMs != null || dateToMs != null;
    if (!q && !hasActionFilter && !hasStatusFilter && !hasDateFilter) {
        return entries;
    }

    return entries.filter((e) => {
        if (hasActionFilter) {
            if (!actionTypes.has(classifyEntryAction(e, walletAddresses))) return false;
        }
        if (hasStatusFilter) {
            if (!statusSet.has(classifyEntryStatus(e))) return false;
        }
        if (hasDateFilter) {
            const ts = entryTimestampMs(e);
            // Pending entries lack a timestamp. The spec lets users
            // filter by status (Pending) or by date. We don't try to
            // satisfy both. If the user constrained the date range, we
            // exclude unconfirmed rows from that window.
            if (ts == null) return false;
            if (dateFromMs != null && ts < dateFromMs) return false;
            if (dateToMs != null && ts > dateToMs) return false;
        }
        if (q && !entryMatchesSearch(e, q, contactNamesByAddress)) return false;
        return true;
    });
}

function entrySource(entry) {
    if (!entry) return '';
    const raw = entry.raw || {};
    return String(entry.source || raw.source || raw.SOURCE || '');
}

function entryDestination(entry) {
    if (!entry) return '';
    const raw = entry.raw || {};
    return String(raw.destination || raw.DESTINATION || '');
}

// The seconds-or-milliseconds reading lives with the merge that creates the
// two scales, so the date filter and the sort order can never drift into
// disagreeing about when an entry happened.
const entryTimestampMs = entryTimeMs;

const SEARCH_RAW_KEYS = [
    'memo', 'MEMO',
    'tick', 'TICK', 'asset', 'ASSET',
    'amount', 'AMOUNT', 'quantity', 'QUANTITY',
    'give_amount', 'GIVE_AMOUNT', 'get_amount', 'GET_AMOUNT',
    'give_quantity', 'GIVE_QUANTITY', 'get_quantity', 'GET_QUANTITY',
    'destination', 'DESTINATION', 'recipient', 'RECIPIENT',
    'source', 'SOURCE',
    'tx0_address', 'TX0_ADDRESS', 'tx1_address', 'TX1_ADDRESS',
    'give_address', 'GIVE_ADDRESS', 'get_address', 'GET_ADDRESS',
    'token', 'TOKEN',
    'description', 'DESCRIPTION',
    'text', 'TEXT',
];

const SEARCH_ADDRESS_KEYS = [
    'destination', 'DESTINATION', 'recipient', 'RECIPIENT',
    'source', 'SOURCE',
    'tx0_address', 'TX0_ADDRESS', 'tx1_address', 'TX1_ADDRESS',
    'give_address', 'GIVE_ADDRESS', 'get_address', 'GET_ADDRESS',
];

function entryMatchesSearch(entry, q, contactNamesByAddress) {
    if (!entry) return false;
    if (containsCi(entry.action, q)) return true;
    if (containsCi(entry.address, q)) return true;
    if (containsCi(entry.source, q)) return true;
    if (containsCi(entry.txHash, q)) return true;
    const raw = entry.raw || {};
    for (const k of SEARCH_RAW_KEYS) {
        if (raw[k] != null && containsCi(String(raw[k]), q)) return true;
    }
    for (const k of SEARCH_ADDRESS_KEYS) {
        const address = raw[k];
        if (address == null) continue;
        const contactName = contactNamesByAddress.get(String(address).toLowerCase());
        if (containsCi(contactName, q)) return true;
    }
    return false;
}

function containsCi(haystack, needleLower) {
    if (haystack == null) return false;
    return String(haystack).toLowerCase().includes(needleLower);
}
