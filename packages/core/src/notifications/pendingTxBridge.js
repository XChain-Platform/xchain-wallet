// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Glue between the §46 NotificationService and the PendingTx ledger. A shell
// wires these into the service's `getPendingTxids` / `onTxConfirmed` hooks so
// (a) tx-confirmed notifications only fire for transactions this wallet
// actually broadcast, and (b) a confirmation flips the record to 'indexed',
// keeping the tx-status timeline in sync with the live WS event.

import { reverseAdsBookingInVault } from '../flows/ads.js';
import { updatePendingTx } from '../flows/pendingTxFeed.js';
import { awaitedRevealOf, confirmingTxidOf } from '../flows/twoPartConfirmation.js';

const ledgerWriteChains = new WeakMap();

/**
 * Keep PendingTx read-modify-write operations ordered for each vault. The
 * recovery tail always resolves so one failed write does not block the next.
 *
 * @template T
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {() => Promise<T>} write
 * @returns {Promise<T>}
 */
async function serializeLedgerWrite(vault, write) {
    const previous = ledgerWriteChains.get(vault) || Promise.resolve();
    const current = previous.then(write);
    const tail = current.catch(() => {});
    ledgerWriteChains.set(vault, tail);
    try {
        return await current;
    } finally {
        if (ledgerWriteChains.get(vault) === tail) ledgerWriteChains.delete(vault);
    }
}

/**
 * Set of txids the wallet broadcast and is still awaiting confirmation
 * (PendingTx.status === 'broadcast'). A two-part send is named by its reveal.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @returns {Promise<Set<string>>}
 */
export async function getBroadcastTxids(vault) {
    if (!vault) return new Set();
    const rows = await vault.pendingTxs.list();
    const out = new Set();
    for (const r of rows) {
        if (r && r.txid && r.status === 'broadcast') out.add(confirmingTxidOf(r));
    }
    return out;
}

/**
 * Flip every PendingTx with this txid from 'broadcast' to 'indexed' and stamp
 * `confirmedAt`. No-op when nothing matches or it's already indexed.
 *
 * `opts.inclusion` is set by the reconcile that proved the block itself
 * rather than learning of an action: it marks the record `chainConfirmed`
 * (and names the block when the source knew it) so History keeps a
 * confirmed row for a transaction no explorer feed will ever list, a plain
 * coin transfer or an action the service rejected. A feed-driven retire
 * leaves both fields alone, because the explorer's own row takes over.
 *
 * A two-part send is confirmed only by its reveal. The commit's txid stamps
 * `commitConfirmed` and leaves the record pending; the reveal's txid retires
 * the record and becomes its txid.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} txid
 * @param {{ now?: () => string, inclusion?: { blockIndex?: number | null } }} [opts]
 *        `now` is the injectable ISO-timestamp source (tests)
 * @returns {Promise<boolean>}  true if a record changed
 */
export async function markPendingTxIndexed(vault, txid, opts = {}) {
    if (!vault || !txid) return false;
    const stamp = typeof opts.now === 'function' ? opts.now : () => new Date().toISOString();
    const inclusion = opts.inclusion && typeof opts.inclusion === 'object' ? opts.inclusion : null;
    const block = Number(inclusion?.blockIndex);
    const wanted = String(txid).trim().toLowerCase();
    const result = await serializeLedgerWrite(vault, async () => {
        const matches = await recordsNamedBy(vault, txid);
        let changed = false;
        const reversals = new Map();
        for (const rec of matches) {
            if (rec.status === 'indexed') continue;
            let settled = rec;
            let commitOnly = false;
            const stamped = await updatePendingTx(vault, rec.id, (current) => {
                if (current.status === 'indexed') return null;
                settled = current;
                // Read the hash that proves the send now, since a drain can rename the record to its reveal.
                const reveal = awaitedRevealOf(current);
                commitOnly = String(confirmingTxidOf(current) || '').trim().toLowerCase() !== wanted;
                if (commitOnly) {
                    if (current.commitConfirmed === true) return null;
                    // Bring back an original whose commit won the race with its replacement.
                    return {
                        ...current,
                        commitConfirmed: true,
                        ...(current.status === 'rbf-replaced' ? { status: 'broadcast' } : {}),
                    };
                }
                return {
                    ...current,
                    ...(reveal ? revealIdentity(current, reveal) : {}),
                    status: 'indexed',
                    confirmedAt: current.confirmedAt || stamp(),
                    ...(inclusion ? {
                        chainConfirmed: true,
                        confirmedBlockIndex: Number.isInteger(block) && block > 0 ? block : null,
                    } : {}),
                };
            }, rec);
            if (!stamped) continue;
            changed = true;
            const unpaid = commitOnly ? null : settled.adsBooking;
            if (unpaid?.paid === false && typeof unpaid.id === 'string') {
                let booking = null;
                const reversed = typeof vault.pendingTxs.get === 'function'
                    && await updatePendingTx(vault, unpaid.id, (original) => {
                        booking = original.adsBooking;
                        if (booking?.booked !== true || booking.reversed === true) return null;
                        return { ...original, adsBooking: { ...booking, reversed: true } };
                    });
                if (reversed) reversals.set(booking.id, booking);
            }
            await failSupersededReplacements(vault, settled);
        }
        return { changed, reversals: [...reversals.values()] };
    });
    // Settings and pending records use separate stores. Reverse only after the
    // indexed transition is durable, and do not retry: missing one correction
    // leaves the old under-donation, while applying one twice can over-donate.
    for (const booking of result.reversals) {
        try {
            await reverseAdsBookingInVault({ vault, booking });
        } catch { /* confirmation handling remains authoritative */ }
    }
    return result.changed;
}

