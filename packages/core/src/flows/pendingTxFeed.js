// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The wallet's own in-flight sends, read for display (§28.4 / M2.1).
//
// PendingTx records live host-side in the vault and, until now, only ever
// left it through the queued-broadcast lane (`listQueuedBroadcasts`, which
// deliberately sees only `status: 'queued'`: transactions we have NOT sent).
// History needs the opposite set, the ones we HAVE sent and are waiting on,
// because for the first ~85s after a broadcast our own record is the only
// thing on earth that knows the transaction exists: the decoder polls its
// node every 60s, so no mempool row and no WS event can have arrived yet.
//
// What crosses the messaging boundary is a projection, never the record.
// A PendingTx carries `psbtHex` / `txHex`, which are large and are transaction
// material the renderer has no use for; History wants identity, status and
// timing.

import {
    isChainConfirmedRecord,
    isFailedPendingStatus,
    isLivePendingStatus,
} from '../shared/utils/pendingHistory.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import { awaitsRevealOfMinedCommit } from './twoPartConfirmation.js';
import {
    holdsUnsentReveal,
    keptWhenRemoved,
    isExpiredConfirmedPendingTx,
    isPrunableConfirmedPendingTx,
} from '../schemas/pendingTx.js';

/**
 * @typedef {Object} PendingTxSummary
 * @property {string} id
 * @property {string} chain
 * @property {string} network
 * @property {string} fromAddress
 * @property {string | null} toAddress
 * @property {string} action
 * @property {string} actionSummary
 * @property {string | null} txid
 * @property {string} status
 * @property {string} createdAt
 * @property {string | null} broadcastAt
 * @property {string | null} mempoolSeenAt   M2.2; absent on a v2 record
 * @property {string | null} rbfReplacement
 * @property {boolean | null} rbf   whether the send signalled replaceability; null when unrecorded
 * @property {boolean} hasStoredPlan   whether RBF can safely reproduce this transaction shape
 * @property {boolean} hasWalletChange   whether a wallet-owned output remains available for CPFP
 * @property {string | null} tick
 * @property {string | null} amount
 * @property {boolean} networkSeenNow   the chain's UTXO set held this transaction
 *   at the moment of THIS read. A native send has no mempool row for
 *   History to refresh its sighting from, so the read carries the sighting.
 * @property {boolean} chainConfirmed   this wallet proved a block carries the
 *   transaction; the record is `indexed` with no explorer row to replace it
 * @property {number | null} confirmedBlockIndex   that block, when the proof named it
 * @property {string | null} confirmedAt
 * @property {string | null} error   why a `failed` record failed, verbatim from the record
 * @property {string | null} updatedAt   the record's last write; a failed record's
 *   failure time, since nothing writes it after that
 */

/**
 * @param {object} record
 * @param {boolean} networkSeenNow
 * @returns {PendingTxSummary}
 */
function summarize(record, networkSeenNow, replacedElsewhere, cpfpEligible) {
    const block = Number(record.confirmedBlockIndex);
    const carrier = String(record.carrier || '').toUpperCase();
    const pairCarrier = ['P2SH', 'P2WSH', 'TAPROOT'].includes(carrier);
    const unresolvedPair = !carrier && Boolean(
        record.revealTxHex || record.revealTxid || record.commitTxid
        || record.commitPsbtHex || record.revealPsbtHex,
    );
    const pairPlan = typeof record.commitPsbtHex === 'string' && record.commitPsbtHex
        && typeof record.revealPsbtHex === 'string' && record.revealPsbtHex
        && typeof record.commitTxid === 'string' && record.commitTxid;
    // Offer no fee bump for a commit a block already holds.
    const commitMined = awaitsRevealOfMinedCommit(record);
    return {
        id: String(record.id),
        chain: String(record.chain),
        network: String(record.network),
        fromAddress: String(record.fromAddress),
        toAddress: record.toAddress == null ? null : String(record.toAddress),
        action: String(record.action || ''),
        actionSummary: String(record.actionSummary || ''),
        txid: record.txid == null ? null : String(record.txid),
        status: String(record.status || ''),
        error: record.error == null ? null : String(record.error),
        createdAt: String(record.createdAt || ''),
        updatedAt: record.updatedAt == null ? null : String(record.updatedAt),
        broadcastAt: record.broadcastAt == null ? null : String(record.broadcastAt),
        mempoolSeenAt: record.mempoolSeenAt == null ? null : String(record.mempoolSeenAt),
        rbfReplacement: record.rbfReplacement == null ? null : String(record.rbfReplacement),
        rbf: typeof record.rbf === 'boolean' ? record.rbf : null,
        hasStoredPlan: !commitMined && Boolean(record.psbtHex) && !unresolvedPair && (!pairCarrier || pairPlan),
        hasWalletChange: !commitMined && cpfpEligible === true,
        tick: record.tick == null ? null : String(record.tick),
        amount: record.amount == null ? null : String(record.amount),
        networkSeenNow: networkSeenNow === true,
        replacedElsewhere: replacedElsewhere === true,
        chainConfirmed: record.chainConfirmed === true,
        confirmedBlockIndex: Number.isInteger(block) && block > 0 ? block : null,
        confirmedAt: record.confirmedAt == null ? null : String(record.confirmedAt),
    };
}

