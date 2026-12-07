// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// envelopeRevealCheck. The confirm lane's checks on a Taproot envelope REVEAL.
//
// The commit PSBT goes through the ordinary output-set check, but the reveal is
// a second transaction the user signs on the same Approve, so it is held to the
// same standard here: it must spend the commit's envelope output, pay only the
// wallet's own addresses, and carry exactly the action the user approved.

import { sameSats } from './confirmChecks.js';
import { exactNetworkFeeSats } from './psbtNetworkFee.js';

/**
 * @typedef {Object} EnvelopeRevealVerdict
 * @property {boolean} ok
 * @property {string} [reason]   machine-readable refusal code when not ok
 * @property {string} [decodeReason]   the decoder's own reason, on REVEAL_ACTION_UNDECODABLE
 */

/**
 * Check a composed envelope reveal against its commit and the approved action.
 *
 * @param {object} args
 * @param {{ inputs?: object[], outputs?: object[] }} args.commit   decomposed commit PSBT
 * @param {{ inputs?: object[], outputs?: object[] }} args.reveal   decomposed reveal PSBT
 * @param {{ commitTxid: string, commitVout: number, commitValue: number|string, commitAddress: string }} args.envelope
 * @param {Iterable<string>} args.ownAddresses   addresses the reveal may pay
 * @param {string} args.actionString             the action string the reveal's envelope leaf carries
 * @param {() => { ok: boolean, actionString?: string, reason?: string }} args.decodeRevealAction
 *   reads the action the reveal's envelope leaf carries
 * @param {string|Uint8Array|null} args.rawData   the payload the caller handed the encoder, or NULL
 *   when the action carries none. Required: UNDEFINED refuses, because an omitted payload
 *   would leave the leaf's payload push unchecked.
 * @param {string} [args.approvedActionString]   the action string as composed, before any
 *   transparent compression rewrote its COMPRESSION field; defaults to `actionString`
 * @param {string} [args.revealPsbt]   the reveal PSBT as built, handed to the carrier binding rule
 * @param {string} [args.network]      network name the carrier binding rule parses the PSBT on
 * @param {(a: { revealPsbt: string, actionString: string, rawData: string|Uint8Array|null, network?: string }) => void} [args.assertEnvelopeCarrierBinding]
 *   the SDK's envelope carrier binding rule; throws when the reveal does not carry the
 *   action and the payload
 * @returns {EnvelopeRevealVerdict}
 */
export function checkEnvelopeReveal({
    commit, reveal, envelope, ownAddresses, actionString, decodeRevealAction,
    rawData, approvedActionString, revealPsbt, network, assertEnvelopeCarrierBinding,
}) {
    const commitOutputs = Array.isArray(commit?.outputs) ? commit.outputs : [];
    const revealInputs = Array.isArray(reveal?.inputs) ? reveal.inputs : [];
    const revealOutputs = Array.isArray(reveal?.outputs) ? reveal.outputs : [];

    // The commit must fund the envelope output the recovery record names.
    const funded = commitOutputs[envelope?.commitVout];
    if (!funded || funded.address !== envelope.commitAddress || !sameSats(funded.value, envelope.commitValue)) {
        return { ok: false, reason: 'COMMIT_OUTPUT_MISMATCH' };
    }

    // The reveal spends that one output and nothing else, so it cannot pull in
    // another of the wallet's coins that the user never saw.
    if (revealInputs.length !== 1) return { ok: false, reason: 'REVEAL_INPUT_COUNT' };
    const spent = revealInputs[0];
    if (spent.prevTxHash !== envelope.commitTxid || spent.prevTxIndex !== envelope.commitVout) {
        return { ok: false, reason: 'REVEAL_SPENDS_OTHER_OUTPOINT' };
    }
    // Same value and script as the commit output, so the fee read off the
    // reveal is the fee the network will charge.
    if (!sameSats(spent.value, funded.value) || spent.scriptPubKeyHex !== funded.scriptPubKeyHex) {
        return { ok: false, reason: 'REVEAL_PREVOUT_MISMATCH' };
    }

    // Every reveal output is change back to this wallet.
    const own = new Set([...(ownAddresses || [])].filter(Boolean));
    if (revealOutputs.length === 0 || !revealOutputs.every((o) => o?.address && own.has(o.address))) {
        return { ok: false, reason: 'REVEAL_PAYS_FOREIGN_ADDRESS' };
    }

    // The action in the envelope leaf is byte for byte the approved one.
    let decoded;
    try { decoded = decodeRevealAction(); } catch { decoded = null; }
    // The decoder refuses a variadic field outright (an airdrop's LIST of
    // recipients), whatever the bytes say. That is a limit of this wallet's
    // verifier, not evidence of tampering, so it is told apart below, but only
    // once the binding rule has proved the reveal carries the approved bytes.
    const undecodableSize = decoded?.ok === false && UNDECODABLE_SIZE_REASONS.has(decoded.reason);
    // The co-signer policy decoder refuses every BATCH by design, since its
    // single-leg evaluator cannot bound a bundle. The wallet composed this
    // BATCH itself, so that refusal says nothing about the bytes; the binding
    // rule below must still prove the leaf carries exactly the approved BATCH.
    const selfComposedBatch = decoded?.ok === false && decoded.reason === 'BATCH_UNSUPPORTED'
        && typeof actionString === 'string' && actionString.startsWith('BATCH|');
    const selfComposedMultiLegSend = decoded?.ok === false && decoded.reason === 'MULTI_LEG_UNSUPPORTED'
        && typeof actionString === 'string' && actionString.startsWith('SEND|');
    if (!undecodableSize && !selfComposedBatch && !selfComposedMultiLegSend
        && (!decoded?.ok || decoded.actionString !== actionString)) {
        return { ok: false, reason: 'REVEAL_ACTION_MISMATCH' };
    }

    if (!carrierBindingHolds({
        assertEnvelopeCarrierBinding, revealPsbt, network, rawData,
        actionString: approvedActionString ?? actionString,
    })) {
        return { ok: false, reason: 'REVEAL_CARRIER_BINDING' };
    }
    // Still a refusal: the bytes match, but the decoder could not read them,
    // so nothing here has verified what the action does.
    if (undecodableSize) {
        return { ok: false, reason: 'REVEAL_ACTION_UNDECODABLE', decodeReason: decoded.reason };
    }
    return { ok: true };
}

