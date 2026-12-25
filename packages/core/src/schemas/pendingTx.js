// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PendingTx record (§11.3.8): in-flight or recently confirmed transaction
// state. Drives the tx status timeline (§28.4) and RBF/cancel UX (§44.4).

import { NETWORKS } from './constants.js';
import {
    check,
    isIsoTimestamp,
    isNonEmptyString,
    isOneOf,
    isPlainObject,
    isString,
    result,
} from './validate.js';
import { randomUUID } from '../util/uuid.js';

// v2: additive structured amount fields. The pre-flight
// pending-delta machinery (§4.7) needs the tick + amount a pending tx
// will move, not just a human-readable summary string, so a concurrent
// approval window can net them against the fetched balance.
//
// v3: `mempoolSeenAt`. Deliberately a field and not a tenth
// PENDING_TX_STATUSES member (I-25): every status switch in the wallet
// (RBF eligibility, the queued-broadcast drain, the pending-history
// filter) would have to learn a new member, and the state it describes
// is orthogonal to all of them. A transaction is still `broadcast`
// whether or not a mempool has reported it back to us.
export const CURRENT_VERSION = 3;

export const PENDING_TX_STATUSES = /** @type {const} */ ([
    'composing',
    'awaiting-signature',
    'signed',
    'queued',
    'broadcasting',
    'broadcast',
    'indexed',
    'failed',
    'rbf-replaced',
]);

export const CONFIRMED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const CARRIERS = /** @type {const} */ (['OP_RETURN', 'P2SH', 'P2WSH', 'MULTISIGN', 'TAPROOT']);

/**
 * @typedef {Object} PendingTx
 * @property {typeof CURRENT_VERSION} schemaVersion
 * @property {string} id
 * @property {string} chain
 * @property {typeof NETWORKS[number]} network
 * @property {string} fromAddress
 * @property {string} toAddress
 * @property {string} action
 * @property {string} actionSummary
 * @property {string} psbtHex
 * @property {string | null} txHex
 * @property {string | null} txid
 * @property {typeof PENDING_TX_STATUSES[number]} status
 * @property {string} createdAt
 * @property {string | null} broadcastAt
 * @property {string | null} confirmedAt
 * @property {string | null} rbfReplacement
 * @property {string | null} error
 * @property {string | null} [tick]     v2: the token this tx moves (null for native-only / multi-tick)
 * @property {string | null} [amount]   v2: decimal-string amount moved (NEVER a JS number, §4.5)
 * @property {object | null} [params]   v2: raw action params snapshot (optional)
 * @property {Array<{tick: string, amount: string}>} [balanceDebits]  outgoing SEND amounts at human scale
 * @property {string | null} [nativeDebitSats]  exact native debit, including fees and excluding owned change
 * @property {string | null} [mempoolSeenAt]  v3: when the NETWORK first told us
 *          it holds this transaction (ISO). Null from creation until a mempool
 *          reports it, which is the whole point: null is the honest reading
 *          "broadcast, awaiting network", not "not yet checked"
 * @property {boolean | null} [rbf]  whether the broadcast signalled BIP-125
 *          replaceability (null when the send did not say). Additive and
 *          undefined-tolerant: a record written before it carries none, and
 *          the RBF/cancel UX must read that as "unknown", never as "off"
 * @property {typeof CARRIERS[number]} [carrier]  action carrier used by the stored plan
 * @property {object[]} [carrierOutputs]  imported PSBT outputs carrying the decoded action
 * @property {object | null} [decodedAction]  decoded imported PSBT action shown before signing
 * @property {string} [commitPsbtHex]  unsigned commit PSBT for a two-transaction carrier
 * @property {string} [revealPsbtHex]  unsigned reveal PSBT for a two-transaction carrier
 * @property {boolean} [chainConfirmed]  the wallet itself proved a block
 *          carries this transaction (from the coin's UTXO set, the explorer's
 *          transaction record or a confirmed descendant), as opposed to an
 *          action feed retiring it. Such a record has no explorer row to
 *          stand in for it, so History keeps showing it as confirmed.
 *          Additive and undefined-tolerant like the v2/v3 fields; absent
 *          on every record until a reconcile writes it.
 * @property {number | null} [confirmedBlockIndex]  the block that carries it,
 *          when the proving source named one; null when only inclusion is
 *          known (a confirmed descendant proves the parent is in SOME block)
 * @property {boolean} [commitLanded]  a queued reveal or phase-2 spend whose
 *          commit is already on the network, so no retry or discard may retire
 *          it as 'failed' or delete it. Additive and undefined-tolerant
 * @property {boolean} [broadcastUnanswered]  true once an attempt to send these
 *          bytes ended without the node's answer, so the network may hold them.
 *          Only an explicit false says every attempt was refused; a record
 *          written before the field carries none and counts as unanswered
 * @property {boolean} [revealRetired]  a commit-landed reveal that will not be
 *          retried, so reconciliation can end its donation claim by encoding
 * @property {boolean} [revealKept]  a record the user removed that still holds a signed
 *          reveal or match payment: it stays in the vault, and no list, queue or fee bump reads it
 * @property {boolean} [revealLost]  another confirmed transaction took the commit coin the reveal needs
 * @property {boolean} [commitConfirmed]  a block holds the commit of a pair whose reveal
 *          is still awaited: its coins are settled, but the send is not confirmed
 * @property {string | null} [commitTxid]  that landed commit's txid, which
 *          the queued record's own txid (the reveal's) no longer names
 * @property {string | null} [revealTxHex]  the signed reveal or phase-2 spend of a
 *          two-phase action, stamped before its commit goes out. While
 *          `commitLanded` is not true, `txHex` is the commit and every send of
 *          this record sends the commit and then these bytes, never the commit
 *          alone. Additive and undefined-tolerant: a record written before it,
 *          or for a single-transaction action, carries none and sends `txHex` alone
 * @property {string | null} [revealTxid]  that reveal's txid, the action's identity
 * @property {string | null} [rbfReplacesPendingTxId]  on a fee-bump replacement, the
 *          id of the original PendingTx it evicts, so a queue rebuilt from the vault
 *          can retire that original. Additive and undefined-tolerant
 * @property {{id: string, fiat: string, currency: string, paid: boolean, booked: boolean, reversed?: boolean} | null} [adsBooking]
 *          the donation payout booked for this replacement family. `paid`
 *          describes whether this record's own outputs still carry it.
 * @property {{chainId: string, donationIncluded: boolean, donatedFiat?: string | null, currency?: string | null, mainnet?: boolean, reservationId?: string | null, bookingKey?: string | null, encoding?: string | null} | null} [adsCommit]
 *          the compose-time donation verdict for queued signed bytes; `encoding` is the
 *          signed encoding, which says whether a two-phase commit carries the payout.
 */

