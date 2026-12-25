// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// broadcastQueueStorage (§49.5 / Cluster G FOLLOWUP 2).
//
// Persistence layer for the queued-broadcast surface. The queue itself
// lives as an in-memory `Map<walletId, entry[]>` in the queue store
// (broadcastQueueStore.js) that createBackgroundHost serves from; this
// module rehydrates that map at boot and writes it back on
// every mutation so a service-worker restart (extension) or a tab refresh
// (web) doesn't lose the user's signed-but-unbroadcast txs.
//
// The default adapter handles the shells whose host has a storage API:
//   - Extension SW    → `chrome.storage.local` (no localStorage in MV3)
//   - Web renderer    → `localStorage`
//
// When neither API is available, `createBroadcastQueueStorage` returns null
// and the queue is in-memory only. Desktop main injects a file-backed adapter
// through `createBroadcastQueueStorageAdapter`, which shares this envelope and
// validation while supplying its own IO.

import { BROADCAST_QUEUE_STORAGE_KEY } from '@xchain-wallet/core/shared/utils/wipeWalletStorage.js';
import { byteFreeSettlement, hasSignedByteField, withoutSignedByteFields } from './broadcastQueueStore.js';

const STORAGE_KEY = BROADCAST_QUEUE_STORAGE_KEY;
export const BROADCAST_QUEUE_STORAGE_VERSION = 1;

/**
 * Internal entry shape (mirrors what createBackgroundHost pushes). The optional
 * `pendingTxId`, `resumedClaim` and `adsCommit` tie a stored entry to its vault
 * record and ADS verdict. `siblingPendingTxIds` is a live-only link rebuilt
 * from owned PendingTx records and is never authoritative storage data.
 * @typedef {{ id: string, chainId: string, signedTxHex: string, summary: string, signedAt: number, txid?: string, pendingTxId?: string, siblingPendingTxIds?: string[], soldNames?: string[], resumedClaim?: boolean, broadcastUnanswered?: boolean, rbfReplacesPendingTxId?: string, commitLanded?: true, commitTxid?: string, revealTxHex?: string, revealTxid?: string, retryAttempt?: number, nextRetryAt?: number, adsCommit?: { chainId: string, donationIncluded: boolean, donatedFiat?: string, currency?: string, mainnet?: boolean, reservationId?: string, bookingKey?: string, encoding?: string } }} QueueEntry
 */

/**
 * Snapshot shape the host hands `save` and gets back from `load`.
 * @typedef {Record<string, QueueEntry[]>} QueueSnapshot
 */

/**
 * One PendingTx write the vault refused, held until a vault that accepts it.
 * Carries the record's id and the write to apply, never signed bytes.
 * Reveal promotion rebuilds its bytes from the PendingTx's `revealTxHex`.
 * @typedef {{ id: string, walletId?: string, pendingTxId: string, op: 'patch' | 'discard' | 'reveal', patch?: object, reveal?: { txid?: string | null, commitTxid?: string | null }, discard?: true, recordedAt?: number }} OwedSettlement
 */

/**
 * `load` separates "storage is unreadable" from "storage is empty": a real
 * read failure resolves `null`, an absent or empty key resolves `{}`. The
 * host cannot fail closed on a read it cannot tell apart from an empty
 * queue, and a snapshot written back from a state that was never read
 * erases every entry the failed read did not deliver, including other
 * wallets'. A stored blob that parses to nothing usable is still `{}`:
 * there is nothing recoverable behind it, so refusing to persist over it
 * would strand the queue for good.
 *
 * Both halves ride ONE storage key. The wallet wipe clears the local store by
 * enumerated key, so a second key would need registering there to be erased
 * and would otherwise outlive the wallet holding records that name its
 * transactions. `loadSettlements` reports the journal the last successful
 * `load` read, and either save writes the pair, so neither half can erase the
 * other. It should not reject; the host treats a rejection as an unreadable
 * store (it fails closed and retries), never as an empty journal. `save`, `saveSettlements` and `clear` reject when the store refused
 * the write, so the caller can tell a landed save from a refused one. `save`
 * and `saveSettlements` also reject while the last load read a storageVersion
 * newer than this build's, so a downgraded build keeps its queue in memory
 * rather than overwriting the newer data.
 *
 * @typedef {Object} BroadcastQueueStorage
 * @property {() => Promise<QueueSnapshot | null>} load
 * @property {(snapshot: QueueSnapshot) => Promise<void>} save
 * @property {() => Promise<OwedSettlement[]>} loadSettlements
 * @property {(owed: OwedSettlement[]) => Promise<void>} saveSettlements
 * @property {(snapshot: QueueSnapshot, owed: OwedSettlement[]) => Promise<void>} [savePair]
 * @property {() => Promise<void>} clear
 */