// The SDK's own rule for what a reveal must carry, so the wallet and the submit
// path cannot disagree about a substituted reveal. Anything short of a clean
// pass is false: a missing rule refuses, and so does an omitted rawData, which
// the rule reads as "leave the payload push unchecked". The rule reads a
// rewritten COMPRESSION field as "the payload is deflated", so it is handed the
// action string as composed, not the string the leaf carries.
function carrierBindingHolds({ assertEnvelopeCarrierBinding, revealPsbt, actionString, rawData, network }) {
    if (typeof assertEnvelopeCarrierBinding !== 'function' || rawData === undefined) return false;
    try {
        assertEnvelopeCarrierBinding({ revealPsbt, actionString, rawData, network });
        return true;
    } catch {
        return false;
    }
}

// Decoder refusals that are about an action's variadic size, never its bytes.
// UNKNOWN_ACTION joins them for the one repeating-field format (LIST v4) the
// decoder does not read at all: the binding rule has already proved the bytes
// are the approved action, so the decoder not knowing the format is a limit of
// the verifier.
const UNDECODABLE_SIZE_REASONS = new Set(['REST_FIELD_UNSUPPORTED', 'REST_FIELD_TOO_LONG', 'UNKNOWN_ACTION']);

/**
 * What the user reads when a reveal is refused. Every reason is a refusal and
 * nothing is signed; only the wording differs, so a verifier limit does not
 * read as tampering.
 *
 * @param {string} reason   an EnvelopeRevealVerdict reason
 * @returns {string}
 */
export function envelopeRevealRefusalMessage(reason) {
    return reason === 'REVEAL_ACTION_UNDECODABLE'
        ? 'This wallet cannot yet verify actions of this size. Split it into smaller actions.'
        : 'The action encoded in the transaction does not match what you approved.';
}

/**
 * The miner fee of each envelope transaction, read from the built bytes.
 *
 * @param {object} commit   decomposed commit PSBT
 * @param {object} reveal   decomposed reveal PSBT
 * @returns {{ commitFeeSats: number|null, revealFeeSats: number|null, totalFeeSats: number|null }}
 *   each NULL when that transaction's fee is not knowable, and the total NULL when either is
 */
export function envelopeNetworkFees(commit, reveal) {
    const commitFeeSats = exactNetworkFeeSats(commit);
    const revealFeeSats = exactNetworkFeeSats(reveal);
    const totalFeeSats = commitFeeSats !== null && revealFeeSats !== null
        ? commitFeeSats + revealFeeSats
        : null;
    return { commitFeeSats, revealFeeSats, totalFeeSats };
}