/**
 * @param {Object} input
 * @param {string} input.chain
 * @param {typeof NETWORKS[number]} input.network
 * @param {string} input.fromAddress
 * @param {string} input.toAddress
 * @param {string} input.action
 * @param {string} input.actionSummary
 * @param {string} input.psbtHex
 * @param {string} [input.tick]     v2: token moved (optional)
 * @param {string} [input.amount]   v2: decimal-string amount moved (optional)
 * @param {object} [input.params]   v2: raw action params snapshot (optional)
 * @param {Array<{tick: string, amount: string}>} [input.balanceDebits]
 * @param {boolean} [input.rbf]     whether the send signalled replaceability (optional)
 * @param {typeof CARRIERS[number]} [input.carrier]
 * @param {object[]} [input.carrierOutputs]
 * @param {object} [input.decodedAction]
 * @param {string} [input.commitPsbtHex]
 * @param {string} [input.commitTxid]
 * @param {string} [input.revealPsbtHex]
 * @returns {PendingTx}
 */
export function createPendingTx(input) {
    return {
        schemaVersion: CURRENT_VERSION,
        id: randomUUID(),
        chain: input.chain,
        network: input.network,
        fromAddress: input.fromAddress,
        toAddress: input.toAddress,
        action: input.action,
        actionSummary: input.actionSummary,
        psbtHex: input.psbtHex,
        txHex: null,
        txid: null,
        status: 'composing',
        createdAt: new Date().toISOString(),
        broadcastAt: null,
        confirmedAt: null,
        rbfReplacement: null,
        error: null,
        // v2 structured amount (undefined-tolerant readers; null when the
        // caller didn't supply it, e.g. multi-tick or native-only actions).
        tick: input.tick === undefined ? null : String(input.tick),
        amount: input.amount === undefined || input.amount === null ? null : String(input.amount),
        params: input.params === undefined ? null : input.params,
        balanceDebits: Array.isArray(input.balanceDebits)
            ? input.balanceDebits.map((debit) => ({
                tick: String(debit.tick),
                amount: String(debit.amount),
            }))
            : [],
        nativeDebitSats: null,
        // v3: no network has seen a transaction that has not been broadcast
        // yet, so this is null at creation for every record without exception.
        // It is stamped later, by whatever sees it first (an own-address
        // MEMPOOL_ACTION frame or the mempool poll).
        mempoolSeenAt: null,
        rbf: typeof input.rbf === 'boolean' ? input.rbf : null,
        ...(input.carrier !== undefined ? { carrier: input.carrier } : {}),
        ...(Array.isArray(input.carrierOutputs) ? { carrierOutputs: input.carrierOutputs } : {}),
        ...(input.decodedAction && typeof input.decodedAction === 'object'
            ? { decodedAction: input.decodedAction }
            : {}),
        ...(input.commitPsbtHex !== undefined ? { commitPsbtHex: input.commitPsbtHex } : {}),
        ...(input.commitTxid !== undefined ? { commitTxid: input.commitTxid } : {}),
        ...(input.revealPsbtHex !== undefined ? { revealPsbtHex: input.revealPsbtHex } : {}),
    };
}