/**
 * Pick the right adapter for the current process. Extension SW prefers
 * `chrome.storage.local`; renderer-hosts prefer `localStorage`. Returns
 * `null` when neither is reachable so the caller can fall back to
 * in-memory only.
 *
 * @returns {BroadcastQueueStorage | null}
 */
export function createBroadcastQueueStorage() {
    if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        return chromeLocalAdapter();
    }
    // Some smoke harnesses provide a global `localStorage` polyfill.
    // Only use it when we can actually call get/set without throwing.
    try {
        if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
            return localStorageAdapter();
        }
    } catch (_e) {
        // Access can throw under strict iframe sandboxes etc.
    }
    return null;
}

/**
 * Wrap a shell's raw key IO in the two-half envelope.
 *
 * `read` reports `{ ok: false }` for a store it could not reach and
 * `{ ok: true, blob }` otherwise, which is what keeps "unreadable" and "empty"
 * apart all the way up to the host. `write` and `remove` reject on a refused
 * write.
 *
 * @param {{ read: () => Promise<{ ok: boolean, blob?: unknown }>,
 *           write: (blob: unknown) => Promise<void>,
 *           remove: () => Promise<void> }} io
 * @returns {BroadcastQueueStorage}
 */
export function createBroadcastQueueStorageAdapter(io) {
    // Last successfully read state of the key. This adapter is its process's
    // only writer (a shell hands one queue store, and so one adapter, to every
    // host it builds; see broadcastQueueStore.js), so saving one half alongside
    // the cached other half keeps the pair consistent with no read-modify-write
    // race between them.
    let cached = { queues: /** @type {QueueSnapshot} */ ({}), settlements: /** @type {OwedSettlement[]} */ ([]) };
    // Count clears, so a read that started before one cannot refill the cache it emptied.
    let generation = 0;
    // The newer storageVersion the last supported read found, or null; while set, every write is refused.
    let newerVersionRead = null;
    async function persist() {
        if (newerVersionRead !== null) {
            throw new Error(`broadcast queue write refused: stored storageVersion ${newerVersionRead} is newer than supported version ${BROADCAST_QUEUE_STORAGE_VERSION}`);
        }
        await io.write({
            storageVersion: BROADCAST_QUEUE_STORAGE_VERSION,
            queues: cached.queues,
            settlements: cached.settlements,
        });
    }
    return {
        async load() {
            const started = generation;
            const read = await io.read();
            // A read that straddled `clear()` holds the pre-wipe blob; report it unreadable.
            if (!read.ok || started !== generation) return null;
            const normalized = splitBlob(read.blob);
            cached = { queues: normalized.queues, settlements: normalized.settlements };
            newerVersionRead = normalized.newerVersion;
            if (normalized.needsMigration) {
                // Reading legacy data must not depend on the upgrade write. A
                // refused write leaves the source value available for retry.
                try { await persist(); } catch (_e) { /* retry on the next load */ }
            }
            return cached.queues;
        },
        async loadSettlements() {
            return cached.settlements.map((s) => ({ ...s }));
        },
        async save(snapshot) {
            cached.queues = snapshot;
            await persist();
        },
        async saveSettlements(owed) {
            cached.settlements = Array.isArray(owed) ? owed : [];
            await persist();
        },
        async savePair(snapshot, owed) {
            cached.queues = snapshot;
            cached.settlements = Array.isArray(owed) ? owed : [];
            await persist();
        },
        async clear() {
            generation += 1;
            cached = { queues: {}, settlements: [] };
            // A wipe hands the key back to this build, so the next save may write it.
            newerVersionRead = null;
            await io.remove();
        },
    };
}