/**
 * Tell whether a confirmed record is a plain coin send, which no explorer row ever
 * replaces, whichever read confirmed it.
 */
function isConfirmedCoinSend(record, descriptor) {
    return record.status === 'indexed' && Boolean(descriptor?.coin)
        && String(record.tick || '').trim().toUpperCase() === tickerForCoin(descriptor.coin);
}

/**
 * @typedef {Object} LivePendingTxsOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {import('../registry/index.js').ChainRegistry} [chainRegistry]
 * @property {string} chainId
 * @property {string} [address]   restrict to sends FROM this address
 * @property {Set<string>} [seenNow]   lowercased txids the chain's UTXO set
 *   held at this read (from `reconcileNativePendingTxs`); marks the summary
 * @property {Set<string>} [replaced]  lowercased txids whose coins another
 *   transaction spent at this read (from `reconcileNativePendingTxs`)
 */

/**
 * In-flight sends for one chain (optionally one address), as summaries.
 *
 * "In flight" is `broadcasting` / `broadcast` / `rbf-replaced`: on the
 * network, not yet confirmed. `indexed` is excluded because by then the
 * explorer's confirmed entry is the better record of the same transaction,
 * except for a record the wallet itself proved into a block
 * (`chainConfirmed`) and a plain coin send: no explorer entry exists for
 * those, so each is listed as the confirmed row it is.
 *
 * `failed` is listed too, txid or not. It never reached the network, which
 * is exactly why the user needs to see it: no explorer row will ever say
 * the send did not happen, and a send that died in compose or signing has
 * no txid at all. A tester asked for failed sends after a re-import wiped
 * their vault; that wipe is not recoverable, but a failure with the vault
 * intact was just as invisible without this.
 *
 * A record whose chain the registry cannot resolve is matched on `chain`
 * alone, the same fallback `listQueuedBroadcasts` uses, so a custom chain
 * without a descriptor still shows its pending sends.
 *
 * @param {LivePendingTxsOpts} params
 * @returns {Promise<PendingTxSummary[]>}
 */
export async function livePendingTxs({ vault, chainRegistry, chainId, address, seenNow, replaced, cpfpEligible }) {
    if (!vault) throw new Error('livePendingTxs: vault is required');
    if (!chainId) throw new Error('livePendingTxs: chainId is required');
    const all = await vault.pendingTxs.list();
    // Pruning expired confirmed records is housekeeping. A failed cleanup write
    // (a full disk, a storage quota) is logged and the list still loads: the
    // records it could not remove are shown as the confirmed rows they are,
    // and the pending sends with Speed up and Cancel stay reachable.
    let removedIds = new Set();
    if (typeof vault.pendingTxs.delete === 'function') {
        try {
            removedIds = new Set(await pruneConfirmedPendingTxs({ vault, records: all }));
        } catch (err) {
            console.warn('[xchain] pending transaction cleanup failed:', err);
        }
    }
    const descriptor = chainRegistry?.get?.(chainId) || null;
    const wanted = address ? String(address).toLowerCase() : null;
    const settledReplacements = replacedByConfirmed(Array.isArray(all) ? all : []);
    const nowMs = Date.now();
    const out = [];
    for (const record of Array.isArray(all) ? all : []) {
        if (!record || removedIds.has(record.id) || record.revealKept === true) continue;
        // Hide a commit kept past its retention only for the unsent reveal it holds.
        if (holdsUnsentReveal(record) && isExpiredConfirmedPendingTx(record, nowMs)) continue;
        if (settledReplacements.has(record.id)) continue;
        const failed = isFailedPendingStatus(record.status);
        if (!record.txid && !failed) continue;
        const coinSend = isConfirmedCoinSend(record, descriptor);
        if (!failed && !isLivePendingStatus(record.status) && !isChainConfirmedRecord(record) && !coinSend) continue;
        if (descriptor) {
            if (record.chain !== descriptor.coin) continue;
            if (record.network !== descriptor.networkKind) continue;
        } else if (record.chain !== chainId) {
            continue;
        }
        // A pasted raw transaction cannot name its sender, so its record carries
        // the 'unknown' placeholder. It belongs to the wallet's whole set of
        // addresses; History merges the repeats by txid.
        const sender = String(record.fromAddress || '').toLowerCase();
        if (wanted && sender !== wanted && !(sender === 'unknown' && record.txid)) continue;
        const seen = Boolean(record.txid)
            && seenNow instanceof Set
            && seenNow.has(String(record.txid).toLowerCase());
        const spentAround = Boolean(record.txid)
            && replaced instanceof Set
            && replaced.has(String(record.txid).toLowerCase());
        const canCpfp = Boolean(record.txid) && cpfpEligible instanceof Set
            && cpfpEligible.has(String(record.txid).toLowerCase());
        out.push(summarize(coinSend ? { ...record, chainConfirmed: true } : record, seen, spentAround, canCpfp));
    }
    return out;
}