const isNullableNonEmptyString = (v) => v === null || isNonEmptyString(v);
const isNullableString = (v) => v === null || isString(v);
const isNullableObject = (v) => v === null || (typeof v === 'object');

export function validatePendingTx(record) {
    const errors = [];
    if (!check(errors, 'pendingTx', isPlainObject(record), 'must be an object'))
        return result(errors);
    const r = /** @type {PendingTx} */ (record);
    check(errors, 'schemaVersion', r.schemaVersion === CURRENT_VERSION, `must be ${CURRENT_VERSION}`);
    check(errors, 'id', isNonEmptyString(r.id), 'must be a non-empty string');
    check(errors, 'chain', isNonEmptyString(r.chain), 'must be a non-empty string');
    check(errors, 'network', isOneOf(r.network, NETWORKS), `must be one of ${NETWORKS.join(', ')}`);
    check(errors, 'fromAddress', isNonEmptyString(r.fromAddress), 'must be a non-empty string');
    // toAddress is null for data-only actions with no recipient (ISSUE, DESTROY,
    // STAKE, VOTE, AIRDROP, LINK, advancedAction, contract funds, ...); every
    // such flow passes `toAddress: null`. Only recipient-bearing actions (SEND,
    // sweep, coinpay) carry an address. Allow null; still reject empty string.
    check(errors, 'toAddress', isNullableNonEmptyString(r.toAddress), 'must be null or a non-empty string');
    check(errors, 'action', isNonEmptyString(r.action), 'must be a non-empty string');
    check(errors, 'actionSummary', isString(r.actionSummary), 'must be a string');
    check(errors, 'psbtHex', isString(r.psbtHex), 'must be a string');
    check(errors, 'txHex', isNullableString(r.txHex), 'must be null or a string');
    check(errors, 'txid', isNullableNonEmptyString(r.txid), 'must be null or a non-empty string');
    check(errors, 'status', isOneOf(r.status, PENDING_TX_STATUSES), `must be one of ${PENDING_TX_STATUSES.join(', ')}`);
    check(errors, 'createdAt', isIsoTimestamp(r.createdAt), 'must be an ISO timestamp');
    check(
        errors,
        'broadcastAt',
        r.broadcastAt === null || isIsoTimestamp(r.broadcastAt),
        'must be null or an ISO timestamp',
    );
    check(
        errors,
        'confirmedAt',
        r.confirmedAt === null || isIsoTimestamp(r.confirmedAt),
        'must be null or an ISO timestamp',
    );
    check(errors, 'rbfReplacement', isNullableNonEmptyString(r.rbfReplacement), 'must be null or a non-empty string');
    check(errors, 'error', isNullableString(r.error), 'must be null or a string');
    // v2 additive fields: present (possibly null) on migrated + new records.
    check(errors, 'tick', r.tick === undefined || isNullableString(r.tick), 'must be null or a string');
    check(errors, 'amount', r.amount === undefined || isNullableString(r.amount), 'must be null or a string');
    check(errors, 'params', r.params === undefined || isNullableObject(r.params), 'must be null or an object');
    check(errors, 'carrier', r.carrier === undefined || isNullableString(r.carrier), 'must be null or a string');
    check(errors, 'carrierOutputs', r.carrierOutputs === undefined || Array.isArray(r.carrierOutputs), 'must be an array');
    check(errors, 'decodedAction', r.decodedAction === undefined || isNullableObject(r.decodedAction), 'must be null or an object');
    check(
        errors,
        'balanceDebits',
        r.balanceDebits === undefined || (Array.isArray(r.balanceDebits) && r.balanceDebits.every((debit) => (
            isPlainObject(debit) && isNonEmptyString(debit.tick) && isNonEmptyString(debit.amount)
        ))),
        'must be an array of tick/amount strings',
    );
    check(
        errors,
        'nativeDebitSats',
        r.nativeDebitSats === undefined || r.nativeDebitSats === null
            || (typeof r.nativeDebitSats === 'string' && /^\d+$/.test(r.nativeDebitSats)),
        'must be null or a non-negative integer string',
    );
    // v3 additive field, same undefined-tolerance as the v2 three above: the
    // migration seeds it, and a reader that predates it must not be broken by
    // a record it wrote itself.
    check(
        errors,
        'mempoolSeenAt',
        r.mempoolSeenAt === undefined || r.mempoolSeenAt === null || isIsoTimestamp(r.mempoolSeenAt),
        'must be null or an ISO timestamp',
    );
    check(
        errors,
        'rbf',
        r.rbf === undefined || r.rbf === null || typeof r.rbf === 'boolean',
        'must be null or a boolean',
    );
    check(
        errors,
        'carrier',
        r.carrier === undefined || isOneOf(r.carrier, CARRIERS),
        `must be one of ${CARRIERS.join(', ')}`,
    );
    check(
        errors,
        'commitPsbtHex',
        r.commitPsbtHex === undefined || isNonEmptyString(r.commitPsbtHex),
        'must be a non-empty string',
    );
    check(
        errors,
        'revealPsbtHex',
        r.revealPsbtHex === undefined || isNonEmptyString(r.revealPsbtHex),
        'must be a non-empty string',
    );
    // Inclusion proof, written only by the reconcile that found it. Same
    // undefined-tolerance: no record carries either field until then.
    check(
        errors,
        'chainConfirmed',
        r.chainConfirmed === undefined || typeof r.chainConfirmed === 'boolean',
        'must be a boolean',
    );
    check(
        errors,
        'confirmedBlockIndex',
        r.confirmedBlockIndex === undefined || r.confirmedBlockIndex === null
            || (Number.isInteger(r.confirmedBlockIndex) && r.confirmedBlockIndex > 0),
        'must be null or a positive integer',
    );
    // Commit-landed marker, written only on a queued reveal or phase-2 spend.
    check(
        errors,
        'commitLanded',
        r.commitLanded === undefined || typeof r.commitLanded === 'boolean',
        'must be a boolean',
    );
    check(
        errors,
        'broadcastUnanswered',
        r.broadcastUnanswered === undefined || typeof r.broadcastUnanswered === 'boolean',
        'must be a boolean',
    );
    check(
        errors,
        'revealRetired',
        r.revealRetired === undefined || typeof r.revealRetired === 'boolean',
        'must be a boolean',
    );
    check(
        errors,
        'revealKept',
        r.revealKept === undefined || typeof r.revealKept === 'boolean',
        'must be a boolean',
    );
    check(errors, 'revealLost', r.revealLost === undefined || typeof r.revealLost === 'boolean', 'must be a boolean');
    check(
        errors,
        'commitConfirmed',
        r.commitConfirmed === undefined || typeof r.commitConfirmed === 'boolean',
        'must be a boolean',
    );
    check(
        errors,
        'commitTxid',
        r.commitTxid === undefined || r.commitTxid === null || isNonEmptyString(r.commitTxid),
        'must be null or a non-empty string',
    );
    // The reveal that follows a two-phase commit, written only by the submit
    // checkpoint and the queue that carries it. Undefined on every older record.
    check(
        errors,
        'revealTxHex',
        r.revealTxHex === undefined || r.revealTxHex === null || isNonEmptyString(r.revealTxHex),
        'must be null or a non-empty string',
    );
    check(
        errors,
        'revealTxid',
        r.revealTxid === undefined || r.revealTxid === null || isNonEmptyString(r.revealTxid),
        'must be null or a non-empty string',
    );
    // Verify the fee-bump link names a record id when present (undefined on every older record).
    check(
        errors,
        'rbfReplacesPendingTxId',
        r.rbfReplacesPendingTxId === undefined || r.rbfReplacesPendingTxId === null
            || isNonEmptyString(r.rbfReplacesPendingTxId),
        'must be null or a non-empty string',
    );
    check(
        errors,
        'adsBooking',
        r.adsBooking === undefined || r.adsBooking === null || (
            isPlainObject(r.adsBooking)
            && isNonEmptyString(r.adsBooking.id)
            && typeof r.adsBooking.fiat === 'string' && /^\d+(\.\d+)?$/.test(r.adsBooking.fiat)
            && isNonEmptyString(r.adsBooking.currency)
            && typeof r.adsBooking.paid === 'boolean'
            && typeof r.adsBooking.booked === 'boolean'
            && (r.adsBooking.reversed === undefined || typeof r.adsBooking.reversed === 'boolean')
        ),
        'must be null or a donation booking stamp',
    );
    check(
        errors,
        'adsCommit',
        r.adsCommit === undefined || r.adsCommit === null || (
            isPlainObject(r.adsCommit)
            && isNonEmptyString(r.adsCommit.chainId)
            && typeof r.adsCommit.donationIncluded === 'boolean'
            && (r.adsCommit.donatedFiat === undefined || r.adsCommit.donatedFiat === null
                || (typeof r.adsCommit.donatedFiat === 'string'
                    && /^\d+(\.\d+)?$/.test(r.adsCommit.donatedFiat)))
            && (r.adsCommit.currency === undefined || r.adsCommit.currency === null
                || isNonEmptyString(r.adsCommit.currency))
            && (r.adsCommit.mainnet === undefined || typeof r.adsCommit.mainnet === 'boolean')
            && (r.adsCommit.reservationId === undefined || r.adsCommit.reservationId === null
                || isNonEmptyString(r.adsCommit.reservationId))
            && (r.adsCommit.bookingKey === undefined || r.adsCommit.bookingKey === null
                || isNonEmptyString(r.adsCommit.bookingKey))
            && (r.adsCommit.encoding === undefined || r.adsCommit.encoding === null
                || isNonEmptyString(r.adsCommit.encoding))
        ),
        'must be null or a queued donation verdict',
    );
    return result(errors);
}

