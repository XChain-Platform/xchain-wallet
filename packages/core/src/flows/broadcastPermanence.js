// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Broadcast-failure permanence classifier (§5.3.4).
//
// A post-sign broadcast failure splits two ways:
//
//   PERMANENT - the signed tx can NEVER confirm as-is: its inputs are
//     gone (spent/missing), another transaction in the mempool spends
//     them and this one cannot replace it, or a conflicting tx has already
//     confirmed. Re-signing is pointless; the modal must offer a fresh re-compose,
//     and the PendingTx is marked `failed` (never queued).
//
//   TRANSIENT - the node/connection is momentarily unavailable
//     (connection refused, timeout, mempool full, min-relay-fee, chain
//     too long). The SAME signed tx can still confirm later, so it goes
//     to the §49.5 queued-rebroadcast surface.
//
// The queue applies this SAME classification on every retry (a queued
// tx whose inputs later vanish flips to `failed`; it never retries
// forever). Re-signing while a queued signed copy exists is forbidden
// (double-broadcast guard).
//
// Node reject strings are the ground truth here; the encoder/relay
// forwards them. When the reason is genuinely ambiguous we default to
// TRANSIENT: re-queuing a doomed tx wastes a retry, whereas discarding
// a still-valid signed tx as `failed` loses money (the fee) - the
// conservative default keeps the signed tx recoverable.

import { checkActivityFirst } from '../shared/alertCopy.js';
import { parseRawTx } from '../signers/verifySignedTx.js';

// Stand-in for `/first.*second/i` that avoids js/polynomial-redos: an
// unanchored ".*" between two literals backtracks over every start
// position in the string, which is O(n^2) on adversarial node-reject
// text (e.g. many repeats of the first literal with no second literal
// ever following). Two indexOf() calls give the identical "first
// appears, then second appears later, case-insensitively" match in
// linear time.
//
// `secondStartsWord` counts the second literal only where no letter
// precedes it, so "unconfirmed" never reads as "confirmed". The scan
// moves forward through occurrences, so it stays linear.
function orderedSubstringMatcher(first, second, { secondStartsWord = false } = {}) {
    const needleA = first.toLowerCase();
    const needleB = second.toLowerCase();
    return {
        test(reason) {
            const haystack = String(reason).toLowerCase();
            const atA = haystack.indexOf(needleA);
            if (atA === -1) return false;
            let atB = haystack.indexOf(needleB, atA + needleA.length);
            while (secondStartsWord && atB > 0 && /[a-z]/.test(haystack[atB - 1])) {
                atB = haystack.indexOf(needleB, atB + 1);
            }
            return atB !== -1;
        },
    };
}

// The node refused the transaction because a coin it spends is already spent,
// missing, or spent by another transaction in its mempool (with no replacement
// allowed or too low a fee to replace it). These bytes can never be sent as
// they are; the remedy is a new transaction over coins that are still free.
const SPEND_CONFLICT_PATTERNS = [
    /missing\s*or\s*spent/i,
    /missingorspent/i,
    /bad-txns-inputs-missingorspent/i,
    /missing\s+inputs/i,
    /bad-txns-inputs-spent/i,
    /bad-txns-spends-conflicting-tx/i,
    /already\s+spent/i,
    /txn-mempool-conflict/i,
    /rejecting\s+replacement/i,
    orderedSubstringMatcher('insufficient fee', 'replacement'),
    /replacement-adds-unconfirmed/i,
    /too\s+many\s+potential\s+replacements/i,
];

// The node cannot tell a coin it has not seen from one already spent, which is
// what it answers for a reveal whose own commit has not reached it yet.
const UNSEEN_INPUT_PATTERNS = SPEND_CONFLICT_PATTERNS.slice(0, 4);

// The node already holds THIS txid: in its mempool, or confirmed. Bitcoin Core
// names the confirmed case "Transaction already in block chain" before v22 and
// "Transaction outputs already in utxo set" from v22 on (RPC code -27 for both).
const ALREADY_ON_NETWORK_PATTERN = /txn-already-known|txn-already-in-mempool|already\s+in\s+(?:the\s+)?(?:block\s*chain|utxo\s+set)/i;

// Other wordings for a transaction the node holds, read only to choose what a screen says.
const ALREADY_KNOWN_WORDING = /already\s+known|already\s+in\s+(?:the\s+)?mempool|already\s+have\s+transaction/i;

// A confirmed transaction spent the same coins; it may be an earlier copy of this payment.
const CONFIRMED_RIVAL = orderedSubstringMatcher('conflict', 'confirmed', { secondStartsWord: true });

