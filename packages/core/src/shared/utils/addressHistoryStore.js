// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { subscribeWalletDataStale } from './walletDataFreshness.js';

/** A route transition may reuse a recent explorer answer for this long. */
export const ADDRESS_HISTORY_TTL_MS = 30_000;
export const ADDRESS_HISTORY_MAX_ENTRIES = 200;

/** @type {Map<string, { walletId: string, chainId: string, addresses: Set<string>, settledAt: number | null, ttlMs: number, promise: Promise<any> }>} */
const pages = new Map();
const clientIds = new WeakMap();
let nextClientId = 1;
let stopStaleWatch = null;
let activeWalletId = null;

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const key of Object.keys(value).sort()) {
        if (value[key] !== undefined) out[key] = canonical(value[key]);
    }
    return out;
}

function clientId(messaging) {
    if (!messaging || (typeof messaging !== 'object' && typeof messaging !== 'function')) return 'none';
    let id = clientIds.get(messaging);
    if (!id) {
        id = nextClientId;
        nextClientId += 1;
        clientIds.set(messaging, id);
    }
    return id;
}

function requestKey(walletId, chainId, kind, request, messaging) {
    return JSON.stringify([walletId, chainId, kind, clientId(messaging), canonical(request)]);
}

function addressSet(addresses) {
    return new Set((addresses || []).map((address) => String(address).toLowerCase()));
}

function ensureStaleWatch() {
    if (stopStaleWatch) return;
    stopStaleWatch = subscribeWalletDataStale(() => invalidateAddressHistory());
}

function pruneExpiredPages(readAt) {
    for (const [key, entry] of pages) {
        if (entry.settledAt === null) continue;
        const age = readAt - entry.settledAt;
        if (age < 0 || age >= entry.ttlMs) pages.delete(key);
    }
}

function insertPage(key, entry) {
    pages.set(key, entry);
    while (pages.size > ADDRESS_HISTORY_MAX_ENTRIES) {
        const oldestKey = pages.keys().next().value;
        pages.delete(oldestKey);
    }
}

function readPage({ walletId, messaging, chainId, addresses, kind, request, read, now, ttlMs }) {
    if (!walletId || !chainId || typeof read !== 'function') return Promise.resolve().then(read);
    ensureStaleWatch();
    const nextWalletId = String(walletId);
    if (activeWalletId !== null && activeWalletId !== nextWalletId) pages.clear();
    activeWalletId = nextWalletId;
    const key = requestKey(nextWalletId, String(chainId), kind, request, messaging);
    const readAt = now();
    pruneExpiredPages(readAt);
    const held = pages.get(key);
    const age = held?.settledAt == null ? null : readAt - held.settledAt;
    if (held && (held.settledAt === null || (age >= 0 && age < ttlMs))) return held.promise;

    const entry = {
        walletId: nextWalletId,
        chainId: String(chainId),
        addresses: addressSet(addresses),
        settledAt: null,
        ttlMs,
        promise: null,
    };
    let answer;
    try {
        answer = read();
    } catch (error) {
        answer = Promise.reject(error);
    }
    entry.promise = Promise.resolve(answer).then(
        (answer) => {
            if (pages.get(key) === entry) entry.settledAt = now();
            return answer;
        },
        (error) => {
            if (pages.get(key) === entry) pages.delete(key);
            throw error;
        },
    );
    insertPage(key, entry);
    return entry.promise;
}

/**
 * Read one address's existing GET history request through the shared store.
 * The request shape is kept intact so page and cursor variants remain distinct.
 */
export function readAddressHistory({
    walletId,
    messaging,
    chainId,
    address,
    opts,
    now = Date.now,
    ttlMs = ADDRESS_HISTORY_TTL_MS,
}) {
    const request = opts === undefined ? { chainId, address } : { chainId, address, opts };
    return readPage({
        walletId,
        messaging,
        chainId,
        addresses: [address],
        kind: 'address',
        request,
        read: () => messaging.getAddressHistory(request),
        now,
        ttlMs,
    });
}

/** Read one existing POST /history request through the shared store. */
export function readWalletHistoryBatch({
    walletId,
    messaging,
    chainId,
    request,
    now = Date.now,
    ttlMs = ADDRESS_HISTORY_TTL_MS,
}) {
    const payload = { chainId, ...(request || {}) };
    return readPage({
        walletId,
        messaging,
        chainId,
        addresses: payload.addresses,
        kind: 'wallet',
        request: payload,
        read: () => messaging.getWalletHistoryBatch(payload),
        now,
        ttlMs,
    });
}

/**
 * Drop matching history pages after a block, transaction or address-set change.
 * With no selectors this clears the whole process-local store.
 */
export function invalidateAddressHistory({ walletId, chainId, address } = {}) {
    const wantedAddress = address == null ? null : String(address).toLowerCase();
    for (const [key, entry] of pages) {
        if (walletId != null && entry.walletId !== String(walletId)) continue;
        if (chainId != null && entry.chainId !== String(chainId)) continue;
        if (wantedAddress !== null && !entry.addresses.has(wantedAddress)) continue;
        pages.delete(key);
    }
}

export function clearAddressHistoryStore() {
    pages.clear();
    activeWalletId = null;
}

/** Test hook: clear entries and detach the process-wide stale listener. */
export function resetAddressHistoryStoreForTests() {
    pages.clear();
    activeWalletId = null;
    stopStaleWatch?.();
    stopStaleWatch = null;
}

export function addressHistoryStoreSizeForTests() {
    return pages.size;
}
