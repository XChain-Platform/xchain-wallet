// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// broadcastQueueStore: the live state of the queued-broadcast surface.
//
// A lock tears the host down and the next unlock builds a new one, but a
// broadcast already waiting on the network keeps running on the old host.
// Each host holding its own copy of the queue let that late broadcast write a
// stale queue over the one the new host had just saved, so a shell holds ONE
// store for its whole process and hands it to every host it builds.

import { BROADCAST_QUEUE_PRUNED_PREFIX } from '@xchain-wallet/core/shared/utils/wipeWalletStorage.js';
import {
    adoptStoredQueueEntries,
    toStoredQueueSnapshot,
} from './broadcast_queue_snapshot.js';

/**
 * @typedef {import('./broadcastQueueStorage.js').BroadcastQueueStorage} BroadcastQueueStorage
 */

/**
 * The queue map, settlement journal, load and seal latches, and in-flight
 * broadcast claims every host of one process shares. The host's queue helpers
 * read and write these fields directly; nothing else should.
 *
 * @typedef {Object} BroadcastQueueStore
 * @property {BroadcastQueueStorage | null} storage  the one writer of the stored key
 * @property {Map<string, import('./broadcastQueueStorage.js').QueueEntry[]>} queues  walletId to its live entry array
 * @property {Array<{ id: string, walletId?: string, pendingTxId: string, op: 'patch' | 'discard' | 'reveal', patch?: object, reveal?: object, discard?: true, recordedAt: number }>} owed
 *   PendingTx writes a closed or refusing vault could not take yet
 * @property {boolean} loaded  the stored blob has been read into `queues`
 * @property {boolean} sealed  a wallet wipe ended this store; nothing writes again
 * @property {boolean} dormant  the shell gave up its writer lease; nothing loads
 *   or writes until `refreshBroadcastQueueStore` runs under the next lease
 * @property {PersistedRecord} persisted  what the stored key is known to hold
 * @property {Promise<boolean> | null} loadPromise  the single-flight rehydrate
 * @property {Set<string>} inFlight  `walletId:entryId` claims of broadcasts on the network,
 *   plus the web shell's claims for routes that can queue signed bytes
 * @property {Set<string>} prunedWallets  walletIds removed before `loaded` latched,
 *   or after it while their save has not landed,
 *   which the rehydrate merge skips and its write-back drops from the blob;
 *   each add is also written to a durable ledger so a worker evicted before
 *   the read recovers still drops the wallet on the next boot. The default
 *   uses chrome.storage or localStorage; shells without either pass a ledger
 * @property {Set<string>} removedWallets  walletIds removed while this store is live, in memory only;
 *   every host built over the store reads it, so a torn-down host's late
 *   failure hook cannot queue a wallet a later host removed. Cleared by a seal
 * @property {number} bootedAt  wall-clock ms this store was built or last took a writer lease; the
 *   vault restore reads a 'broadcasting' PendingTx created after it as this process's own live call.
 *   A lease handoff restamps it, because a record another page wrote under an earlier lease
 *   predates the new one and belongs to a call that page can no longer finish
 */

/**
 * The entry ids per wallet and the journal record keys the last load or save
 * that resolved found in, or wrote to, the stored key. Each update replaces
 * both fields with new objects, so a reader that captures them before a read
 * still holds what was known before it.
 *
 * @typedef {Object} PersistedRecord
 * @property {Map<string, Set<string>>} queues
 * @property {Set<string>} owed
 */

// Core owns the prefix so both wipe paths sweep exactly the keys written here.
const PRUNED_PREFIX = BROADCAST_QUEUE_PRUNED_PREFIX;

/** Journal length cap, shared by the engine and the lease reload. */
export const OWED_SETTLEMENT_LIMIT = 50;

const SIGNED_BYTE_FIELD = /^(?:signed|reveal)?txhex$/i;

/** Whether an owed payload contains signed transaction bytes that never belong in the journal. */
export function hasSignedByteField(value) {
    if (!value || typeof value !== 'object') return false;
    if (Array.isArray(value)) return value.some(hasSignedByteField);
    return Object.entries(value).some(([key, nested]) => (
        SIGNED_BYTE_FIELD.test(key) || hasSignedByteField(nested)
    ));
}