// Inputs spent or missing, a conflict in the mempool, or a confirmed
// conflicting tx: the signed tx is dead and only a re-compose (new inputs)
// can succeed.
const PERMANENT_PATTERNS = [
    ...SPEND_CONFLICT_PATTERNS,
    // This txid already reached a node, so these bytes never need sending again;
    // submitWithSigner and the queue lanes check isAlreadyOnNetworkRejection first.
    ALREADY_ON_NETWORK_PATTERN,
    CONFIRMED_RIVAL,
    // A dust output is a property of the signed BYTES, not of the node's mood: every node
    // on every relay policy rejects the same transaction, so re-queuing it retries forever.
    // Seen live on a DIVIDEND whose 2-sat protocol-fee output was below Bitcoin's dust limit,
    // where the transient default left the wallet claiming the dividend had been sent.
    /\bdust\b/i,
    // A script-check refusal is a property of the signed bytes too: the signature or
    // witness does not satisfy the script it spends, which no retry can change. Covers
    // every naming Bitcoin Core has used (mandatory-, non-mandatory-, mempool- and
    // block-script-verify-flag), seen when a device or its relay returns a malformed
    // or foreign signature that the reply check cannot see.
    /script-verify-flag/i,
];

// Node/connection is momentarily unavailable but the SAME signed tx can
// still confirm; queue and retry.
const TRANSIENT_PATTERNS = [
    /ECONNREFUSED/i, /ECONNRESET/i, /ETIMEDOUT/i, /ENOTFOUND/i,
    /timeout/i, /timed out/i, /network/i, /socket hang up/i,
    /too-long-mempool-chain/i, orderedSubstringMatcher('mempool', 'full'), /mempool min fee/i,
    /min relay fee/i, /insufficient priority/i, /rate.?limit/i,
    /502|503|504/,
];

// Refusals that are the node's policy of the moment: transient, but still its answer.
const POLICY_REFUSAL_PATTERNS = [
    /too-long-mempool-chain/i, orderedSubstringMatcher('mempool', 'full'), /mempool min fee/i,
    /min relay fee/i, /insufficient priority/i, /rate.?limit/i, /maxfeerate/i, /warming up/i,
];

// A rate under the node's minimum, in the node's words and in the encoder's.
const FEE_TOO_LOW_PATTERNS = [/mempool min fee/i, /min relay fee/i, /below the node relay minimum/i];

// The encoder's message when it recognised no reject text, and the text each
// structured `node_reason` stands for, so both spellings reach the same patterns.
const GENERIC_BROADCAST_MESSAGE = /transaction broadcast failed/i;
const NODE_REASON_TEXT = {
    INPUTS_MISSING_OR_SPENT: 'bad-txns-inputs-missingorspent',
    SPEND_CONFLICT: 'txn-mempool-conflict',
    REPLACEMENT_FEE: 'insufficient fee for replacement',
    TX_ALREADY_IN_CHAIN: 'txn-already-known',
    DUST: 'dust',
    SCRIPT_VERIFY_FAILED: 'script-verify-flag-failed',
    MEMPOOL_CHAIN_TOO_LONG: 'too-long-mempool-chain',
    MEMPOOL_FULL: 'mempool full',
    MEMPOOL_MIN_FEE: 'mempool min fee not met',
    MIN_RELAY_FEE: 'min relay fee not met',
    INSUFFICIENT_PRIORITY: 'insufficient priority',
    RATE_LIMITED: 'rate limit exceeded',
    MAX_FEE_RATE: 'fee exceeds maximum configured by maxfeerate',
    NODE_WARMING_UP: 'node is warming up',
};

// JSON-RPC codes for a request the encoder turned away before its node saw it.
const REQUEST_REFUSED_CODES = new Set([-32700, -32600, -32601, -32602]);

// Permanence has to survive the messaging boundary, and that envelope
// carries ONLY `{ name, message }` (MessageHost.serializeError) - a custom
// field would be silently dropped. So the classification is encoded in the
// error NAME, the same mechanism the wallet already uses to recognise
// InvalidPasswordError across the boundary. submitAction stamps one of
// these before rethrowing; the confirm hook reads it back.
export const BROADCAST_FAILED_PERMANENT_NAME = 'BroadcastFailedPermanentError';
export const BROADCAST_FAILED_TRANSIENT_NAME = 'BroadcastFailedTransientError';
export const BROADCAST_FAILED_TRANSIENT_UNSAVED_NAME = 'BroadcastFailedTransientUnsavedError';
// A queued entry another window is sending right now: nothing failed, so no retry is due.
export const QUEUED_BROADCAST_IN_FLIGHT_NAME = 'QueuedBroadcastInFlightError';

/**
 * Recover the broadcast-failure permanence from an error that may have
 * crossed the messaging boundary (where only name + message survive).
 *
 * @param {unknown} err
 * @returns {'permanent' | 'transient' | null}   null when this is not a broadcast failure
 */