/** Find the records a txid names, as their own txid or as the reveal they await. */
async function recordsNamedBy(vault, txid) {
    const matches = await vault.pendingTxs.findBy('txid', txid);
    if (typeof vault.pendingTxs.list !== 'function') return matches;
    const wanted = String(txid).trim().toLowerCase();
    const all = await vault.pendingTxs.list();
    return matches.concat((Array.isArray(all) ? all : []).filter((r) => (
        r && r.revealKept !== true && awaitedRevealOf(r)?.txid === wanted
    )));
}

/** Move a record named by its commit onto the reveal a block now holds. */
function revealIdentity(rec, reveal) {
    return {
        txid: reveal.txid,
        ...(reveal.txHex ? { txHex: reveal.txHex } : {}),
        commitTxid: rec.txid,
        commitLanded: true,
        commitConfirmed: true,
        ...(rec.revealRetired === true ? { revealRetired: false } : {}),
        error: null,
    };
}

/**
 * Add the booking credited for a PendingTx without overwriting a concurrent
 * confirmation transition. A missing record is a no-op.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} pendingTxId
 * @param {{fiat: string, currency: string}} booking
 * @returns {Promise<boolean>}
 */
export async function stampPendingTxAdsBooking(vault, pendingTxId, booking) {
    if (!vault || typeof pendingTxId !== 'string' || !pendingTxId || !booking) return false;
    return serializeLedgerWrite(vault, async () => {
        const record = await vault.pendingTxs.get(pendingTxId);
        if (!record) return false;
        await vault.pendingTxs.put({
            ...record,
            adsBooking: {
                id: pendingTxId, fiat: booking.fiat, currency: booking.currency, paid: true, booked: true,
            },
        });
        return true;
    });
}

const REPLACEMENT_LOST_ERROR = 'The original transaction confirmed before this replacement did.';

/**
 * A confirmed record that was fee-bumped or cancelled settles the race the
 * other way: the replacement spends the same inputs, so it can never confirm.
 * Left live it would keep subtracting its spend from the balance and from every
 * later pre-flight, on top of the original's confirmed spend. Each replacement
 * in the chain (a bump of a bump) is retired as failed, which History lists
 * with its reason.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {{ rbfReplacement?: string | null }} confirmed
 */
async function failSupersededReplacements(vault, confirmed) {
    if (typeof vault.pendingTxs.list !== 'function') return;
    const lower = (v) => String(v || '').trim().toLowerCase();
    const seen = new Set();
    let next = lower(confirmed.rbfReplacement);
    while (next && !seen.has(next)) {
        seen.add(next);
        const all = await vault.pendingTxs.list();
        const dead = (Array.isArray(all) ? all : []).filter((r) => (
            r && lower(r.txid) === next
            && r.status !== 'indexed' && r.status !== 'failed'
        ));
        next = '';
        for (const r of dead) {
            await updatePendingTx(vault, r.id, (current) => (
                current.status === 'indexed' || current.status === 'failed'
                    ? null
                    : { ...current, status: 'failed', error: REPLACEMENT_LOST_ERROR }
            ), r);
            if (!next) next = lower(r.rbfReplacement);
        }
    }
}

/**
 * Stamp `mempoolSeenAt` on every PendingTx with this txid: the network has
 * reported holding it (§4 M2.2). FIRST sighting wins, so a record that is
 * already stamped is left alone. That idempotence is load-bearing rather than
 * defensive: one transaction that pays two of our own addresses arrives once
 * per address channel, and a re-stamped record would keep resetting the clock
 * the "dropped or replaced?" reading is measured against.
 *
 * A record the indexer has already confirmed is skipped: a mempool sighting is
 * pre-validation and cannot add anything to a transaction that is in a block.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} txid
 * @param {{ now?: () => string }} [opts]  injectable ISO-timestamp source (tests)
 * @returns {Promise<boolean>}  true if a record changed
 */
export async function markPendingTxMempoolSeen(vault, txid, opts = {}) {
    if (!vault || !txid) return false;
    const stamp = typeof opts.now === 'function' ? opts.now : () => new Date().toISOString();
    return serializeLedgerWrite(vault, async () => {
        const matches = await vault.pendingTxs.findBy('txid', txid);
        let changed = false;
        for (const rec of matches) {
            if (rec.status === 'indexed') continue;
            if (rec.mempoolSeenAt) continue;
            const stamped = await updatePendingTx(vault, rec.id, (current) => (
                current.status === 'indexed' || current.mempoolSeenAt ? null : { ...current, mempoolSeenAt: stamp() }
            ), rec);
            if (stamped) changed = true;
        }
        return changed;
    });
}
