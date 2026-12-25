// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// broadcastQueueEngine: the queued-broadcast state machine over one shared
// store: rehydrate, merge, persist, settlement journal, vault rebuild and
// reconcile, seal and prune. The host registers the routes and calls these.

import { probeTxInclusion } from '@xchain-wallet/core/flows/txInclusionProbe.js';
import { rawTxid } from '@xchain-wallet/core/signers/verifySignedTx.js';
import {
    byteFreeSettlement,
    capOwedSettlementRecords,
    foldOwedSettlement,
    hasSignedByteField,
    isFinalOwedPatch,
    owedRecordKey,
    sealBroadcastQueueStore,
    withoutSignedByteFields,
} from './broadcastQueueStore.js';
import { toStoredQueueSnapshot } from './broadcast_queue_snapshot.js';
import { soldNames } from './ownSpends.js';

/** Shortest gap between two lookups of one entry: the tracker's refresh period. */
export const LANDED_LOOKUP_INTERVAL_MS = 60_000;

/**
 * Carry the commit-landed marker of a queued reveal or phase-2 spend onto a queue
 * entry, so a permanent retry verdict keeps its record 'broadcast' rather than 'failed'.
 *
 * @param {{ commitLanded?: unknown, commitTxid?: unknown } | null | undefined} source
 * @returns {{ commitLanded?: true, commitTxid?: string }}
 */
function commitLandedFields(source) {
    if (source?.commitLanded !== true) return {};
    return {
        commitLanded: true,
        ...(typeof source.commitTxid === 'string' && source.commitTxid ? { commitTxid: source.commitTxid } : {}),
    };
}

/**
 * Carry the signed reveal of a two-phase action onto a queue entry whose bytes are
 * its commit, so every send of the entry sends the commit and then the reveal.
 * An entry whose commit already landed carries the reveal as its own bytes instead.
 *
 * @param {{ revealTxHex?: unknown, revealTxid?: unknown, commitLanded?: unknown } | null | undefined} source
 * @returns {{ revealTxHex?: string, revealTxid?: string }}
 */
function queuedRevealFields(source) {
    if (source?.commitLanded === true) return {};
    if (typeof source?.revealTxHex !== 'string' || !source.revealTxHex) return {};
    return {
        revealTxHex: source.revealTxHex,
        ...(typeof source.revealTxid === 'string' && source.revealTxid ? { revealTxid: source.revealTxid } : {}),
    };
}

/**
 * Rewrite, in place, a two-phase queue entry still holding its commit into the
 * reveal its durable record says is owed. The queue save that follows an advance
 * is best effort, so a refused save leaves the stored entry one phase behind the
 * record, and a retry of it would send the commit again instead of the reveal.
 * Only a record that is still sendable and names the same commit is trusted;
 * every other entry field is left as it is.
 *
 * @param {any} entry
 * @param {any} record
 * @returns {boolean} whether the entry changed
 */
function syncEntryToCommitLandedRecord(entry, record) {
    if (!entry || record?.commitLanded !== true || entry.commitLanded === true) return false;
    if (record.status !== 'queued' && record.status !== 'broadcasting') return false;
    if (typeof record.txHex !== 'string' || !record.txHex) return false;
    const commitTxid = typeof record.commitTxid === 'string' ? record.commitTxid.toLowerCase() : '';
    const entryTxid = typeof entry.txid === 'string' ? entry.txid.toLowerCase() : '';
    if (commitTxid && entryTxid && commitTxid !== entryTxid) return false;
    entry.signedTxHex = record.txHex;
    if (typeof record.txid === 'string' && record.txid) entry.txid = record.txid;
    else delete entry.txid;
    delete entry.revealTxHex;
    delete entry.revealTxid;
    delete entry.commitTxid;
    Object.assign(entry, commitLandedFields(record));
    return true;
}

/**
 * Carry the "an attempt ended without an answer" mark onto an entry, never off
 * it: only an entry and a source that both say false stay clearly refused.
 *
 * @param {any} entry
 * @param {unknown} mark  the same field of another copy of the entry
 * @returns {boolean} whether the entry changed
 */
function mergeUnanswered(entry, mark) {
    if (mark === false || entry.broadcastUnanswered === true) return false;
    if (mark !== true && entry.broadcastUnanswered !== false) return false;
    entry.broadcastUnanswered = true;
    return true;
}

/**
 * Restore a signed reveal omitted from an older saved queue entry.
 *
 * @param {any} entry
 * @param {any} record
 * @returns {boolean} whether the entry changed
 */
function syncEntryToQueuedRevealRecord(entry, record) {
    if (!entry || entry.commitLanded === true) return false;
    if (record?.status !== 'queued' && record?.status !== 'broadcasting') return false;
    if (typeof record.txHex !== 'string' || record.txHex !== entry.signedTxHex) return false;
    const durableReveal = queuedRevealFields(record);
    if (!durableReveal.revealTxHex) return false;
    const queuedReveal = queuedRevealFields(entry);
    if (queuedReveal.revealTxHex === durableReveal.revealTxHex
        && queuedReveal.revealTxid === durableReveal.revealTxid) return false;
    Object.assign(entry, durableReveal);
    return true;
}

/**
 * The donation verdict a queued entry carries, reduced to its known fields, or
 * null when it is malformed. The fiat amount and currency are what the booking
 * takes off the donation queue; an entry from an older build has neither and
 * only accrues. `mainnet` says whether the send accrues at all (false for a
 * testnet or regtest send), and `reservationId` names the claim on the queue
 * these bytes hold, which their broadcast settles and their discard releases.
 *
 * @param {unknown} verdict
 * @returns {{ chainId: string, donationIncluded: boolean, donatedFiat?: string, currency?: string, mainnet?: boolean, reservationId?: string, bookingKey?: string, encoding?: string } | null}
 */
export function cleanAdsCommit(verdict) {
    if (!verdict || typeof verdict !== 'object') return null;
    const v = /** @type {any} */ (verdict);
    if (typeof v.chainId !== 'string' || typeof v.donationIncluded !== 'boolean') return null;
    return {
        chainId: v.chainId,
        donationIncluded: v.donationIncluded,
        ...(typeof v.donatedFiat === 'string' && /^\d+(\.\d+)?$/.test(v.donatedFiat) ? { donatedFiat: v.donatedFiat } : {}),
        ...(typeof v.currency === 'string' && v.currency ? { currency: v.currency } : {}),
        ...(typeof v.mainnet === 'boolean' ? { mainnet: v.mainnet } : {}),
        ...(typeof v.reservationId === 'string' && v.reservationId ? { reservationId: v.reservationId } : {}),
        ...(typeof v.bookingKey === 'string' && v.bookingKey ? { bookingKey: v.bookingKey } : {}),
        ...(typeof v.encoding === 'string' && v.encoding ? { encoding: v.encoding } : {}),
    };
}

/**
 * @param {{
 *   store: import('./broadcastQueueStore.js').BroadcastQueueStore,
 *   importedAddressIdsFor: (vault: any, walletId: string) => Promise<Set<string>>,
 *   discardQueuedBroadcast: (args: { vault: any, pendingTxId: string }) => Promise<unknown>,
 * }} deps
 */