/**
 * Ids of 'rbf-replaced' originals whose replacement chain ended in a confirmed
 * record. The explorer row (or the wallet's own confirmed row) for that
 * replacement is the truth by then, and the original would otherwise sit at
 * the top of the pending list for good, reading as a send still in flight.
 *
 * @param {object[]} records
 * @returns {Set<string>}
 */
function replacedByConfirmed(records) {
    const lower = (v) => String(v || '').trim().toLowerCase();
    const byTxid = new Map();
    for (const r of records) {
        if (r && r.txid) byTxid.set(lower(r.txid), r);
    }
    const settled = new Set();
    for (const r of records) {
        if (!r || r.status !== 'rbf-replaced') continue;
        const visited = new Set([r.id]);
        let next = byTxid.get(lower(r.rbfReplacement));
        while (next && !visited.has(next.id)) {
            if (next.status === 'indexed') { settled.add(r.id); break; }
            visited.add(next.id);
            next = next.status === 'rbf-replaced' ? byTxid.get(lower(next.rbfReplacement)) : null;
        }
    }
    return settled;
}

/**
 * Rewrite one record from what the vault holds at write time, so a writer keeps
 * the fields another writer changed meanwhile.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} pendingTxId
 * @param {(current: object) => object | null} decide   return null to write nothing
 * @param {object} [copy]   the caller's read, used by a store with no `update` or `get`
 * @returns {Promise<boolean>}   false when the record is gone or `decide` declined
 */
export async function updatePendingTx(vault, pendingTxId, decide, copy = null) {
    const next = (current) => (current ? decide(current) : null);
    if (typeof vault.pendingTxs.update === 'function') return vault.pendingTxs.update(pendingTxId, next);
    const record = next(typeof vault.pendingTxs.get === 'function' ? await vault.pendingTxs.get(pendingTxId) : copy);
    if (!record) return false;
    await vault.pendingTxs.put(record);
    return true;
}

/**
 * Remove one FAILED record from the vault (the "Remove from history" action
 * on a failed row). Refuses anything else: a live or queued record has its
 * own lanes, and deleting one here would make a send that is on the network
 * vanish from the list. A record holding a signed reveal leaves the list but
 * stays in the vault, since its commit may still be on the network, and so does
 * a signed match payment, so auto pay never makes it again.
 *
 * @param {{ vault: import('../storage/Vault.js').Vault, pendingTxId: string }} opts
 * @returns {Promise<boolean>}   true when a record was removed
 */
export async function dismissFailedPendingTx({ vault, pendingTxId }) {
    if (!vault) throw new Error('dismissFailedPendingTx: vault is required');
    if (typeof pendingTxId !== 'string' || !pendingTxId) {
        throw new Error('dismissFailedPendingTx: pendingTxId is required');
    }
    const existing = await vault.pendingTxs.get(pendingTxId);
    if (!existing || !isFailedPendingStatus(existing.status) || existing.revealKept === true) return false;
    if (keptWhenRemoved(existing)) {
        // Hide a record that confirmed meanwhile too, and keep its stamp.
        return updatePendingTx(vault, pendingTxId, (current) => (
            isFailedPendingStatus(current.status) || current.status === 'indexed'
                ? { ...current, revealKept: true }
                : null
        ));
    }
    return await vault.pendingTxs.delete(pendingTxId);
}

/**
 * @param {object} opts
 * @param {import('../storage/Vault.js').Vault} opts.vault
 * @param {() => string} [opts.now]
 * @param {number} [opts.retentionMs]
 * @param {object[]} [opts.records]
 * @returns {Promise<string[]>}
 */
export async function pruneConfirmedPendingTxs({ vault, now, retentionMs, records } = {}) {
    if (!vault) throw new Error('pruneConfirmedPendingTxs: vault is required');
    const nowMs = Date.parse(typeof now === 'function' ? now() : new Date().toISOString());
    const all = Array.isArray(records) ? records : await vault.pendingTxs.list();
    const removed = [];
    for (const record of Array.isArray(all) ? all : []) {
        if (!isPrunableConfirmedPendingTx(record, nowMs, retentionMs)) continue;
        if (await vault.pendingTxs.delete(record.id)) removed.push(record.id);
    }
    return removed;
}