/** Copy a payload without its signed transaction bytes, at any depth. */
export function withoutSignedByteFields(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(withoutSignedByteFields);
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !SIGNED_BYTE_FIELD.test(key))
        .map(([key, nested]) => [key, withoutSignedByteFields(nested)]));
}

/**
 * The same owed write without signed bytes. A patch that moved a record from
 * its landed commit to its reveal becomes a reveal record, whose replay takes
 * the bytes from the PendingTx; any other patch keeps every remaining field,
 * so the write still applies and the record still retires.
 *
 * @param {any} record
 * @returns {any}       `record` itself when it carries no signed bytes
 */
export function byteFreeSettlement(record) {
    if (!hasSignedByteField(record?.patch)) return record;
    const patch = withoutSignedByteFields(record.patch);
    if (record.op === 'reveal' || patch.commitLanded !== true) return { ...record, patch };
    return {
        ...record,
        op: 'reveal',
        reveal: {
            txid: typeof patch.txid === 'string' ? patch.txid : null,
            commitTxid: typeof patch.commitTxid === 'string' ? patch.commitTxid : null,
        },
        patch,
        ...(record.op === 'discard' ? { discard: true } : {}),
    };
}

/** Keep the newest ordinary records without ever trimming a reveal repair. */
export function capOwedSettlementRecords(records) {
    const kept = Array.isArray(records) ? records.slice() : [];
    const revealCount = kept.filter((entry) => entry?.op === 'reveal').length;
    let remove = kept.length - Math.max(OWED_SETTLEMENT_LIMIT, revealCount);
    if (remove <= 0) return kept;
    return kept.filter((entry) => {
        if (remove > 0 && entry?.op !== 'reveal') {
            remove -= 1;
            return false;
        }
        return true;
    });
}

/**
 * The key a journal record is known by in a `PersistedRecord`.
 *
 * @param {{ id?: unknown, pendingTxId?: unknown }} record
 * @returns {string}
 */
export function owedRecordKey(record) {
    return typeof record?.id === 'string' && record.id ? record.id : `pending:${String(record?.pendingTxId)}`;
}

/** PendingTx statuses an owed patch can still write over; any other is terminal. */
const WRITABLE_OWED_STATUSES = new Set(['queued', 'broadcasting']);

/** Whether an owed patch moves its PendingTx to a final status. */
export function isFinalOwedPatch(patch) {
    return typeof patch?.status === 'string' && !WRITABLE_OWED_STATUSES.has(patch.status);
}

/**
 * Fold a later owed write for one PendingTx into the earlier one, giving the
 * record whose replay equals replaying both in order. Patches stack, and a
 * discard carries earlier work so the flush applies it first. Reveal promotion
 * stays byte-free while later patches and discards remain attached to it, and
 * a later reveal record is dropped only when it carries neither. An
 * earlier discard or terminal patch closes the record, so it is returned
 * unchanged and the later write is dropped, as its replay would be.
 * Always builds a new record (the flush retires records by identity).
 *
 * @param {any} prior   the earlier record for this PendingTx, if any
 * @param {any} next    the later record
 * @returns {any}       `prior` itself when it closes the record, else a record to keep
 */
export function foldOwedSettlement(prior, next) {
    if (!prior || typeof prior !== 'object' || prior.pendingTxId !== next?.pendingTxId) return next;
    if (prior.op === 'discard' || prior.discard === true) return prior;
    if (isFinalOwedPatch(prior.patch)) return prior;
    if (prior.op === 'reveal') {
        // A later reveal is the same promotion, dropped unless it already
        // carries the patch or discard folded onto it in memory.
        if (next.op === 'reveal' && !next.patch && next.discard !== true) return prior;
        return {
            ...next,
            op: 'reveal',
            reveal: prior.reveal,
            patch: { ...(prior.patch ?? {}), ...(next.patch ?? {}) },
            ...(next.op === 'discard' || next.discard === true ? { discard: true } : {}),
        };
    }
    if (prior.op !== 'patch' || !prior.patch || typeof prior.patch !== 'object') return next;
    return { ...next, patch: { ...prior.patch, ...(next.patch ?? {}) } };
}

/**
 * Whether a live entry never reached the stored key, judged against what was
 * known before the read now being folded in. Only such an entry may survive a
 * snapshot that lacks it; an entry the key held was removed by its other writer.
 *
 * @param {Map<string, Set<string>> | undefined} known
 * @param {string} walletId
 * @param {any} entry
 */