export function broadcastFailureKindFromError(err) {
    const name = err && /** @type {any} */ (err).name;
    if (name === BROADCAST_FAILED_PERMANENT_NAME) return 'permanent';
    if (name === BROADCAST_FAILED_TRANSIENT_NAME
        || name === BROADCAST_FAILED_TRANSIENT_UNSAVED_NAME) return 'transient';
    return null;
}

/**
 * Tell whether every input of signed bytes spends an output of one commit, so the
 * input a node misses can only be that commit's. Bytes it cannot read answer false.
 *
 * @param {unknown} txHex
 * @param {unknown} commitTxid
 * @returns {boolean}
 */
export function spendsOnlyCommit(txHex, commitTxid) {
    if (typeof txHex !== 'string' || typeof commitTxid !== 'string' || !commitTxid) return false;
    try {
        const { inputs } = parseRawTx(txHex);
        return inputs.length > 0
            && inputs.every((input) => input.prevTxHash.toLowerCase() === commitTxid.toLowerCase());
    } catch {
        return false;
    }
}

/**
 * @param {unknown} err   a BroadcastFailedError, an Error, or a raw reason string
 * @param {{ spendsOwnCommit?: boolean }} [opts]   the answer `spendsOnlyCommit` gives for
 *   the refused bytes: an input the node does not see then means "wait", never "spent"
 * @returns {'permanent' | 'transient'}
 */
export function classifyBroadcastFailure(err, { spendsOwnCommit = false } = {}) {
    const reason = extractReason(err);
    if (spendsOwnCommit && UNSEEN_INPUT_PATTERNS.some((re) => re.test(reason))) return 'transient';
    for (const re of PERMANENT_PATTERNS) if (re.test(reason)) return 'permanent';
    for (const re of TRANSIENT_PATTERNS) if (re.test(reason)) return 'transient';
    // Ambiguous: keep the signed tx recoverable (see header rationale).
    return 'transient';
}

/**
 * Report whether the node refused a transaction because a coin it spends was
 * already spent, or is spent by another transaction it holds. Reads the reject
 * text, so it holds for an error that crossed the messaging boundary with only
 * its message.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isSpendConflictRejection(err) {
    const reason = extractReason(err);
    return SPEND_CONFLICT_PATTERNS.some((re) => re.test(reason));
}

/**
 * Report whether the encoder or the node turned a transaction away because its rate
 * is under what the network takes right now.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isFeeTooLowRejection(err) {
    return FEE_TOO_LOW_PATTERNS.some((re) => re.test(extractReason(err)));
}

/** The reason a replacement keeps once its original confirmed: it was broadcast, and lost. */
export const REPLACEMENT_LOST_ERROR = 'The original transaction confirmed before this replacement did.';

/**
 * Report whether a refusal names this payment, or one spending the same coins, as
 * already on the network. Never say nothing was sent after one.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function refusalNamesSentPayment(err) {
    const reason = extractReason(err);
    return isSpendConflictRejection(err) || isAlreadyOnNetworkRejection(err)
        || ALREADY_KNOWN_WORDING.test(reason) || CONFIRMED_RIVAL.test(reason);
}

/**
 * Report whether a stored refusal may come from this very payment having reached
 * the network: it names that, or gives no reason that rules it out.
 *
 * @param {unknown} error   the text a failed record keeps
 * @returns {boolean}
 */
export function refusalMayMeanSent(error) {
    return refusalNamesSentPayment(error)
        || (GENERIC_BROADCAST_MESSAGE.test(String(error ?? '')) && isBroadcastUnanswered(error));
}

/**
 * Report whether a re-send of the SAME signed bytes was refused because the node
 * already holds this txid, which means the transaction was delivered.
 *
 * Reads the same reject text the classifier reads, nested causes included.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAlreadyOnNetworkRejection(err) {
    return hasAlreadyOnNetworkDetails(err)
        || ALREADY_ON_NETWORK_PATTERN.test(extractReason(err));
}

/**
 * Report whether a broadcast ended without the node's answer: a timeout, an
 * abort, a dropped connection, a gateway error, or the encoder losing its own
 * node call. The transaction may be on the network, so its bytes stay live.
 *
 * Anything not recognised as a refusal counts as unanswered, because mistaking
 * a delivered payment for a refused one invites paying twice.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isBroadcastUnanswered(err) {
    for (const layer of errorLayers(err)) {
        if (layer.code === 'ENCODER_TIMEOUT') return true;
        const status = Number(layer.details?.status ?? layer.status);
        if (status >= 400 && status < 500 && status !== 408) return false;
        if (REQUEST_REFUSED_CODES.has(layer.details?.rpcError?.code)) return false;
        if (nodePayloadsOf(layer).some((p) => Number.isInteger(p.node_code) || p.reason === 'NODE_REJECTED')) {
            return false;
        }
    }
    const reason = extractReason(err);
    return ![...PERMANENT_PATTERNS, ...POLICY_REFUSAL_PATTERNS].some((re) => re.test(reason));
}

/** List an error and its nested causes, nearest first. */
function errorLayers(err) {
    const layers = [];
    const pending = [err];
    while (pending.length > 0 && layers.length < 16) {
        const value = pending.shift();
        if (value == null || typeof value !== 'object' || layers.includes(value)) continue;
        layers.push(value);
        pending.push(value.cause, value.response?.data?.error);
    }
    return layers;
}