function chromeLocalAdapter() {
    return createBroadcastQueueStorageAdapter({
        read() {
            return new Promise((resolve) => {
                try {
                    chrome.storage.local.get(STORAGE_KEY, (items) => {
                        // MV3 reports a failed read through `lastError` rather
                        // than by throwing, so a get that never touched the
                        // store still arrives here with `items` undefined.
                        // Reading it as an empty queue is what lets the next
                        // save wipe the persisted entries.
                        if (chrome.runtime?.lastError || !items) {
                            resolve({ ok: false });
                            return;
                        }
                        resolve({ ok: true, blob: items[STORAGE_KEY] });
                    });
                } catch (_e) {
                    resolve({ ok: false });
                }
            });
        },
        // Reject a refused write or remove (MV3 reports it through `lastError`,
        // as on read); the host decides what a refusal means, not this adapter.
        write(blob) {
            return new Promise((resolve, reject) => {
                try {
                    chrome.storage.local.set({ [STORAGE_KEY]: blob }, () => settleChromeWrite('write', resolve, reject));
                } catch (err) {
                    reject(err);
                }
            });
        },
        remove() {
            return new Promise((resolve, reject) => {
                try {
                    chrome.storage.local.remove(STORAGE_KEY, () => settleChromeWrite('remove', resolve, reject));
                } catch (err) {
                    reject(err);
                }
            });
        },
    });
}

/**
 * Settle a chrome.storage write callback on `lastError`. Reading it here also
 * stops Chrome logging an "Unchecked runtime.lastError" for the refusal.
 *
 * @param {'write' | 'remove'} op
 * @param {() => void} resolve
 * @param {(err: Error) => void} reject
 */
function settleChromeWrite(op, resolve, reject) {
    const err = chrome.runtime?.lastError;
    if (err) {
        reject(new Error(`broadcast queue ${op} refused: ${err.message || 'unknown storage error'}`));
        return;
    }
    resolve();
}

function localStorageAdapter() {
    return createBroadcastQueueStorageAdapter({
        async read() {
            let raw;
            try {
                raw = localStorage.getItem(STORAGE_KEY);
            } catch (_e) {
                // The store itself is unreachable (privacy mode, sandboxed
                // iframe, disabled site data). Entries may well be sitting
                // in it, so report the failure instead of an empty queue.
                return { ok: false };
            }
            if (typeof raw !== 'string' || !raw) return { ok: true, blob: undefined };
            try {
                return { ok: true, blob: JSON.parse(raw) };
            } catch (_e) {
                // Unparseable blob: nothing behind it is recoverable, so
                // treat it as empty and let the next save replace it.
                return { ok: true, blob: {} };
            }
        },
        // Let a quota or privacy-mode throw reject: the host tolerates the
        // failure so the queue mutation still succeeds, and this adapter reports it.
        async write(blob) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(blob));
        },
        async remove() {
            localStorage.removeItem(STORAGE_KEY);
        },
    });
}

/**
 * Split a stored blob into its two halves. Recognized unversioned shapes
 * normalize to the current envelope and request a best-effort rewrite.
 *
 * @param {unknown} blob
 * @returns {{ queues: QueueSnapshot, settlements: OwedSettlement[], needsMigration: boolean, newerVersion: number | null }}
 */