export function isMemoryOnlyEntry(known, walletId, entry) {
    if (typeof entry?.id !== 'string' || !entry.id) return false;
    return !known?.get(walletId)?.has(entry.id);
}

function queueKeysOf(snapshot) {
    /** @type {Map<string, Set<string>>} */
    const keys = new Map();
    for (const [walletId, entries] of Object.entries(snapshot)) {
        if (!Array.isArray(entries)) continue;
        const ids = new Set(entries.map((e) => e?.id).filter((id) => typeof id === 'string' && id));
        if (ids.size > 0) keys.set(walletId, ids);
    }
    return keys;
}

function owedKeysOf(owed) {
    return new Set((Array.isArray(owed) ? owed : []).filter(Boolean).map(owedRecordKey));
}

// Track what the key holds from saves that resolved and reads adopted into live
// state. Either save writes the pair (the half it was given plus the adapter's
// cached other half), so `pair` follows the halves the next write would carry.
// A refused save or abandoned read leaves the record alone, and an older call
// cannot overwrite a newer record.
function withPersistedRecord(storage, persisted) {
    const wrapped = Object.create(storage);
    const pair = { queues: persisted.queues, owed: persisted.owed };
    let stagedRead = null;
    let issued = 0;
    let applied = 0;
    const commit = (ticket, queues, owed) => {
        if (ticket <= applied) return;
        applied = ticket;
        persisted.queues = queues;
        persisted.owed = owed;
    };
    wrapped.load = async () => {
        const ticket = ++issued;
        stagedRead = null;
        const snapshot = await storage.load();
        if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
            pair.queues = queueKeysOf(snapshot);
            stagedRead = { ticket, queues: pair.queues };
        }
        return snapshot;
    };
    wrapped.save = async (snapshot) => {
        const ticket = ++issued;
        const queues = queueKeysOf(snapshot);
        const owed = pair.owed;
        pair.queues = queues;
        await storage.save(snapshot);
        commit(ticket, queues, owed);
    };
    if (typeof storage.loadSettlements === 'function') {
        wrapped.loadSettlements = async () => {
            const ticket = ++issued;
            const owed = await storage.loadSettlements();
            if (Array.isArray(owed)) {
                pair.owed = owedKeysOf(owed);
                stagedRead = { ...(stagedRead ?? {}), ticket, owed: pair.owed };
            }
            return owed;
        };
    }
    wrapped.adoptRead = () => {
        if (!stagedRead) return;
        commit(stagedRead.ticket, stagedRead.queues ?? persisted.queues, stagedRead.owed ?? persisted.owed);
        stagedRead = null;
    };
    if (typeof storage.saveSettlements === 'function') {
        wrapped.saveSettlements = async (records) => {
            const ticket = ++issued;
            const owed = owedKeysOf(records);
            const queues = pair.queues;
            pair.owed = owed;
            await storage.saveSettlements(records);
            commit(ticket, queues, owed);
        };
    }
    if (typeof storage.savePair === 'function') {
        wrapped.savePair = async (snapshot, records) => {
            const ticket = ++issued;
            const queues = queueKeysOf(snapshot);
            const owed = owedKeysOf(records);
            pair.queues = queues;
            pair.owed = owed;
            await storage.savePair(snapshot, records);
            commit(ticket, queues, owed);
        };
    }
    if (typeof storage.clear === 'function') {
        wrapped.clear = async () => {
            stagedRead = null;
            return storage.clear();
        };
    }
    return wrapped;
}