/** List the structured node verdicts one error carries. */
function nodePayloadsOf(value) {
    return [value?.data, value?.details?.context, value?.details?.rpcError?.data]
        .filter((p) => p != null && typeof p === 'object');
}

function nodeReasonText(value) {
    if (!GENERIC_BROADCAST_MESSAGE.test(String(value?.message ?? ''))) return null;
    for (const payload of nodePayloadsOf(value)) {
        if (Object.hasOwn(NODE_REASON_TEXT, payload.node_reason)) return NODE_REASON_TEXT[payload.node_reason];
    }
    return null;
}

function hasAlreadyOnNetworkDetails(err) {
    if (err == null) return false;
    const pending = [err];
    const seen = new Set();
    while (pending.length > 0 && seen.size < 16) {
        const value = pending.shift();
        if (value == null || typeof value !== 'object' || seen.has(value)) continue;
        seen.add(value);

        try { if (isAlreadyOnNetworkPayload(value.data)) return true; } catch { /* ignore unreadable fields */ }

        let details;
        try { details = value.details; } catch { /* ignore unreadable fields */ }
        if (details != null && typeof details === 'object') {
            try { if (isAlreadyOnNetworkPayload(details.context)) return true; } catch { /* ignore unreadable fields */ }
            let rpcError;
            try { rpcError = details.rpcError; } catch { /* ignore unreadable fields */ }
            if (rpcError != null && typeof rpcError === 'object') {
                try { if (isAlreadyOnNetworkPayload(rpcError.data)) return true; } catch { /* ignore unreadable fields */ }
            }
        }

        try { if (value.cause != null) pending.push(value.cause); } catch { /* ignore unreadable causes */ }
        try {
            const nested = value.response?.data?.error;
            if (nested != null) pending.push(nested);
        } catch { /* ignore unreadable responses */ }
    }
    return false;
}

function isAlreadyOnNetworkPayload(payload) {
    if (payload == null || typeof payload !== 'object') return false;
    try { if (payload.reason === 'TX_ALREADY_IN_CHAIN') return true; } catch { /* ignore unreadable fields */ }
    try { if (payload.node_code === -27) return true; } catch { /* ignore unreadable fields */ }
    return false;
}

// Pull the most specific reject string out of the error shape. A
// BroadcastFailedError carries `cause` (the node/encoder error) and may
// carry a structured `rejectReason`; fall back to the message.
function extractReason(err) {
    if (err == null) return '';
    const parts = [];
    const pending = [err];
    const seen = new Set();
    while (pending.length > 0 && seen.size < 16) {
        const value = pending.shift();
        if (value == null) continue;
        if (typeof value !== 'object') {
            try { parts.push(String(value)); } catch { /* ignore unreadable values */ }
            continue;
        }
        if (seen.has(value)) continue;
        seen.add(value);
        for (const key of ['rejectReason', 'code', 'message']) {
            try { if (value[key] != null) parts.push(String(value[key])); } catch { /* ignore unreadable fields */ }
        }
        // Read the node's own reason only where the encoder's message names none.
        try {
            const nodeReason = nodeReasonText(value);
            if (nodeReason) parts.push(nodeReason);
        } catch { /* ignore unreadable fields */ }
        try { if (value.cause != null) pending.push(value.cause); } catch { /* ignore unreadable causes */ }
        // Node RPC errors nest the reject string under response.data.error.
        try {
            const nested = value.response?.data?.error;
            if (nested != null) pending.push(nested);
        } catch { /* ignore unreadable responses */ }
    }
    return parts.join(' ');
}

/** Run a write that follows an accepted send; when it fails, say to check activity first, never to retry. */
export async function writeAfterSend(write) {
    try { return await write(); } catch (cause) { throw Object.assign(new Error(checkActivityFirst(), { cause }), { code: 'CHECK_ACTIVITY_FIRST' }); }
}

export { extractReason as _extractReason };