export function createBroadcastQueueEngine({ store: queueStore, importedAddressIdsFor, discardQueuedBroadcast }) {
    /** @type {Map<string, import('./broadcastQueueStorage.js').QueueEntry[]>} */
    const queuedBroadcasts = queueStore.queues;
    // Wallets removed while this store is live. The set sits on the shared
    // store, not this engine: a host a lock tore down keeps a broadcast on the
    // network, and its late failure hook must see a removal a later host made.
    // Ids are random UUIDs, so it never clears short of a seal.
    const removedWallets = queueStore.removedWallets ?? (queueStore.removedWallets = new Set());
    // Fold a persisted snapshot into the live map instead of replacing it. A
    // retried rehydrate can land after this process already queued entries of
    // its own, and `getQueue` hands the routes the live array they splice, so
    // the array identity has to survive the merge.
    //
    // A merge runs while `queueStore.loaded` is false, which happens in two
    // windows. Before the first load latches, the map holds nothing but
    // entries `pushQueueEntry` added, whose saves persistQueue declined.
    // After a web lease reload whose read failed, the map also holds what this
    // store saved before it went dormant, and another writer may have removed
    // some of it since. `queueStore.persisted` records what the key held at the
    // last save that resolved or read adopted into live state, and it settles
    // both directions without a per-entry tombstone. A live entry it names that
    // the snapshot lacks was removed by the other writer and is dropped; one it
    // does not name never reached storage and stays. A snapshot entry it names
    // that the live array lacks was removed here (a Discard or retirement whose
    // save was refused) and is not folded back, and the load's write-back then
    // drops it from the blob. Before the first load the record is empty, so
    // that window keeps every live entry and restores every stored one.
    //
    // A whole wallet goes with its array, which leaves nothing to compare, so
    // `pruneWalletFromQueue` records the walletId in `queueStore.prunedWallets`;
    // the merge skips those wallets, and the load's write-back drops them.
    //
    // One exception: `restoreQueueFromVault` also runs in that window, and it
    // rebuilds a PendingTx the blob may already hold under a different entry
    // id. Entries naming the same `pendingTxId` are one transaction, so the
    // live entry stays and takes the ADS verdict only the blob copy carries.
    //
    // That argument covers one process only. Across a reload it does not hold:
    // a retirement whose persistQueue write was refused leaves the entry in the
    // blob, and the next boot merges it back in. `reconcileRestoredEntries`
    // below is what judges those entries against the durable half.
    // Resolves true when a stored entry removed here was left out, so the
    // caller writes the blob back without it.
    function mergeQueueSnapshot(snapshot, known) {
        let droppedRemoved = false;
        // Drop in place what the key held before this read and no longer does.
        for (const [walletId, live] of queuedBroadcasts.entries()) {
            const named = known?.get(walletId);
            if (!named) continue;
            const stored = Array.isArray(snapshot[walletId]) ? snapshot[walletId] : [];
            const storedIds = new Set(stored.map((e) => e?.id));
            for (let i = live.length - 1; i >= 0; i -= 1) {
                if (named.has(live[i]?.id) && !storedIds.has(live[i].id)) live.splice(i, 1);
            }
        }
        for (const walletId of Object.keys(snapshot)) {
            if (queueStore.prunedWallets?.has(walletId)) continue;
            const arr = snapshot[walletId];
            if (!Array.isArray(arr) || arr.length === 0) continue;
            const restorable = arr
                .filter((e) => e && typeof e === 'object')
                .map(({ siblingPendingTxIds: _storedLinks, ...entry }) => entry);
            if (restorable.length === 0) continue;
            const live = queuedBroadcasts.get(walletId);
            if (!live) {
                queuedBroadcasts.set(walletId, restorable);
                continue;
            }
            const held = new Set(live.map((e) => e.id));
            const byPendingTx = new Map();
            for (const entry of live) {
                for (const pendingTxId of pendingTxIdsOf(entry)) byPendingTx.set(pendingTxId, entry);
            }
            const named = known?.get(walletId);
            const missing = [];
            for (const e of restorable) {
                if (held.has(e.id)) continue;
                const twin = e.pendingTxId ? byPendingTx.get(e.pendingTxId) : null;
                if (twin) adoptSnapshotVerdict(twin, e);
                else if (named?.has(e.id)) droppedRemoved = true;
                else missing.push(e);
            }
            // Persisted entries were signed before anything this process
            // queued, so they go in front to keep the list oldest-first.
            if (missing.length > 0) live.unshift(...missing);
        }
        return droppedRemoved;
    }
    // Copy the blob copy's ADS verdict, fee-bump link and retry backoff onto a
    // vault-rebuilt twin of the same bytes. A rebuild carries no verdict or
    // retry state, so the blob copy keeps the attempt from moving backwards.
    function adoptSnapshotVerdict(live, persisted) {
        mergeUnanswered(live, persisted.broadcastUnanswered);
        if (live.signedTxHex !== persisted.signedTxHex) return;
        mergePendingTxIds(live, persisted);
        if ((!Array.isArray(live.soldNames) || live.soldNames.length === 0)
            && Array.isArray(persisted.soldNames) && persisted.soldNames.length > 0) {
            live.soldNames = persisted.soldNames.slice();
        }
        const link = persisted.rbfReplacesPendingTxId;
        if (!live.rbfReplacesPendingTxId && typeof link === 'string' && link) live.rbfReplacesPendingTxId = link;
        if (Number.isSafeInteger(persisted.retryAttempt) && persisted.retryAttempt > 0) {
            const liveAttempt = Number.isSafeInteger(live.retryAttempt) && live.retryAttempt > 0
                ? live.retryAttempt
                : 0;
            live.retryAttempt = Math.max(liveAttempt, persisted.retryAttempt);
        }
        if (Number.isFinite(persisted.nextRetryAt)) {
            const liveRetryAt = Number.isFinite(live.nextRetryAt) ? live.nextRetryAt : null;
            if (liveRetryAt === null || persisted.nextRetryAt > liveRetryAt) {
                live.nextRetryAt = persisted.nextRetryAt;
            }
        }
        const verdict = cleanAdsCommit(persisted.adsCommit);
        if (!verdict) return;
        if (!live.adsCommit) {
            live.adsCommit = verdict;
            return;
        }
        if (live.adsCommit.donatedFiat === undefined && verdict.donatedFiat !== undefined
            && live.adsCommit.chainId === verdict.chainId
            && live.adsCommit.donationIncluded === verdict.donationIncluded) {
            live.adsCommit = {
                ...live.adsCommit,
                donatedFiat: verdict.donatedFiat,
                ...(verdict.currency ? { currency: verdict.currency } : {}),
            };
        }
    }
    async function ensureQueueLoaded() {
        // A sealed store serves nothing: a host built on it during a wipe must
        // not read the pre-wipe blob back into the map it shares.
        if (queueStore.loaded || queueStore.sealed || !queueStore.storage) {
            queueStore.loaded = true;
            return;
        }
        // Without the writer lease the key is another tab's: reading it here
        // would latch `loaded` and let the write-back below run unleased.
        if (queueStore.dormant) return;
        if (!queueStore.loadPromise) {
            queueStore.loadPromise = (async () => {
                // What the key held before this read, to tell a removal from
                // an entry that never reached storage.
                const known = queueStore.persisted;
                const knownQueues = known?.queues;
                const knownOwed = known?.owed;
                // Whatever this process already holds was queued or journaled
                // while the persist helpers were refusing to write, so the blob
                // does not carry it. Both write-backs below are conditional on
                // these: a plain cold boot must not add a storage write per
                // service-worker start.
                let heldEntries = false;
                for (const entries of queuedBroadcasts.values()) {
                    if (entries.length > 0) { heldEntries = true; break; }
                }
                const heldOwed = queueStore.owed.length > 0;
                let snapshot = null;
                try {
                    snapshot = await queueStore.storage.load();
                } catch (_e) {
                    snapshot = null;
                }
                // The wipe can seal the store during either read below, and a
                // read that started before it returns the pre-wipe blob; merging
                // that refills the map and journal the seal just emptied.
                if (queueStore.sealed) return false;
                // Fail closed. `load` resolves null only for a read that did
                // not reach the store; an empty queue is still an object.
                // Latching `queueStore.loaded` on a failed read lets the next persist
                // write the half-empty map over every wallet's persisted
                // entries.
                if (!snapshot || typeof snapshot !== 'object') return false;
                // A wallet removed while the read was failing is still in the
                // blob, so the write-back below has to run to drop it.
                const replayedPrune = queueStore.prunedWallets?.size > 0;
                // Read the journal before merging anything, so a failed read
                // leaves live state exactly as it was for the retry.
                let persistedOwed = null;
                if (typeof queueStore.storage.loadSettlements === 'function') {
                    try {
                        persistedOwed = await queueStore.storage.loadSettlements();
                    } catch (_e) {
                        // Both halves ride one storage key, so an unreadable
                        // journal is an unreadable key: fail closed exactly as a
                        // failed `load` does. `loaded` stays false, every persist
                        // keeps refusing, and the next access retries the read.
                        // Latching here would let the next journal write save
                        // this process's records over the unread ones.
                        return false;
                    }
                    if (queueStore.sealed) return false;
                }
                // A different load may have completed while these reads were
                // pending. Its live state is authoritative; never merge this
                // older snapshot after `loaded` has latched.
                if (queueStore.loaded) return false;
                // Re-sample the journal after the reads: a record made while
                // one was in flight had its own persist refused, so the
                // write-back below is its only route to storage.
                const owedAtMerge = heldOwed || queueStore.owed.length > 0;
                // An entry removed here while writes were refused is still in
                // the blob, so the write-back below has to run to drop it, even
                // when the removal left this process holding nothing.
                const replayedRemoval = mergeQueueSnapshot(snapshot, knownQueues);
                mergeOwedSettlements(persistedOwed, knownOwed);
                queueStore.loaded = true;
                queueStore.storage.adoptRead?.();
                // Once `loaded` latches no merge runs again, so the live map is
                // the whole truth and the pending prunes have nothing left to skip.
                queueStore.prunedWallets?.clear();
                // The recovery of the read is also the repair of the blob.
                // The write-back lands here rather than at the next mutation:
                // an MV3 worker evicted before one (~30s idle) loses every
                // entry queued while the read was failing. A renderer enqueue
                // names no PendingTx, so `restoreQueueFromVault` is no net for
                // it and the loss of signed bytes is total. Awaited inside the
                // single-flight promise so a save a later mutation issues
                // cannot be overtaken by this one.
                if (heldEntries || replayedPrune || replayedRemoval) await persistQueue();
                // The journal half needs no read check of its own here. Both
                // halves ride one storage key, and a `loadSettlements` that
                // threw returned above before `loaded` latched, so reaching
                // this line means the journal was read and merged; writing it
                // back cannot erase the owed writes recorded before this boot.
                if (owedAtMerge || replayedPrune) await persistOwedSettlements();
                return true;
            })();
        }
        const pendingLoad = queueStore.loadPromise;
        const loaded = await pendingLoad;
        // Drop the single-flight latch on failure so the next access retries
        // rather than resolving forever against the same dead read.
        if (!loaded && queueStore.loadPromise === pendingLoad) queueStore.loadPromise = null;
    }
    // Resolve true only when the snapshot reached storage; every skip or refusal is false.
    /** @returns {Promise<boolean>} */
    async function persistQueue() {
        if (queueStore.sealed || queueStore.dormant || !queueStore.storage) return false;
        if (!queueStore.loaded) {
            await ensureQueueLoaded();
            // Storage is still unreadable, so the map is known-incomplete.
            // Keep it as the live truth for this process and leave what is on
            // disk alone; writing it back is the erasure this guards against.
            // A seal that landed during the wait also latches `loaded`, so it
            // is checked on its own: this save would recreate the wiped key.
            if (queueStore.sealed || queueStore.dormant || !queueStore.loaded) return false;
        }
        const snapshot = toStoredQueueSnapshot(queuedBroadcasts);
        try {
            await queueStore.storage.save(snapshot);
            return true;
        } catch (_e) {
            // Same tolerance as load: never block a queue mutation on
            // a storage failure.
            return false;
        }
    }
    /** Save the queue and its repair journal as one checkpoint when supported. */
    async function persistQueueAndSettlements() {
        if (queueStore.sealed || queueStore.dormant || !queueStore.storage) return false;
        if (!queueStore.loaded) {
            await ensureQueueLoaded();
            if (queueStore.sealed || queueStore.dormant || !queueStore.loaded) return false;
        }
        const snapshot = toStoredQueueSnapshot(queuedBroadcasts);
        const owed = queueStore.owed.map((entry) => ({ ...entry }));
        try {
            if (typeof queueStore.storage.savePair === 'function') {
                await queueStore.storage.savePair(snapshot, owed);
                return true;
            }
            if (typeof queueStore.storage.saveSettlements !== 'function') return false;
            await queueStore.storage.saveSettlements(owed);
            await queueStore.storage.save(snapshot);
            return true;
        } catch (_e) {
            return false;
        }
    }
    // Hold a PendingTx write the vault refused until a vault takes it. Leaving
    // the queue is what makes an entry unretriable, and a record left 'queued'
    // after its bytes landed keeps netting the spend out of the balance.
    // The journal is `queueStore.owed`, shared like the map, so a record a
    // torn-down host writes is the one the next host's open vault drains.
    // Cap ordinary records while retaining every reveal repair record.
    function capOwedSettlements() {
        queueStore.owed = capOwedSettlementRecords(queueStore.owed);
    }
    function mergeOwedSettlements(persisted, known) {
        if (!Array.isArray(persisted)) return;
        // A record the key held before this read and no longer does was
        // drained by another writer; the same rule as the queue merge above.
        if (known?.size > 0) {
            const stored = new Set(persisted.filter(Boolean).map(owedRecordKey));
            queueStore.owed = queueStore.owed.filter((s) => !known.has(owedRecordKey(s)) || stored.has(owedRecordKey(s)));
        }
        if (persisted.length === 0) return;
        const liveByTx = new Map(queueStore.owed.map((s) => [s.pendingTxId, s]));
        const held = new Set(liveByTx.keys());
        const replaced = new Map();
        const restored = [];
        for (const owed of persisted) {
            if (!owed || typeof owed !== 'object') continue;
            if (typeof owed.pendingTxId !== 'string' || !owed.pendingTxId) continue;
            if (owed.walletId && queueStore.prunedWallets?.has(owed.walletId)) continue;
            // A live record for the same PendingTx is the later write: fold it
            // onto the persisted one so the persisted structural fields survive.
            const live = liveByTx.get(owed.pendingTxId);
            if (live && !replaced.has(live) && owedRecordKey(live) !== owedRecordKey(owed)) {
                const folded = foldOwedSettlement({ ...owed }, live);
                if (folded !== live) replaced.set(live, folded);
                continue;
            }
            if (held.has(owed.pendingTxId)) continue;
            held.add(owed.pendingTxId);
            restored.push({ ...owed });
        }
        // Persisted records go in front: persistOwedSettlements refuses while
        // `queueStore.loaded` is false, so the blob predates everything this process holds.
        queueStore.owed = [...restored, ...queueStore.owed.map((s) => replaced.get(s) ?? s)];
        capOwedSettlements();
    }
    // Write the journal to the queue's own storage key. The wallet wipe clears
    // the local store by enumerated key, so a key of its own would outlive the
    // wallet whose transactions the journal names.
    async function persistOwedSettlements() {
        if (queueStore.sealed || queueStore.dormant || !queueStore.loaded) return;
        if (typeof queueStore.storage?.saveSettlements !== 'function') return;
        try {
            await queueStore.storage.saveSettlements(queueStore.owed.map((s) => ({ ...s })));
        } catch (_e) {
            // Same tolerance the queue save takes: a storage failure never
            // blocks the route that recorded the write.
        }
    }
    // Record what the replay needs and nothing else: a journal record names a
    // PendingTx and the write to apply, never signed bytes, and never enters
    // `queuedBroadcasts`, so no route can list or broadcast one. Reveal records
    // rebuild their transaction bytes from the PendingTx during replay.
    function recordOwedSettlement(walletId, pendingTx, op, payload, options = {}) {
        const pendingTxIds = typeof pendingTx === 'string' ? [pendingTx] : pendingTxIdsOf(pendingTx);
        for (const pendingTxId of pendingTxIds) {
            recordOneOwedSettlement(walletId, pendingTxId, op, payload, options);
        }
    }
    function recordOneOwedSettlement(walletId, pendingTxId, op, payload, options) {
        if (!pendingTxId) return;
        if (hasSignedByteField(payload)) {
            console.warn('broadcast.queue: removed signed bytes from a settlement record');
        }
        const record = byteFreeSettlement({
            id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            ...(typeof walletId === 'string' && walletId ? { walletId } : {}),
            pendingTxId,
            op,
            ...(payload ? (op === 'reveal' ? { reveal: withoutSignedByteFields(payload) } : { patch: payload }) : {}),
            recordedAt: Date.now(),
        });
        // One record per PendingTx, folding this write onto the one already owed.
        const prior = queueStore.owed.find((s) => s.pendingTxId === pendingTxId);
        const folded = foldOwedSettlement(prior, record);
        if (folded === prior) return;
        queueStore.owed = queueStore.owed.filter((s) => s.pendingTxId !== pendingTxId);
        queueStore.owed.push(folded);
        capOwedSettlements();
        if (options.persist !== false) void persistOwedSettlements();
    }
    /**
     * Replay every owed write against an open vault. Each record is applied,
     * dropped because the PendingTx it names already left 'queued', or kept for
     * the next attempt while the vault stays unreachable. Never throws: the
     * routes that call it must not turn a settled broadcast into a route error.
     *
     * @param {any} vault
     */
    async function flushOwedSettlements(vault) {
        if (queueStore.owed.length === 0) return;
        try {
            // Track what this pass settled rather than what it kept: another
            // host sharing the journal can record a write while the awaits below
            // run, and replacing the journal with this pass's leftovers would drop it.
            /** @type {Set<object>} */
            const settled = new Set();
            for (const owed of [...queueStore.owed]) {
                let verdict;
                if (owed.op === 'reveal') {
                    verdict = await applyRevealPromotion(vault, owed.pendingTxId, owed.reveal);
                    // Without the reveal bytes nothing can be sent again, but a
                    // final status needs none and still settles the record.
                    if (verdict === 'no-reveal') verdict = isFinalOwedPatch(owed.patch) ? 'settled' : 'closed';
                    if (verdict === 'settled' && owed.patch) {
                        verdict = await applyPendingTxPatch(vault, owed.pendingTxId, owed.patch);
                    }
                    if (verdict === 'settled' && owed.discard === true) {
                        try {
                            await discardQueuedBroadcast({ vault, pendingTxId: owed.pendingTxId });
                        } catch (_e) {
                            verdict = 'unreachable';
                        }
                    }
                } else if (owed.op === 'discard') {
                    // Apply the patch a folded discard carries first, so the
                    // discard reads the commit-landed state it recorded.
                    if (owed.patch) verdict = await applyPendingTxPatch(vault, owed.pendingTxId, owed.patch);
                    if (verdict !== 'unreachable') {
                        // A record another drain or discard holds rejects as busy,
                        // so an overlapping flush keeps it: only a discard that
                        // finished, or found nothing left to discard, retires it.
                        try {
                            await discardQueuedBroadcast({ vault, pendingTxId: owed.pendingTxId });
                            verdict = 'settled';
                        } catch (_e) {
                            verdict = 'unreachable';
                        }
                    }
                } else {
                    verdict = await applyPendingTxPatch(vault, owed.pendingTxId, owed.patch);
                }
                if (verdict !== 'unreachable') settled.add(owed);
            }
            if (settled.size === 0) return;
            // A retire has to be backed by a write that reached disk: dropping a
            // journal record while disk still holds the PendingTx as 'queued'
            // leaves the landed transaction queued for good, netting its spend.
            // Vault rolls a refused autosave back and rethrows, so a refused
            // replay already reads as 'unreachable' above. This explicit save is
            // the gate for a vault opened with autoSave off, whose put and delete
            // change only memory, and a second check otherwise. If it fails,
            // nothing is retired and the journal survives for the next pass,
            // which is safe because replay repeats cleanly: the patch lane is
            // idempotent and the discard lane no-ops on a gone or terminal record.
            // A vault that exposes no save() retires on the replay verdict alone.
            if (typeof vault?.save === 'function') {
                try {
                    await vault.save();
                } catch (_e) {
                    return;
                }
            }
            queueStore.owed = queueStore.owed.filter((s) => !settled.has(s));
            await persistOwedSettlements();
        } catch (_e) {
            // A journal that cannot drain stays as it is for the next route.
        }
    }
    /**
     * Stop this host writing the queue key, for the life of the process.
     * The seal lands on the shared store, so it also stops every host a lock
     * already tore down that shares it; the shell then builds a fresh store.
     *
     * The wallet wipe removes `xchain.broadcastQueue` and then drops the host,
     * but dropping a reference cancels nothing: `pushQueueEntry` fires its
     * persist without a caller awaiting it, and the broadcast route persists
     * and journals AFTER a network round trip that can outlive the wipe by
     * seconds. Either continuation resolves against a storage adapter that
     * still holds the pre-wipe halves in memory and writes the pair back, so
     * the key reappears carrying the wiped wallet's `signedTxHex` entries and a
     * journal naming its PendingTxs - data the user was told was erased, under
     * a walletId no vault has, which no route can ever list or discard again.
     *
     * Three things are needed and none of them alone is enough: the flag stops
     * later writers, emptying the live state stops a route serving what the
     * wipe removed, and the adapter's `clear()` drops its cached halves so a
     * write already past the flag stores an empty envelope instead of the
     * entries. A write that is already inside the shell's set() cannot be
     * recalled by anything here; that residue is why this runs BEFORE the key
     * removal rather than after it.
     *
     * @returns {Promise<void>}
     */
    async function sealBroadcastQueue() {
        await sealBroadcastQueueStore(queueStore);
    }
    /**
     * Drop one wallet's half of the queue surface when that wallet is removed.
     *
     * `removeWallet` prunes the vault side, PendingTx rows included, but the
     * queue is keyed by walletId on its own storage key and no join reaches it.
     * The blob is rewritten from the live map, so the entry has to leave memory
     * before the persist, and the journal records naming that wallet go with it
     * because the PendingTxs they would replay against no longer exist.
     *
     * @param {string} walletId
     */
    async function pruneWalletFromQueue(walletId) {
        if (typeof walletId !== 'string' || !walletId) return;
        // Close the enqueue gate before any await, so a send still broadcasting cannot add an entry behind the prune.
        removedWallets.add(walletId);
        // Read first: the persist rewrites the whole blob from the live map, so
        // a prune over a map that never loaded would drop this wallet on disk
        // and leave every other wallet's entries to the fail-closed gate.
        await ensureQueueLoaded();
        // The read is still failing, or the store is dormant, so neither
        // persist below can write and the blob keeps this wallet; the
        // recovering load or the lease reload drops it instead.
        const unwritable = !queueStore.loaded || queueStore.dormant;
        // A loaded store records the removal too, before its save: a refused
        // save leaves the wallet in the blob, and only the ledger drops it on the next boot.
        const heldOnDisk = queueStore.storage && queuedBroadcasts.has(walletId);
        if ((unwritable || heldOnDisk) && !queueStore.sealed) queueStore.prunedWallets?.add(walletId);
        const hadEntries = queuedBroadcasts.delete(walletId);
        recoveredWallets.delete(walletId);
        reconciledWallets.delete(walletId);
        const owedBefore = queueStore.owed.length;
        queueStore.owed = queueStore.owed.filter((s) => s.walletId !== walletId);
        // A save that landed dropped the wallet and retired its ledger key, so the
        // live set forgets it too (a plain Set delete; the ledger is already clear).
        if (hadEntries && await persistQueue()) queueStore.prunedWallets?.delete(walletId);
        if (queueStore.owed.length !== owedBefore) await persistOwedSettlements();
    }
    function getQueue(walletId) {
        if (typeof walletId !== 'string' || !walletId) {
            throw new Error('broadcast.queue: walletId is required');
        }
        let q = queuedBroadcasts.get(walletId);
        if (!q) {
            q = [];
            queuedBroadcasts.set(walletId, q);
        }
        return q;
    }
    // One queue row may represent the same transaction signed under multiple
    // PendingTx records. Sibling links are derived only from primary ids the
    // live merge sees; queue storage and callers cannot nominate extra records.
    function pendingTxIdsOf(entry) {
        const ids = [];
        if (typeof entry?.pendingTxId === 'string' && entry.pendingTxId) ids.push(entry.pendingTxId);
        if (Array.isArray(entry?.siblingPendingTxIds)) {
            for (const id of entry.siblingPendingTxIds) {
                if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
            }
        }
        return ids;
    }
    function mergePendingTxIds(target, source) {
        const primary = target?.pendingTxId;
        const siblings = new Set(Array.isArray(target?.siblingPendingTxIds)
            ? target.siblingPendingTxIds.filter((id) => typeof id === 'string' && id && id !== primary)
            : []);
        const sourceId = source?.pendingTxId;
        if (typeof sourceId === 'string' && sourceId && sourceId !== primary) siblings.add(sourceId);
        if (siblings.size > 0) target.siblingPendingTxIds = [...siblings];
    }
    // Wallets whose durable records this process has already reconciled. The
    // scan reads four collections, and one pass per wallet per process covers
    // it: every later enqueue goes through `pushQueueEntry`.
    const recoveredWallets = new Set();
    function addressScopeKey(chain, network, address) {
        if (typeof chain !== 'string' || !chain
            || typeof network !== 'string' || !network
            || typeof address !== 'string' || !address) return null;
        return JSON.stringify([chain, network, address]);
    }
    /**
     * Scoped addresses this wallet spends from: its accounts' addresses plus the
     * imported keys the wallet record links, which carry `accountId: null` and
     * are therefore missed by the account walk alone (§11.3.3). Same join
     * `removeWallet` applies when it decides which PendingTx rows die with the
     * wallet. Throws rather than narrowing when a collection is unreadable, so
     * the caller can refuse instead of attributing records by a partial answer.
     *
     * @param {any} vault
     * @param {string} walletId
     * @returns {Promise<Set<string>>}
     */
    async function ownedAddressesFor(vault, walletId) {
        const accounts = await vault.accounts.findBy('walletId', walletId);
        const accountIds = new Set(
            (Array.isArray(accounts) ? accounts : []).map((a) => a?.id).filter(Boolean),
        );
        // This injected resolver must reject unreadable wallet records. A
        // narrowed set would let the restore latch a partial inventory.
        const importedIds = await importedAddressIdsFor(vault, walletId);
        const all = await vault.addresses.list();
        /** @type {Set<string>} */
        const owned = new Set();
        for (const addr of Array.isArray(all) ? all : []) {
            const scope = addressScopeKey(addr?.chain, addr?.network, addr?.address);
            if (!scope) continue;
            const belongs = addr.accountId != null
                ? accountIds.has(addr.accountId)
                : importedIds.has(addr.id);
            if (belongs) {
                owned.add(scope);
            }
        }
        return owned;
    }
    /**
     * Rebuild queue entries from the durable half for signed transactions the
     * local store no longer holds. The two halves are not equally durable: the
     * signing flow writes the PendingTx as 'queued' into the vault and only
     * then asks this host to queue the bytes, and the queue's own blob is
     * best-effort (a quota refusal, a private window, or a shell with no
     * storage API at all leaves it empty while the vault keeps the record).
     * Nothing else reads a 'queued' record, so without this the signed bytes
     * are unreachable from every surface the user has.
     *
     * It runs while the blob is unreadable too, which is when the blob is worth
     * least. Nothing is written back in that window (persistQueue stays gated
     * on `queueStore.loaded`); the merge collapses a rebuilt entry into its blob twin
     * by `pendingTxId` once the read recovers. The settlement journal is unread
     * in that window as well, so a record it owes a write to can come back
     * until the read recovers, the replay lands, and the reconcile drops it.
     *
     * TWO STATUSES COME BACK, AND THEY COME BACK DIFFERENTLY LABELLED.
     * 'queued' is the record as the signing flow left it: signed, never sent.
     * 'broadcasting' is the claim the broadcast route stamps before the bytes
     * go out, so a worker that dies inside that network call leaves the record
     * at that status for good. Nothing else reads a 'broadcasting' record
     * either, because the History surfaces skip a PendingTx with no txid and
     * the signing flow leaves txid null until a broadcast answers, so excluding
     * it here is what makes those signed bytes unreachable from every surface
     * the user has. An entry rebuilt from one carries `resumedClaim`, which the
     * banner reads to say the attempt was interrupted and may already have been
     * sent.
     *
     * RE-OFFERING A RESUMED CLAIM IS SAFE BECAUSE THE BYTES ARE IDENTICAL.
     * A re-send carries the same txid, so a node that already holds the
     * transaction answers "already known" instead of accepting a second spend,
     * and the broadcast route reads that answer as delivery rather than as
     * death. The genuinely unsafe action is composing FRESH bytes for an
     * attempt that may have landed, which is why a resumed row offers a re-send
     * and never a re-compose. The settlement journal cannot stand in for this
     * judgement: it rides the same `xchain.broadcastQueue` key the queue
     * snapshot does, so it is gone in exactly the failure this read serves.
     *
     * Four conditions bound what comes back, and each is a refusal:
     *   - the record's chain, network and `fromAddress` belong to THIS wallet. An unreadable
     *     table or an empty address set restores nothing rather than guessing,
     *     because a wrong join would list one wallet's signed bytes under
     *     another.
     *   - no live queue entry names it. Every host a shell builds shares one
     *     queue store, so a broadcast genuinely in flight, even on a host a
     *     lock tore down, is held in that store's map; the records this read
     *     can reach are exactly the ones no live call owns.
     *   - no owed settlement names it. A journaled write belongs to an entry
     *     whose broadcast or discard already happened.
     *   - a 'broadcasting' record was created before this store was built.
     *     submitAction holds its record at 'broadcasting' across the commit
     *     broadcast and the broadcast of its already-signed reveal or P2SH
     *     phase 2, and tx.replace and broadcast.signedTx hold theirs
     *     across the network call, with no queue entry naming any of them. A
     *     record this process created is therefore a live call's, or one the
     *     map or journal already holds; one a dead process left behind predates
     *     the next store and comes back on that boot. An unparseable createdAt
     *     keeps the record restorable.
     * The second and third are sampled before the vault reads as well as after, and an
     * id held at either moment is skipped. A route drops its entry only after
     * the record is terminal or journaled, and the journal drops a record only
     * once its write lands, so a record read stale mid-scan is still named by
     * the first sample.
     *
     * @param {any} vault
     * @param {any} chainRegistry
     * @param {string} walletId
     */
    async function restoreQueueFromVault(vault, chainRegistry, walletId) {
        if (recoveredWallets.has(walletId)) return;
        const heldBeforeReads = heldPendingTxIds(walletId);
        let owned;
        let queued;
        let claimed = [];
        let claimScanOk = true;
        try {
            owned = await ownedAddressesFor(vault, walletId);
            if (owned.size === 0) return;
            queued = await vault.pendingTxs.findBy('status', 'queued');
        } catch (_e) {
            // A vault that cannot answer leaves the reconcile un-latched, so
            // the next list retries it against an open one.
            return;
        }
        try {
            claimed = await vault.pendingTxs.findBy('status', 'broadcasting');
        } catch (_e) {
            // The interrupted-claim half is additive. A vault that answers the
            // 'queued' read and refuses this one still gets its never-sent
            // records back rather than losing both halves to one refusal. Keep
            // recovery un-latched so a later call retries this half; queued
            // entries restored now are held by id and skipped on that retry.
            claimed = [];
            claimScanOk = false;
        }
        // Removal can land during either vault read. Do not recreate its live
        // queue after the prune has completed.
        if (isWalletRemoved(walletId)) return;
        if (claimScanOk) recoveredWallets.add(walletId);
        const candidates = [
            ...(Array.isArray(queued) ? queued.map((record) => ({ record, resumedClaim: false })) : []),
            ...(Array.isArray(claimed) ? claimed.map((record) => ({ record, resumedClaim: true })) : []),
        ];
        if (candidates.length === 0) return;
        const held = heldPendingTxIds(walletId);
        for (const id of heldBeforeReads) held.add(id);
        const restorable = candidates
            .filter(({ record: r, resumedClaim }) => r
                && typeof r.txHex === 'string' && r.txHex
                && typeof r.id === 'string' && !held.has(r.id)
                && owned.has(addressScopeKey(r.chain, r.network, r.fromAddress))
                && !(resumedClaim && createdInThisProcess(r)))
            .sort((a, b) => String(a.record.createdAt || '').localeCompare(String(b.record.createdAt || '')));
        for (const { record, resumedClaim } of restorable) {
            // Entries name a registry chain id; records name coin plus network.
            // A record whose chain this build cannot resolve has no SDK to
            // broadcast through, so listing it would only offer a button that
            // throws.
            const chainId = chainRegistry?.chainIdFor?.(record.chain, record.network);
            if (typeof chainId !== 'string' || !chainId) continue;
            held.add(record.id);
            pushQueueEntry(walletId, {
                chainId,
                signedTxHex: record.txHex,
                summary: record.actionSummary,
                signedAt: Date.parse(record.createdAt) || Date.now(),
                txid: record.txid,
                pendingTxId: record.id,
                soldNames: soldNames(record.params),
                ...(resumedClaim ? { resumedClaim: true } : {}),
                // An interrupted send never got its answer, whatever the record says.
                broadcastUnanswered: resumedClaim || record.broadcastUnanswered,
                ...commitLandedFields(record),
                // A two-phase record checkpointed before its commit went out
                // comes back with its reveal, so the resume sends both.
                ...queuedRevealFields(record),
                // A fee-bump replacement names the original it evicts on its record.
                ...(typeof record.rbfReplacesPendingTxId === 'string' && record.rbfReplacesPendingTxId
                    ? { rbfReplacesPendingTxId: record.rbfReplacesPendingTxId }
                    : {}),
                // New queued records carry the compose-time verdict. Older
                // records have none and still settle only the claim they hold.
                adsCommit: cleanAdsCommit(record.adsCommit),
            });
        }
    }
    // Whether a record was created after this store was built or last took its lease (a store with no boot stamp claims none).
    function createdInThisProcess(record) {
        const created = Date.parse(record.createdAt);
        return Number.isFinite(queueStore.bootedAt) && Number.isFinite(created)
            && created > queueStore.bootedAt;
    }
    // PendingTx ids a live queue entry or an owed settlement names right now.
    function heldPendingTxIds(walletId) {
        const live = queuedBroadcasts.get(walletId) ?? [];
        const held = new Set(live.flatMap(pendingTxIdsOf));
        for (const owed of queueStore.owed) held.add(owed.pendingTxId);
        return held;
    }
    // When each entry's txid was last looked up, so a list that polls faster than
    // the tracker refreshes asks once per refresh. Empty on every new host.
    /** @type {Map<string, number>} */
    const lookedUpAt = new Map();
    /** Claim one lookup for an entry, or refuse when its last one is too recent. */
    function lookupDue(walletId, id) {
        const key = `${walletId}:${id}`;
        const last = lookedUpAt.get(key);
        const now = Date.now();
        if (last !== undefined && now >= last && now - last < LANDED_LOOKUP_INTERVAL_MS) return false;
        lookedUpAt.set(key, now);
        return true;
    }
    /**
     * Ids of the entries whose transaction a block already carries. Only a
     * positive answer counts: a lookup that fails or finds nothing keeps the
     * entry. A two-phase entry is never judged, since its txid is the commit
     * and the reveal it carries may still be unsent.
     *
     * @param {string} walletId
     * @param {any[]} entries
     * @param {{ get: (chainId: string) => any } | undefined} sdkRegistry
     * @returns {Promise<Set<string>>}
     */
    async function entriesOnChain(walletId, entries, sdkRegistry) {
        /** @type {Set<string>} */
        const known = new Set();
        if (entries.length === 0 || typeof sdkRegistry?.get !== 'function') return known;
        /** @type {Map<string, Array<{ id: string, txid: string }>>} */
        const byChain = new Map();
        for (const entry of entries) {
            if (!entry || typeof entry.id !== 'string' || typeof entry.chainId !== 'string') continue;
            if (typeof entry.revealTxHex === 'string' && entry.revealTxHex) continue;
            let txid = typeof entry.txid === 'string' ? entry.txid.trim().toLowerCase() : '';
            if (!txid && typeof entry.signedTxHex === 'string' && entry.signedTxHex) {
                try { txid = rawTxid(entry.signedTxHex); } catch { txid = ''; }
            }
            if (!/^[0-9a-f]{64}$/.test(txid)) continue;
            const list = byChain.get(entry.chainId) ?? [];
            list.push({ id: entry.id, txid });
            lookupDue(walletId, entry.id);
            byChain.set(entry.chainId, list);
        }
        for (const [chainId, list] of byChain) {
            let found;
            try {
                found = await probeTxInclusion({ sdk: sdkRegistry.get(chainId), txids: list.map((x) => x.txid) });
            } catch {
                continue;
            }
            for (const x of list) if (found.has(x.txid)) known.add(x.id);
        }
        return known;
    }
    // Wallets whose rehydrated entries this process has already judged against
    // the durable half. Left un-latched when the vault could not answer, so the
    // next list retries against an open one.
    const reconciledWallets = new Set();
    /**
     * The inverse of `restoreQueueFromVault`: drop rehydrated entries the
     * durable half says are already retired.
     *
     * `persistQueue` is best effort and swallows a refused write, so a discard,
     * a permanent failure, or a landed broadcast can retire the record while the
     * blob keeps the entry. The next boot merges that stale blob back in and
     * offers the retired transaction for another broadcast. The comment above
     * `mergeQueueSnapshot` covers only resurrection WITHIN one process; this is
     * the cross-boot case it does not reach.
     *
     * Two refusals bound what is dropped, both of them conservative:
     *   - only an entry that names a `pendingTxId` is judged at all. A renderer
     *     enqueue (the PSBT lane) has no durable half, so nothing here can say
     *     anything about it and it stays; those entries still depend on the
     *     best-effort blob alone.
     *   - a read the vault refuses keeps the entry and leaves the wallet
     *     un-latched. An unreachable vault is not evidence of retirement, and
     *     deleting a live entry destroys signed bytes and the fee they carry.
     *
     * Dropping costs the user nothing a refusal would not: 'queued' and
     * 'broadcasting' are the only statuses either lane will broadcast (core's
     * drain and `applyPendingTxPatch` agree on that), so an entry whose record
     * is missing or terminal can no longer be sent by any route and listing it
     * only offers a button that throws.
     *
     * A kept entry whose record reads 'broadcasting' gets `resumedClaim` when
     * no live call holds its `${walletId}:${id}` claim. The broadcast route
     * stamps that status before the network call and saves nothing to the
     * blob in between, so a worker that dies inside the call reloads the entry
     * unlabelled, and `restoreQueueFromVault` never reaches it because the
     * entry already names the record. Without the label the banner offers a
     * plain send and never warns that the bytes may have landed. The label is
     * never cleared here: a record back at 'queued' after a resumed retry may
     * still describe an attempt that landed.
     *
     * An entry that names no PendingTx (a raw signed transaction the renderer
     * queued) has no durable half to judge it, so its own txid is asked of the
     * chain instead: one a block already carries was sent, and its removal is
     * what a refused save lost. It leaves the queue rather than coming back as
     * unsent and offering a second send.
     *
     * @param {any} vault
     * @param {string} walletId
     * @param {{ get: (chainId: string) => any }} [sdkRegistry]
     */
    async function reconcileRestoredEntries(vault, walletId, sdkRegistry) {
        if (!queueStore.loaded || reconciledWallets.has(walletId)) return;
        // A vault with no pendingTxs collection cannot answer, and an absent
        // reader must read as "cannot judge", never as "no record exists".
        if (typeof vault?.pendingTxs?.get !== 'function') return;
        const live = getQueue(walletId);
        const owning = live.filter((e) => typeof e?.pendingTxId === 'string' && e.pendingTxId);
        /** @type {Set<string>} */
        const retired = new Set();
        let relabelled = false;
        for (const entry of owning) {
            let record;
            try {
                record = await vault?.pendingTxs?.get(entry.pendingTxId);
            } catch (_e) {
                // Un-latched: the next list judges this wallet against a vault
                // that can answer.
                return;
            }
            if (!record) {
                retired.add(entry.id);
                continue;
            }
            if (record.status !== 'queued' && record.status !== 'broadcasting') {
                retired.add(entry.id);
                continue;
            }
            if (syncEntryToCommitLandedRecord(entry, record)) relabelled = true;
            if (syncEntryToQueuedRevealRecord(entry, record)) relabelled = true;
            if (record.broadcastUnanswered === true && mergeUnanswered(entry, true)) relabelled = true;
            // Sampled after the read: a broadcast that took the claim during it holds the record legitimately.
            if (record.status === 'broadcasting' && entry.resumedClaim !== true
                && !queueStore.inFlight?.has(`${walletId}:${entry.id}`)) {
                entry.resumedClaim = true;
                relabelled = true;
            }
        }
        const unowned = live.filter((e) => !(typeof e?.pendingTxId === 'string' && e.pendingTxId));
        for (const id of await entriesOnChain(walletId, unowned, sdkRegistry)) retired.add(id);
        reconciledWallets.add(walletId);
        if (retired.size === 0 && !relabelled) return;
        for (let i = live.length - 1; i >= 0; i -= 1) {
            if (retired.has(live[i].id)) live.splice(i, 1);
        }
        await persistQueue();
    }
    /**
     * The `onBroadcastFailure` hook every signing action route hands its flow:
     * signed bytes whose broadcast failed transiently join the queue now,
     * beside the PendingTx submitAction stamped 'queued', rather than only
     * after the next worker restart rebuilds them without their ADS verdict.
     * Awaits the rehydrate first so a push racing a worker restart cannot
     * orphan the persisted entries, and awaits the save after the push so the
     * entry's ADS verdict, which no PendingTx record carries, is on disk
     * before submitAction re-throws.
     *
     * @param {string | undefined} walletId
     * @returns {((entry: any) => Promise<boolean>) | undefined}
     */
    function enqueueOnBroadcastFailure(walletId) {
        if (typeof walletId !== 'string' || !walletId) return undefined;
        return async (entry) => (await enqueueSignedBroadcast(walletId, entry)).persisted;
    }
    /**
     * Whether `pruneWalletFromQueue` has run for this wallet in this process.
     * A caller that awaits anything between its own checks and a push re-asks
     * this immediately before the push, so a removal that landed meanwhile is
     * seen.
     *
     * @param {string} walletId
     * @returns {boolean}
     */
    function isWalletRemoved(walletId) {
        return removedWallets.has(walletId);
    }
    /**
     * Add one signed transaction to the live queue and wait for its durable
     * snapshot. Direct broadcasters use the returned entry to report the
     * handoff without duplicating the queue's rehydrate and twin rules.
     *
     * @param {string} walletId
     * @param {any} entry
     * @returns {Promise<{ entry: import('./broadcastQueueStorage.js').QueueEntry | null, persisted: boolean }>}
     */
    async function enqueueSignedBroadcast(walletId, entry) {
        // Refuse a removed wallet: no route lists its queue, so the entry would never be sent or discarded.
        if (isWalletRemoved(walletId)) return { entry: null, persisted: false };
        await ensureQueueLoaded();
        // A removal can finish while a load or its repair save is pending.
        // Check before liveTwinOf, which creates the wallet's map entry.
        if (isWalletRemoved(walletId)) return { entry: null, persisted: false };
        // A first list in the gap after the 'queued' stamp may have rebuilt
        // these bytes already; give that entry the verdict instead of a twin.
        const twin = liveTwinOf(walletId, entry);
        if (twin) adoptSnapshotVerdict(twin, entry);
        const stored = twin ?? pushQueueEntry(walletId, entry);
        return { entry: stored, persisted: await persistQueue() };
    }
    // The live entry that already holds this transaction: same chain and the
    // same txid, or the same signed bytes where an entry names no txid.
    function liveEntryForTx(walletId, entry) {
        const txid = typeof entry?.txid === 'string' ? entry.txid : '';
        const hex = typeof entry?.signedTxHex === 'string' ? entry.signedTxHex : '';
        if (!txid && !hex) return null;
        return getQueue(walletId).find((e) => e.chainId === entry.chainId
            && ((txid && e.txid === txid) || (hex && e.signedTxHex === hex))) ?? null;
    }
    // Find the live entry for the same PendingTx and the same signed bytes.
    function liveTwinOf(walletId, entry) {
        const pendingTxId = entry?.pendingTxId;
        if (typeof pendingTxId !== 'string' || !pendingTxId) return null;
        return getQueue(walletId).find(
            (e) => e.pendingTxId === pendingTxId && e.signedTxHex === entry.signedTxHex,
        ) ?? null;
    }
    /**
     * Push a signed-but-unbroadcast tx onto the per-walletId queue.
     * Cluster G FOLLOWUP 1: used both by the action.* handlers' auto-
     * enqueue path (when `submitAction` reports a `BroadcastFailedError`)
     * and by the renderer's `enqueueBroadcastRequest` shim for callers
     * that want to enqueue directly (e.g. PsbtSignForm's broadcast leg).
     *
     * The entry submitAction hands over also names the PendingTx record it
     * stamped 'queued' (`pendingTxId`) and the ADS verdict the signed bytes
     * carry (`adsCommit`); both ride on the stored record so the broadcast
     * and discard routes can settle the durable half and book the donation
     * once the bytes actually land. Renderer enqueues name no PendingTx and
     * carry an accrue-only verdict keyed by their txid.
     *
     * @param {string} walletId
     * `resumedClaim` marks an entry rebuilt from a record the broadcast route
     * had already claimed, so the banner can say the attempt was interrupted
     * and the broadcast route can read an "already known" reply as delivery.
     * `broadcastUnanswered` says whether an attempt to send these bytes ended
     * without an answer; an entry without it counts as unanswered.
     * `rbfReplacesPendingTxId` names the original a queued fee-bump replacement
     * evicts, so the broadcast route retires it once the replacement lands.
     *
     * `revealTxHex` is the signed reveal of a two-phase action whose commit is
     * `signedTxHex`: the broadcast route sends the commit and then the reveal.
     *
     * @param {{ chainId: string, signedTxHex: string, summary?: string, signedAt?: number, txid?: string, pendingTxId?: string | null, siblingPendingTxIds?: string[], soldNames?: string[], resumedClaim?: boolean, broadcastUnanswered?: boolean, rbfReplacesPendingTxId?: string, commitLanded?: true, commitTxid?: string | null, revealTxHex?: string, revealTxid?: string, adsCommit?: { chainId: string, donationIncluded: boolean, donatedFiat?: string, currency?: string, mainnet?: boolean, reservationId?: string } | null }} entry
     * @returns {import('./broadcastQueueStorage.js').QueueEntry}
     */
    function pushQueueEntry(walletId, entry) {
        // The same payment signed again after an ambiguous broadcast carries the
        // same bytes, so the same txid, under a new PendingTx. One transaction
        // is one row: the first entry keeps the slot and takes the verdict.
        const sameTx = liveEntryForTx(walletId, entry);
        if (sameTx) {
            adoptSnapshotVerdict(sameTx, entry);
            mergePendingTxIds(sameTx, entry);
            return sameTx;
        }
        const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const adsCommit = cleanAdsCommit(entry.adsCommit);
        const stored = {
            id,
            chainId: entry.chainId,
            signedTxHex: entry.signedTxHex,
            summary: typeof entry.summary === 'string' && entry.summary
                ? entry.summary
                : `Broadcast pending on ${entry.chainId}`,
            signedAt: typeof entry.signedAt === 'number' ? entry.signedAt : Date.now(),
            ...(entry.txid ? { txid: entry.txid } : {}),
            ...(typeof entry.pendingTxId === 'string' && entry.pendingTxId
                ? { pendingTxId: entry.pendingTxId }
                : {}),
            ...(Array.isArray(entry.soldNames) && entry.soldNames.length > 0
                ? { soldNames: entry.soldNames.filter(Boolean).map((name) => String(name).toUpperCase()) }
                : {}),
            ...(entry.resumedClaim === true ? { resumedClaim: true } : {}),
            ...(typeof entry.broadcastUnanswered === 'boolean' ? { broadcastUnanswered: entry.broadcastUnanswered } : {}),
            ...(typeof entry.rbfReplacesPendingTxId === 'string' && entry.rbfReplacesPendingTxId
                ? { rbfReplacesPendingTxId: entry.rbfReplacesPendingTxId }
                : {}),
            ...commitLandedFields(entry),
            ...queuedRevealFields(entry),
            ...(adsCommit ? { adsCommit } : {}),
        };
        getQueue(walletId).push(stored);
        // Start a background save for the vault rebuild, which pushes in a loop.
        // Callers that need the entry on disk (the onBroadcastFailure hook and
        // the renderer enqueue route) await their own persistQueue() after this.
        void persistQueue();
        return stored;
    }
    /**
     * Settle the PendingTx half of a queued broadcast once the host queue has
     * settled its own. submitAction stamps its record 'queued' and names it on
     * the entry as `pendingTxId`; the two surfaces otherwise never reconcile,
     * and a record left 'queued' after the bytes landed keeps netting the spend
     * out of the balance, never subscribes for its confirmation, and stays
     * eligible for a re-broadcast the node would reject as already known.
     * Only a record the queue still owns is written (the same precondition
     * core's drain and discard apply), and a missing record or a locked vault
     * never turns a settled broadcast into a route error. Renderer enqueues
     * carry no id.
     *
     * The four outcomes are kept apart because each owes the caller something
     * different: 'settled' wrote the record, 'unowned' means the entry names no
     * record at all (a renderer enqueue has no durable half to settle),
     * 'closed' means the entry DOES name a record and that record is gone or
     * already terminal, and 'unreachable' means the vault refused the read or
     * the write and the caller journals it.
     *
     * 'unowned' and 'closed' were one verdict until the broadcast route needed
     * to tell them apart: 'closed' is evidence these bytes were retired and
     * must not go out, while 'unowned' says nothing about them and has to stay
     * broadcastable. Collapsing the two would make every PSBT-lane broadcast
     * fail permanently.
     *
     * @param {any} vault
     * @param {{ pendingTxId?: string, siblingPendingTxIds?: string[] }} entry
     * @param {object} patch
     * @returns {Promise<'settled' | 'unowned' | 'closed' | 'unreachable'>}
     */
    async function settleQueuedPendingTx(vault, entry, patch) {
        const pendingTxIds = pendingTxIdsOf(entry);
        if (pendingTxIds.length === 0) return 'unowned';
        const verdicts = [];
        for (const pendingTxId of pendingTxIds) {
            verdicts.push(await applyPendingTxPatch(vault, pendingTxId, patch));
        }
        if (verdicts.includes('unreachable')) return 'unreachable';
        if (verdicts.includes('settled')) return 'settled';
        return 'closed';
    }
    /**
     * Bring one live entry up to the phase its durable record holds, reading the
     * record itself. The broadcast route runs this before it verifies and sends the
     * entry's bytes, since a window can reach the send without a list having
     * reconciled the restored queue first. A record the vault cannot answer for
     * leaves the entry as it is.
     *
     * @param {any} vault
     * @param {any} entry
     * @returns {Promise<boolean | null>} whether the entry changed, or null when the record could not be read
     */
    async function syncEntryToDurableRecord(vault, entry) {
        if (typeof entry?.pendingTxId !== 'string' || !entry.pendingTxId) return false;
        if (typeof vault?.pendingTxs?.get !== 'function') return false;
        let record;
        try {
            record = await vault.pendingTxs.get(entry.pendingTxId);
        } catch (_e) {
            return null;
        }
        const advanced = syncEntryToCommitLandedRecord(entry, record);
        const restored = syncEntryToQueuedRevealRecord(entry, record);
        // A record still claimed here belongs to a send that was cut off mid-call.
        const unanswered = record?.broadcastUnanswered === true || record?.status === 'broadcasting';
        return (unanswered && mergeUnanswered(entry, true)) || advanced || restored;
    }
    /**
     * Apply one patch to a PendingTx the queue still owns, reporting which of
     * the three outcomes above happened.
     *
     * Two statuses are writable. 'queued' is the record as the signing flow
     * left it; 'broadcasting' is the claim the broadcast route stamps before
     * the bytes go out, the same transition core's drain writes at the same
     * point. Every other status is terminal and belongs to whatever moved the
     * record there.
     *
     * @param {any} vault
     * @param {string} pendingTxId
     * @param {object} patch
     * @returns {Promise<'settled' | 'closed' | 'unreachable'>}
     */
    async function applyPendingTxPatch(vault, pendingTxId, patch) {
        let verdict = 'closed';
        try {
            await vault?.pendingTxs?.update(pendingTxId, (existing) => {
                if (!existing) return null;
                if (existing.status !== 'queued' && existing.status !== 'broadcasting') return null;
                verdict = 'settled';
                // The network holds a landed commit's spend, so a refusal never
                // retires its record as failed.
                return patch?.status === 'failed' && existing.commitLanded === true
                    ? {
                        ...existing,
                        ...patch,
                        status: 'broadcast',
                        broadcastAt: existing.broadcastAt ?? new Date().toISOString(),
                        txid: existing.commitTxid ?? existing.txid ?? null,
                    }
                    : { ...existing, ...patch };
            });
        } catch (_e) {
            return 'unreachable';
        }
        return verdict;
    }
    /** Promote a two-phase record from its commit to the reveal already held in the vault. */
    async function applyRevealPromotion(vault, pendingTxId, reveal) {
        let verdict = 'closed';
        try {
            await vault?.pendingTxs?.update(pendingTxId, (existing) => {
                if (!existing) return null;
                if (existing.status !== 'queued' && existing.status !== 'broadcasting') return null;
                if (existing.commitLanded === true) {
                    verdict = 'settled';
                    return null;
                }
                const revealTxid = typeof existing.revealTxid === 'string' && existing.revealTxid
                    ? existing.revealTxid
                    : null;
                const expectedTxid = typeof reveal?.txid === 'string' && reveal.txid ? reveal.txid : null;
                if (typeof existing.revealTxHex !== 'string' || !existing.revealTxHex) {
                    verdict = 'no-reveal';
                    return null;
                }
                if (expectedTxid && revealTxid && expectedTxid !== revealTxid) return null;
                verdict = 'settled';
                return {
                    ...existing,
                    status: 'broadcasting',
                    txHex: existing.revealTxHex,
                    txid: expectedTxid ?? revealTxid ?? null,
                    commitLanded: true,
                    commitTxid: reveal?.commitTxid ?? existing.commitTxid ?? null,
                    error: null,
                };
            });
        } catch (_e) {
            return 'unreachable';
        }
        return verdict;
    }
    return {
        ensureQueueLoaded,
        persistQueue,
        persistQueueAndSettlements,
        persistOwedSettlements,
        recordOwedSettlement,
        flushOwedSettlements,
        sealBroadcastQueue,
        pruneWalletFromQueue,
        getQueue,
        restoreQueueFromVault,
        reconcileRestoredEntries,
        syncEntryToDurableRecord,
        lookupDue,
        enqueueOnBroadcastFailure,
        enqueueSignedBroadcast,
        isWalletRemoved,
        pushQueueEntry,
        pendingTxIdsOf,
        settleQueuedPendingTx,
        applyPendingTxPatch,
    };
}