function chromeLedger() {
    const settle = (resolve, reject) => () => (chrome.runtime?.lastError ? reject(new Error('pruned ledger write refused')) : resolve());
    const ledgerIds = (keys) => keys.filter((k) => k.startsWith(PRUNED_PREFIX)).map((k) => k.slice(PRUNED_PREFIX.length));
    const listByReadingAll = () => new Promise((resolve) => {
        try {
            chrome.storage.local.get(null, (items) => {
                if (chrome.runtime?.lastError || !items) { resolve(null); return; }
                resolve(ledgerIds(Object.keys(items)));
            });
        } catch (_e) {
            resolve(null);
        }
    });
    return {
        // List key names only: the local area also holds the vault and the queue
        // blob, and every save runs this. getKeys needs Chrome 130+, so any
        // missing or failing getKeys falls back to reading the whole area.
        async list() {
            let keys = null;
            try {
                if (typeof chrome.storage.local.getKeys === 'function') keys = await chrome.storage.local.getKeys();
            } catch (_e) {
                keys = null;
            }
            return Array.isArray(keys) ? ledgerIds(keys) : listByReadingAll();
        },
        add(id) {
            return new Promise((resolve, reject) => {
                try {
                    chrome.storage.local.set({ [PRUNED_PREFIX + id]: 1 }, settle(resolve, reject));
                } catch (err) {
                    reject(err);
                }
            });
        },
        remove(ids) {
            if (ids.length === 0) return Promise.resolve();
            return new Promise((resolve, reject) => {
                try {
                    chrome.storage.local.remove(ids.map((id) => PRUNED_PREFIX + id), settle(resolve, reject));
                } catch (err) {
                    reject(err);
                }
            });
        },
    };
}

function localLedger() {
    return {
        async list() {
            try {
                const ids = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(PRUNED_PREFIX)) ids.push(k.slice(PRUNED_PREFIX.length));
                }
                return ids;
            } catch (_e) {
                return null;
            }
        },
        async add(id) {
            localStorage.setItem(PRUNED_PREFIX + id, '1');
        },
        async remove(ids) {
            for (const id of ids) localStorage.removeItem(PRUNED_PREFIX + id);
        },
    };
}

function defaultLedger() {
    if (typeof chrome !== 'undefined' && chrome?.storage?.local) return chromeLedger();
    try {
        if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') return localLedger();
    } catch (_e) {
        // Access can throw under sandboxed iframes; the ledger is then unavailable.
    }
    return null;
}

/**
 * The prune set, mirrored to a durable ledger with one record per walletId so
 * a write never has to read the store, which is what is failing when a prune
 * lands here. An add starts its write in the same tick.
 */
class PrunedWallets extends Set {
    constructor(ledger) {
        super();
        this.ledger = ledger;
        this.tail = Promise.resolve();
    }

    add(id) {
        const fresh = !this.has(id);
        super.add(id);
        if (fresh && this.ledger) this.queue(() => this.ledger.add(id));
        return this;
    }

    hydrate(ids) {
        for (const id of ids) super.add(id);
    }

    async forget(snapshot) {
        const stored = await this.ledger.list();
        if (stored === null) return;
        await this.ledger.remove(stored.filter((id) => !(Array.isArray(snapshot?.[id]) && snapshot[id].length > 0)));
    }

    async erase() {
        if (!this.ledger) return;
        await this.queue(async () => {
            const stored = await this.ledger.list();
            if (stored) await this.ledger.remove(stored);
        });
    }

    queue(job) {
        const run = this.tail.then(job);
        this.tail = run.catch(() => {});
        return run;
    }
}

function withLedger(storage, pruned) {
    const wrapped = Object.create(storage);
    wrapped.load = async () => {
        const snapshot = await storage.load();
        if (!snapshot || typeof snapshot !== 'object') return snapshot;
        await pruned.tail;
        const ids = await pruned.ledger.list();
        // An unreadable ledger is an unreadable store: fail closed like a failed load.
        if (ids === null) return null;
        pruned.hydrate(ids);
        return snapshot;
    };
    wrapped.save = async (snapshot) => {
        await storage.save(snapshot);
        try {
            await pruned.queue(() => pruned.forget(snapshot));
        } catch (_e) {
            // A stale entry only skips a wallet the blob no longer holds.
        }
    };
    if (typeof storage.savePair === 'function') {
        wrapped.savePair = async (snapshot, owed) => {
            await storage.savePair(snapshot, owed);
            try {
                await pruned.queue(() => pruned.forget(snapshot));
            } catch (_e) {
                // A stale entry only skips a wallet the blob no longer holds.
            }
        };
    }
    return wrapped;
}

/**
 * Build an empty store over one storage adapter.
 *
 * @param {{ storage?: BroadcastQueueStorage | null,
 *           prunedLedger?: { list: () => Promise<string[] | null>, add: (id: string) => Promise<void>, remove: (ids: string[]) => Promise<void> } | null }} [opts]
 *   `storage: null` keeps the queue in memory only, as the host's own opt-out
 *   does; `prunedLedger` replaces the default durable ledger, `null` drops it
 * @returns {BroadcastQueueStore}
 */