function splitBlob(blob) {
    // The version check runs before the shape check: a blob a newer build wrote
    // is refused whatever its layout, and never read as an unversioned snapshot.
    const stamped = /** @type {any} */ (blob);
    if (stamped && typeof stamped === 'object' && !Array.isArray(stamped)
        && Object.prototype.hasOwnProperty.call(stamped, 'storageVersion')
        && typeof stamped.storageVersion === 'number' && Number.isFinite(stamped.storageVersion)
        && stamped.storageVersion > BROADCAST_QUEUE_STORAGE_VERSION) {
        const q = stamped.queues;
        const plain = !!q && typeof q === 'object' && !Array.isArray(q);
        return {
            queues: plain ? coerceSnapshot(q) : {},
            settlements: coerceSettlements(stamped.settlements),
            needsMigration: false,
            newerVersion: stamped.storageVersion,
        };
    }
    const isEnvelope = !!blob
        && typeof blob === 'object'
        && !Array.isArray(blob)
        && !!(/** @type {any} */ (blob).queues)
        && typeof (/** @type {any} */ (blob).queues) === 'object'
        && !Array.isArray(/** @type {any} */ (blob).queues);
    if (!isEnvelope) {
        const queues = coerceSnapshot(blob);
        return {
            queues,
            settlements: [],
            needsMigration: Object.keys(queues).length > 0,
            newerVersion: null,
        };
    }
    const env = /** @type {any} */ (blob);
    const hasVersion = Object.prototype.hasOwnProperty.call(env, 'storageVersion');
    const version = env.storageVersion;
    return {
        queues: coerceSnapshot(env.queues),
        settlements: coerceSettlements(env.settlements),
        // Never rewrite a versioned blob on load. A newer version also makes the adapter
        // refuse every save until `clear()` or a supported load, so newer data survives;
        // any other unrecognized value is read as-is and replaced by the next save.
        needsMigration: !hasVersion,
        newerVersion: typeof version === 'number' && Number.isFinite(version) && version > BROADCAST_QUEUE_STORAGE_VERSION
            ? version
            : null,
    };
}

/**
 * Defensive parse for the journal. A record without the id it names or without
 * a write to apply cannot be replayed, so it is dropped rather than kept as a
 * permanent resident of the blob. A record an earlier build wrote with signed
 * bytes loses only those bytes, so its write still applies.
 */
function coerceSettlements(v) {
    if (!Array.isArray(v)) return [];
    return v.flatMap((s) => {
        if (!s || typeof s !== 'object' || typeof s.id !== 'string'
            || typeof s.pendingTxId !== 'string' || !s.pendingTxId) return [];
        if (hasSignedByteField(s)) {
            console.warn('broadcast.queue: removed signed bytes from a stored settlement record');
        }
        if (s.op === 'discard' || (s.op === 'patch' && s.patch && typeof s.patch === 'object')) {
            const { quarantined: _marker, ...kept } = s;
            return [withoutSignedByteFields(byteFreeSettlement(kept))];
        }
        if (s.op !== 'reveal' || !s.reveal || typeof s.reveal !== 'object') return [];
        const patch = s.patch && typeof s.patch === 'object' ? withoutSignedByteFields(s.patch) : {};
        return [{
            id: s.id,
            ...(typeof s.walletId === 'string' && s.walletId ? { walletId: s.walletId } : {}),
            pendingTxId: s.pendingTxId,
            op: 'reveal',
            reveal: {
                txid: typeof s.reveal.txid === 'string' ? s.reveal.txid : null,
                commitTxid: typeof s.reveal.commitTxid === 'string' ? s.reveal.commitTxid : null,
            },
            ...(Object.keys(patch).length > 0 ? { patch } : {}),
            ...(s.discard === true ? { discard: true } : {}),
            ...(typeof s.recordedAt === 'number' ? { recordedAt: s.recordedAt } : {}),
        }];
    });
}

/**
 * Defensive parse: only walletIds → entry-arrays survive. Anything that
 * isn't a sane shape gets dropped silently rather than crashing the
 * background process at boot.
 */
function coerceSnapshot(v) {
    if (!v || typeof v !== 'object') return {};
    /** @type {QueueSnapshot} */
    const out = {};
    for (const walletId of Object.keys(v)) {
        const arr = v[walletId];
        if (!Array.isArray(arr)) continue;
        const filtered = arr.filter((e) => (
            e
            && typeof e === 'object'
            && typeof e.id === 'string'
            && typeof e.chainId === 'string'
            && typeof e.signedTxHex === 'string'
        ));
        if (filtered.length > 0) out[walletId] = filtered;
    }
    return out;
}