/**
 * The reveal a record still owes after its `txHex`: the signed reveal or phase-2
 * spend of a two-phase action whose commit has not landed. Null for a record
 * with none (every record written before the field, and every single-transaction
 * action) and for one whose commit landed, where `txHex` already is the reveal.
 *
 * @param {{ revealTxHex?: unknown, revealTxid?: unknown, commitLanded?: unknown } | null | undefined} record
 * @returns {{ txHex: string, txid: string | null } | null}
 */
export function queuedRevealOf(record) {
    if (!record || record.commitLanded === true) return null;
    if (typeof record.revealTxHex !== 'string' || !record.revealTxHex) return null;
    return {
        txHex: record.revealTxHex,
        txid: typeof record.revealTxid === 'string' && record.revealTxid ? record.revealTxid : null,
    };
}

/**
 * Tell whether a record holds a signed reveal the network was never shown, so no
 * path may delete it. A sent pair names its reveal in `txid`; an unsent one its commit.
 *
 * @param {object | null | undefined} record
 * @returns {boolean}
 */
export function holdsUnsentReveal(record) {
    if (!record) return false;
    if (record.revealRetired === true) return true;
    const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '');
    const txid = lower(record.txid);
    const commitTxid = lower(record.commitTxid);
    const carriesReveal = record.commitLanded === true || isNonEmptyString(record.revealTxHex);
    if (record.status !== 'broadcast' && record.status !== 'indexed') {
        return carriesReveal || Boolean(commitTxid && txid && txid !== commitTxid);
    }
    if (!carriesReveal) return false;
    if (commitTxid && txid === commitTxid) return true;
    return record.commitLanded !== true && Boolean(record.revealTxid) && txid !== lower(record.revealTxid);
}