export function createBroadcastQueueStore({ storage = null, prunedLedger } = {}) {
    const ledger = storage ? (prunedLedger === undefined ? defaultLedger() : prunedLedger) : null;
    const prunedWallets = new PrunedWallets(ledger);
    /** @type {PersistedRecord} */
    const persisted = { queues: new Map(), owed: new Set() };
    const backing = ledger ? withLedger(storage, prunedWallets) : storage;
    return {
        storage: backing ? withPersistedRecord(backing, persisted) : backing,
        queues: new Map(),
        owed: [],
        loaded: false,
        sealed: false,
        dormant: false,
        persisted,
        loadPromise: null,
        inFlight: new Set(),
        prunedWallets,
        removedWallets: new Set(),
        bootedAt: Date.now(),
    };
}

// Fold stored state into live collections without trusting stored sibling links.
// Preserve live array and journal record identity for active routes and flushes.

// Leave out stored rows this store removed while their save was refused: the
// key held them at the last known write (`named`) and the live array no longer
// does. A row whose transaction a live entry still carries is not a removal.
// Returns `rows` itself when nothing was left out.
function withoutLocalRemovals(rows, live, named) {
    if (!Array.isArray(rows) || !live || !named) return rows;
    const liveIds = new Set(live.map((entry) => entry?.id));
    const liveTxs = new Set(live.flatMap((entry) => pendingTxIdsOfEntry(entry)));
    const kept = rows.filter((row) => !(row && typeof row === 'object'
        && named.has(row.id)
        && !liveIds.has(row.id)
        && !(row.pendingTxId && liveTxs.has(row.pendingTxId))));
    return kept.length === rows.length ? rows : kept;
}

function pendingTxIdsOfEntry(entry) {
    const ids = [entry?.pendingTxId, ...(Array.isArray(entry?.siblingPendingTxIds) ? entry.siblingPendingTxIds : [])];
    return ids.filter((id) => typeof id === 'string' && id);
}

// Report whether anything was carried over that the stored key now lacks.
function adoptStoredState(store, snapshot, settlements, known) {
    const pruned = store.prunedWallets;
    let carried = false;
    const wallets = new Set([...store.queues.keys(), ...Object.keys(snapshot)]);
    for (const walletId of wallets) {
        if (pruned?.has(walletId)) {
            store.queues.delete(walletId);
            continue;
        }
        const live = store.queues.get(walletId);
        const rows = withoutLocalRemovals(snapshot[walletId], live, known.queues?.get(walletId));
        if (rows !== snapshot[walletId]) carried = true;
        const stored = adoptStoredQueueEntries(rows, live);
        const storedIds = new Set(stored.map((entry) => entry.id));
        const storedTxs = new Set(stored.map((entry) => entry.pendingTxId).filter(Boolean));
        const kept = (live ?? []).filter((entry) => isMemoryOnlyEntry(known.queues, walletId, entry)
            && !storedIds.has(entry.id)
            && !(entry.pendingTxId && storedTxs.has(entry.pendingTxId)));
        if (kept.length > 0) carried = true;
        if (live) live.splice(0, live.length, ...stored, ...kept);
        else if (stored.length > 0) store.queues.set(walletId, stored);
    }

    const storedOwed = settlements
        .filter((entry) => entry && typeof entry === 'object')
        .filter((entry) => !entry.walletId || !pruned?.has(entry.walletId));
    const storedKeys = new Set(storedOwed.map(owedRecordKey));
    const liveByKey = new Map(store.owed.map((entry) => [owedRecordKey(entry), entry]));
    const carriedOwed = store.owed.filter((entry) => !known.owed?.has(owedRecordKey(entry))
        && !storedKeys.has(owedRecordKey(entry))
        && !(entry.walletId && pruned?.has(entry.walletId)));
    if (carriedOwed.length > 0) carried = true;
    // One record per PendingTx: a carried record is the later write, folded
    // onto the stored one so it keeps that record's structural fields.
    const carriedByTx = new Map(carriedOwed.map((entry) => [entry.pendingTxId, entry]));
    const foldedCarried = new Map();
    const keptStored = [];
    for (const entry of storedOwed) {
        const adopted = liveByKey.get(owedRecordKey(entry)) ?? { ...entry };
        const later = carriedByTx.get(entry.pendingTxId);
        if (!later) {
            keptStored.push(adopted);
            continue;
        }
        const folded = foldOwedSettlement(adopted, later);
        if (folded === adopted) {
            keptStored.push(adopted);
            foldedCarried.set(later, null);
        } else {
            foldedCarried.set(later, folded);
        }
    }
    store.owed = capOwedSettlementRecords([
        ...keptStored,
        ...carriedOwed
            .filter((entry) => foldedCarried.get(entry) !== null)
            .map((entry) => foldedCarried.get(entry) ?? entry),
    ]);
    return carried;
}

/**
 * Reload a dormant store from persistence after its shell acquires an
 * exclusive writer lease, and end its dormancy. Both halves are read before
 * live state changes, so an unreadable queue or journal leaves the cache
 * intact and `loaded` false; the persisted baseline advances only after both
 * halves are adopted, so what another writer removed stays removed.
 * Entries and journal records whose save was refused, or that were made while
 * dormant, survive the reload and are written back under the lease.
 *
 * @param {BroadcastQueueStore | null} store
 * @returns {Promise<boolean>} whether the persisted state was folded in
 */
export async function refreshBroadcastQueueStore(store) {
    if (!store || store.sealed) return false;
    // The lease is exclusive and its release waits for every claimed call, so
    // no 'broadcasting' record written before this point is still being sent.
    store.bootedAt = Date.now();
    if (!store.storage) {
        store.dormant = false;
        return false;
    }
    const previousLoad = store.loadPromise;
    if (previousLoad) {
        try { await previousLoad; } catch (_err) { /* retry from storage below */ }
    }
    if (store.sealed) return false;

    // Cleared with `loaded` in one step: no write can run on the cache the
    // dormant tab held, and the lease makes this store the writer again.
    store.loaded = false;
    store.dormant = false;
    const refreshLoad = (async () => {
        const known = { queues: store.persisted?.queues, owed: store.persisted?.owed };
        let snapshot;
        let settlements = [];
        try {
            snapshot = await store.storage.load();
            if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false;
            if (typeof store.storage.loadSettlements === 'function') {
                settlements = await store.storage.loadSettlements();
                if (!Array.isArray(settlements)) return false;
            }
        } catch (_err) {
            return false;
        }
        if (store.sealed) return false;

        const pruned = store.prunedWallets;
        const carried = adoptStoredState(store, snapshot, settlements, known);
        store.loaded = true;
        store.storage.adoptRead?.();

        if (carried || pruned?.size > 0) {
            const queues = toStoredQueueSnapshot(store.queues);
            const owed = store.owed.map((entry) => ({ ...entry }));
            try {
                if (typeof store.storage.savePair === 'function') {
                    await store.storage.savePair(queues, owed);
                } else {
                    if (typeof store.storage.saveSettlements === 'function') {
                        await store.storage.saveSettlements(owed);
                    }
                    await store.storage.save(queues);
                }
                pruned?.clear();
            } catch (_err) {
                // Live state is complete; the durable prune ledger keeps the
                // retry safe, and carried items stay unrecorded for the next save.
            }
        }
        return true;
    })();
    store.loadPromise = refreshLoad;

    const refreshed = await refreshLoad;
    if (!refreshed && store.loadPromise === refreshLoad) store.loadPromise = null;
    return refreshed;
}

/**
 * End a store for good before a wallet wipe removes the stored key.
 *
 * The flag stops later writers, emptying the map and journal stops a route
 * serving what the wipe removed, and the adapter's `clear()` drops its cached
 * halves so a write already past the flag stores an empty envelope. Never
 * throws: a failed clear must not fail the wipe, which removes the key itself.
 *
 * @param {BroadcastQueueStore} store
 * @returns {Promise<void>}
 */
export async function sealBroadcastQueueStore(store) {
    store.sealed = true;
    store.queues.clear();
    store.owed = [];
    store.prunedWallets?.clear();
    store.removedWallets?.clear();
    // Not awaited: a read already held by the failing store must not stall the
    // wipe, and the ledger holds walletIds only.
    store.prunedWallets?.erase?.().catch(() => {});
    if (typeof store.storage?.clear === 'function') {
        try {
            await store.storage.clear();
        } catch (_e) {
            // Only the adapter's cache was at stake; the wipe removes the key.
        }
    }
}