/**
 * Tell whether a record the user removes must stay in the vault, out of every list:
 * it holds an unsent reveal, or a signed match payment auto pay must not make again.
 *
 * @param {object | null | undefined} record
 * @returns {boolean}
 */
export function keptWhenRemoved(record) {
    return holdsUnsentReveal(record) || (record?.action === 'COINPAY' && isNonEmptyString(record.txHex));
}

/**
 * @param {{ status?: string, confirmedAt?: string | null } | null | undefined} record
 * @param {number} nowMs
 * @param {number} [retentionMs]
 * @returns {boolean}
 */
export function isPrunableConfirmedPendingTx(record, nowMs, retentionMs = CONFIRMED_RETENTION_MS) {
    return isExpiredConfirmedPendingTx(record, nowMs, retentionMs) && !holdsUnsentReveal(record);
}

/**
 * Tell whether a confirmed record is past the time it stays listed.
 *
 * @param {{ status?: string, confirmedAt?: string | null } | null | undefined} record
 * @param {number} nowMs
 * @param {number} [retentionMs]
 * @returns {boolean}
 */
export function isExpiredConfirmedPendingTx(record, nowMs, retentionMs = CONFIRMED_RETENTION_MS) {
    if (!record || record.status !== 'indexed') return false;
    if (!isIsoTimestamp(record.confirmedAt)) return false;
    return nowMs - Date.parse(record.confirmedAt) >= retentionMs;
}
