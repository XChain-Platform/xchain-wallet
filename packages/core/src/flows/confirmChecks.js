// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Single-encode pipeline tamper checks (§5.3.2-3).
//
// composeForConfirm builds exactly ONE PSBT before the modal opens; the
// user previews it and submitWithSigner signs it byte-identically. Two
// independent checks run on that exact PSBT so a compromised encoder (or
// a corrupted response) cannot slip an extra output past the user:
//
//   1. Output-set check (all encodings): every output in the built PSBT
//      must be an EXPECTED output (a caller-supplied custom output, the
//      native-fee output, the resolved ADS donation - all of which live
//      in the final encoderOpts.customOutputs) OR the action carrier for
//      the chosen encoding OR change to one of the wallet's own
//      addresses. Any other output is a blocking tamper error.
//
//   2. Action-byte cross-check (inline OP_RETURN only): the decoded
//      action string and binary payload must equal the intended bytes.
//
//   3. Carrier-script check (P2SH/P2WSH chunk lanes): the redeem scripts
//      the encoder committed to must hash to outputs actually present in
//      this PSBT, AND their data pushes must concatenate to the intended
//      action. Check 2 skips these encodings and the commit output is
//      only a hash, so without this check the lane carrying the LARGEST
//      payloads would be the least verified.
//      Closed by having the encoder RETURN the scripts (spec §5.3.2)
//      rather than re-deriving them here, which would need a byte-parity
//      gate against the encoder forever.
//
// Pure and advisory-capable: the functions RETURN structured results;
// the caller decides whether to throw. The action-variant hook throws a
// TamperDetectedError on any mismatch (non-overridable); the PSBT
// variant (§5.5) reuses checkOutputSet in report-only mode.

import { ripemd160 } from '@noble/hashes/legacy';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { isBareOneOfThreeMultisigOutput } from './psbtCarrierOutput.js';
import { MULTISIGN_MAX_PAYLOAD_BYTES } from './fileSizeLimits.js';

/**
 * Non-overridable tamper error. Distinct from the SDK's SDKPreflightError:
 * a preflight failure is "the network would reject this"; a tamper is
 * "the bytes you would sign are not the bytes you approved".
 */
export class TamperDetectedError extends Error {
    /**
     * @param {string} message
     * @param {{ outputs?: unknown[], missing?: unknown[], expected?: unknown[], decoded?: unknown }} [details]
     */
    constructor(message, details = {}) {
        super(message);
        this.name = 'TamperDetectedError';
        this.code = 'TAMPER_DETECTED';
        this.details = details;
    }
}

// An OP_RETURN scriptPubKey begins with OP_RETURN (0x6a); decomposePsbt
// classifies it as scriptType 'unknown' with a null address.
function isOpReturnOutput(out) {
    return typeof out.scriptPubKeyHex === 'string' &&
        out.scriptPubKeyHex.toLowerCase().startsWith('6a');
}

const P2SH_TYPES = new Set(['p2sh', 'p2sh-p2wpkh', 'p2sh-p2wsh']);
const P2WSH_TYPES = new Set(['p2wsh']);

// Exact satoshi/koinu equality for the tamper checks.
//
// The SDK's decomposePsbt already hands the wallet exact values: a JS number below
// 2^53 and a decimal STRING above it, because a PSBT value is a BigInt. Comparing
// with `a === Number(b)` threw that exactness away, and DOGE clears 2^53 koinu at
// ~90M DOGE, so two distinct amounts (9007199254740992 and ...993) collapsed to the
// same double and a one-koinu output mutation still matched its expected slot.
//
// Non-integer and unsafe-double inputs normalize to null, which never compares equal.
// That is deliberate: a value the wallet cannot represent exactly is a value the user
// cannot have approved exactly, so the output falls through to the tamper branch
// rather than matching on a rounded guess.
function toSats(v) {
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number') return Number.isSafeInteger(v) ? BigInt(v) : null;
    if (typeof v === 'string') {
        const s = v.trim();
        return /^-?\d+$/.test(s) ? BigInt(s) : null;
    }
    return null;
}

/**
 * Are these two satoshi values the same exact integer amount?
 * @param {number|string|bigint} a
 * @param {number|string|bigint} b
 * @returns {boolean}
 */
export function sameSats(a, b) {
    const x = toSats(a);
    const y = toSats(b);
    return x !== null && y !== null && x === y;
}

/**
 * Build the expected-output matcher set for a composed action PSBT.
 * The final encoderOpts.customOutputs already folds the native-fee
 * output (applyNativeFeePreflight) and the ADS donation
 * (applyAdsPlanToEncoderOpts), so they are all `addressed` slots here.
 *
 * @param {Object} args
 * @param {Array<{ address: string, value: number|string }>} [args.customOutputs]
 * @param {string} args.encoding   reported carrier lane
 * @param {{ address: string|null, value: number|string }|null} [args.adsOutput]   the automatic donation the build kept, when present (named on its own confirm line)
 * @param {number} [args.payloadByteLen]   byte length of the compiled action+rawData push, which decides the carrier allowance
 * @returns {{ addressed: Array<{ address: string, value: number|string, isAds: boolean }>, encoding: string, reportedEncoding: unknown, carrierAllowance: number, carrierExactCount: number|null }}
 */
export function buildExpectedOutputs({ customOutputs = [], encoding, adsOutput = null, payloadByteLen }) {
    // Values are carried through UNCOERCED: pre-rounding the expected side with Number()
    // reintroduced the >2^53 collapse sameSats exists to close.
    const addressed = (Array.isArray(customOutputs) ? customOutputs : []).map((o) => ({
        address: String(o.address),
        value: o.value,
        // Flag the donation output; the confirm screen names it on its own line.
        isAds: !!(adsOutput && String(o.address) === String(adsOutput.address) &&
            sameSats(o.value, adsOutput.value)),
    }));
    const enc = String(encoding || '').toUpperCase();
    return {
        addressed,
        encoding: enc,
        // Unnormalised, for the known-lane check in assertNoTamper.
        reportedEncoding: encoding ?? null,
        carrierAllowance: expectedCarrierAllowance(enc, payloadByteLen),
        carrierExactCount: exactChunkCarrierCount(enc, payloadByteLen),
    };
}

/**
 * Assert that every output in the built PSBT is expected, own-change, or
 * the action carrier, AND that every expected addressed output is actually
 * there. Advisory: returns a result; the caller throws.
 *
 * Both halves are load-bearing. Checking only for outputs that should not be
 * present leaves the check fail-OPEN on the one an encoder response DROPS: a
 * bare native payment whose recipient output is missing decomposes to nothing
 * but the sender's own change, which clears every rule below, while the
 * confirm screen still describes the payment from the intent it was handed.
 * An absent output is exactly as much a tamper as an injected one.
 *
 * @param {Object} args
 * @param {string} args.psbtHex
 * @param {ReturnType<typeof buildExpectedOutputs>} args.expected
 * @param {string[]} args.ownAddresses            wallet-owned addresses (change is allowed here)
 * @param {(psbtHex: string) => { outputs: Array<{ address: string|null, scriptPubKeyHex: string, scriptType: string, value: number|string }> }} args.decomposePsbt
 * @returns {{ ok: boolean, unexpected: Array<{ index: number, address: string|null, value: number|string, scriptType: string }>, missing: Array<{ address: string, value: number|string, isAds: boolean }>, carrierCount: number, carrierOutputs: object[] }}
 */
export function checkOutputSet({ psbtHex, expected, ownAddresses, decomposePsbt }) {
    const own = new Set((ownAddresses || []).map(String));
    const decomposed = decomposePsbt(psbtHex);
    const outputs = decomposed.outputs || [];

    // Consumable copy of the addressed matchers (each matches at most once).
    const addressed = expected.addressed.map((s) => ({ ...s, consumed: false }));
    // How many carrier legs the chosen encoding may emit. OP_RETURN is always
    // one; a P2SH/P2WSH payload larger than a single on-chain chunk
    // spreads across several data-carrier outputs, so the allowance is derived
    // from the action size (see expectedCarrierAllowance). Falls back to the
    // single-leg default when the size was not supplied (older call sites/tests).
    let carrierAllowance = Number.isFinite(expected.carrierAllowance)
        ? expected.carrierAllowance
        : carrierAllowanceFor(expected.encoding);
    let carrierCount = 0;
    const carrierOutputs = [];
    const unexpected = [];

    for (let i = 0; i < outputs.length; i++) {
        const out = outputs[i];

        // 1. An expected addressed output (custom / fee / ADS): address AND value.
        const slot = addressed.find((s) => !s.consumed && s.address === out.address && sameSats(s.value, out.value));
        if (slot) { slot.consumed = true; continue; }

        // 2. Change back to a wallet-owned address (any value). This precedes
        // the shape-only carrier match because P2SH change is wallet output,
        // not another chunk commitment.
        if (out.address && own.has(out.address)) continue;

        // 3. The action carrier for the chosen encoding.
        if (isCarrier(out, expected.encoding) && carrierAllowance > 0) {
            carrierAllowance -= 1;
            carrierCount += 1;
            carrierOutputs.push(out);
            continue;
        }

        // 4. Anything else is a tamper.
        // Report the value uncoerced: the tamper report names the amount the user is being
        // asked to sign, and Number() on a >2^53 string would print a rounded one.
        unexpected.push({ index: i, address: out.address, value: out.value, scriptType: out.scriptType });
    }

    // 5. Every requirement the PSBT never satisfied. Reported uncoerced for the
    // same >2^53 reason as `unexpected`: this names the amount the user approved
    // and was not going to be paid.
    const missing = addressed
        .filter((s) => !s.consumed)
        .map((s) => ({ address: s.address, value: s.value, isAds: !!s.isAds }));

    return {
        ok: unexpected.length === 0 && missing.length === 0,
        unexpected,
        missing,
        carrierCount,
        carrierOutputs,
    };
}

/**
 * Every input the encoder funded the transaction with must pay an address the
 * wallet holds. The encoder selects from the utxo-tracker's answer for the
 * spender, and neither it nor the SDK compares a row's script with that
 * address, so a tracker or replica answering with another address's rows
 * (another chain's, a stale index, a wrong cache key) yields a PSBT the signer
 * cannot sign for: the confirm screen showed it with a fee computed from coins
 * the wallet does not hold, and Approve failed only inside the signer. An
 * input whose script does not decode to an address is left to the signer.
 *
 * @param {Object} args
 * @param {string} args.psbtHex
 * @param {Iterable<string>} args.ownAddresses
 * @param {(psbtHex: string) => { inputs?: Array<{ address?: string|null, prevTxHash?: string, prevTxIndex?: number }> }} args.decomposePsbt
 * @returns {{ ok: boolean, foreign: Array<{ index: number, address: string, outpoint: string }> }}
 */
export function checkInputOwnership({ psbtHex, ownAddresses, decomposePsbt }) {
    const own = new Set([...(ownAddresses || [])].map(String));
    const inputs = decomposePsbt(psbtHex)?.inputs || [];
    const foreign = [];
    inputs.forEach((input, index) => {
        const address = input?.address;
        if (typeof address !== 'string' || !address || own.has(address)) return;
        foreign.push({ index, address, outpoint: `${input.prevTxHash}:${input.prevTxIndex}` });
    });
    return { ok: foreign.length === 0, foreign };
}

function carrierAllowanceFor(encoding) {
    // Exactly one carrier leg per encoding (the inline OP_RETURN, or a
    // single P2SH/P2WSH commit output). Used only as the fallback
    // when the action size is unknown; expectedCarrierAllowance is the real
    // count for chunk encodings.
    return encoding ? 1 : 0;
}

// On-chain payload budget per data-carrier output, mirroring xchain-encoder
// XChainEncoder.js prepareData: a P2SH/P2WSH chunk holds SCRIPT_ELEMENT_SIZE
// (520) minus a 44-byte script-trailer/overhead reservation = 476 payload
// bytes. If these encoder constants ever
// change, this over-estimates rather than rejects (see the +overhead/+1 margin
// below), so a deploy never falsely fails - at worst one extra carrier slot is
// tolerated (a slot a compromised encoder could already inflate in value under
// the documented residual-encoder-trust model, and which shows up in the
// confirm page's total-debit line).
const CHUNK_PAYLOAD_BYTES = {
    P2SH: 476,
    P2WSH: 476,
    MULTISIGN: MULTISIGN_MAX_PAYLOAD_BYTES,
};

/**
 * How many carrier outputs the chosen encoding legitimately emits for a
 * COMPILED payload of `payloadByteLen` bytes.
 *
 * The compiled payload, not the action string: the encoder chunks
 * script.compile([actionString, rawData]), so a FILE upload, artwork/TIS
 * attach, gated publish or label sync spreads its rawData across the same
 * carriers. Sizing off the action alone allowed two carriers where a 2 KB file
 * needs five, and the surplus three were reported to the user as outputs they
 * did not approve.
 *
 * D-24: the encoder splits a P2SH/P2WSH payload that exceeds
 * one on-chain chunk across MULTIPLE data-carrier outputs (one per chunk), but
 * the tamper check formerly allowed exactly one - so any real contract DEPLOY
 * (or a large FILE / gated publish) was falsely flagged "outputs you did not
 * approve" and could never broadcast through the confirm modal. The count is a
 * deterministic function of the payload size, so it can be bounded here without
 * trusting the encoder's output count: an EXTRA carrier beyond this allowance is
 * still a tamper. Per-carrier VALUE stays unbounded, matching the existing
 * residual-encoder-trust posture (a commit output funds the reveal spend and is
 * not dust; confirmChecks.test.js documents a high-value single carrier as
 * accepted), with the confirm page's total-debit as the backstop against an
 * inflated carrier.
 *
 * @param {string} encoding   normalized ('OP_RETURN' | 'P2SH' | 'P2WSH' | 'MULTISIGN')
 * @param {number} [payloadByteLen]   byte length of the compiled action+rawData push
 * @returns {number}
 */
function expectedCarrierAllowance(encoding, payloadByteLen) {
    const enc = String(encoding || '').toUpperCase();
    if (!enc) return 0;
    if (enc === 'OP_RETURN') return 1; // single zero-value nulldata leg
    const per = CHUNK_PAYLOAD_BYTES[enc];
    if (!per) return 0;
    // Unknown size (legacy call sites/tests): keep the single-leg default.
    if (!Number.isFinite(payloadByteLen)) return 1;
    if (enc === 'MULTISIGN') {
        return Math.max(1, Math.ceil(Math.max(0, Number(payloadByteLen)) / per));
    }
    // +16 covers the magic word + compiled push prefix; the trailing +1 keeps
    // report-only callers compatible. The blocking path enforces the exact
    // compiled-payload count after carrier-script verification.
    const len = Math.max(0, Number(payloadByteLen));
    return Math.ceil((len + 16) / per) + 1;
}

// The SDK verifier concatenates the returned redeem-script chunks into the
// compiled payload, so its script count has one exact value even though the
// output-shape check keeps a compatibility margin for report-only callers.
function exactChunkCarrierCount(encoding, payloadByteLen) {
    const enc = String(encoding || '').toUpperCase();
    if (enc !== 'P2SH' && enc !== 'P2WSH') return null;
    const per = CHUNK_PAYLOAD_BYTES[enc];
    if (!per || !Number.isSafeInteger(payloadByteLen) || payloadByteLen < 0) return null;
    return Math.max(1, Math.ceil(payloadByteLen / per));
}

function isCarrier(out, encoding) {
    switch (encoding) {
        case 'OP_RETURN':
            // Exactly one zero-value OP_RETURN output; content covered by
            // checkActionByteMatch, not by this matcher.
            return isOpReturnOutput(out) && Number(out.value) === 0;
        case 'P2SH':
            return P2SH_TYPES.has(out.scriptType);
        case 'P2WSH':
            return P2WSH_TYPES.has(out.scriptType);
        case 'MULTISIGN':
            return isBareOneOfThreeMultisigOutput(out);
        default:
            return false;
    }
}

/**
 * Cross-check the decoded action bytes and inline payload against the intent.
 * Applies to the inline OP_RETURN and MULTISIGN encodings. For P2SH/P2WSH the
 * params are not in this PSBT, so this returns { ok: true, skipped: true }.
 *
 * @param {Object} args
 * @param {string} args.psbtHex
 * @param {string} args.actionString              the intended (composed) action string
 * @param {string} args.encoding
 * @param {(psbtOrHex: string, opts?: object) => { ok: boolean, actionString?: string, reason?: string }} args.decodeActionFromPsbt
 * @param {string|Uint8Array|null} [args.rawData]
 * @param {boolean} [args.rawDataCompressed]
 * @param {(pushes: unknown[], rawData: unknown, compressed: boolean) => boolean} [args.rawDataMatches]
 * @returns {{ ok: boolean, skipped?: boolean, decoded?: object, reason?: string }}
 */
export function checkActionByteMatch({ psbtHex, actionString, encoding, decodeActionFromPsbt,
                                       rawData, rawDataCompressed, rawDataMatches }) {
    const enc = String(encoding || '').toUpperCase();
    if (enc !== 'OP_RETURN' && enc !== 'MULTISIGN') {
        return { ok: true, skipped: true };
    }
    const decoded = decodeActionFromPsbt(psbtHex);
    if (!decoded || decoded.ok !== true) {
        return { ok: false, reason: decoded && decoded.reason ? decoded.reason : 'decode-failed', decoded };
    }
    if (decoded.actionString !== actionString) {
        return { ok: false, reason: 'action-string-mismatch', decoded };
    }
    if (enc === 'MULTISIGN' && decoded.carrier !== 'MULTISIGN') {
        return { ok: false, reason: 'carrier-mismatch', decoded };
    }
    if (rawData !== undefined) {
        if (typeof rawDataMatches !== 'function') {
            return { ok: false, reason: 'no-raw-data-verifier', decoded };
        }
        if (!Array.isArray(decoded.pushes)) {
            return { ok: false, reason: 'raw-data-pushes-missing', decoded };
        }
        let matches = false;
        try {
            matches = rawDataMatches(decoded.pushes, rawData, rawDataCompressed === true);
        } catch {
            matches = false;
        }
        if (!matches) {
            return { ok: false, reason: 'raw-data-mismatch', decoded };
        }
    }
    return { ok: true, decoded };
}

/**
 * Check 3: carrier-script verification for the P2SH/P2WSH chunk lanes.
 *
 * checkActionByteMatch covers inline OP_RETURN and skips everything else,
 * which left the encoding that carries the LARGEST payloads verified by
 * nothing but the output-set shape. The encoder now returns the redeem
 * scripts it committed to, so the client can hash them against the PSBT's
 * own outputs and read the payload back out (spec §5.3.2).
 *
 * Delegates to the SDK rather than re-deriving the script here: a second
 * copy of the encoder's construction would need a byte-parity gate forever.
 *
 * @param {function} verifyCarrierScripts  sdk.decoder.verifyCarrierScripts
 * @param {string[]} carrierScripts        as create_tx returned them
 * @param {string|Uint8Array|null} [rawData]  the payload the caller handed the encoder, never the stored form; null demands no payload push, undefined leaves it unchecked
 * @param {boolean} [rawDataCompressed]    the encoder stored the deflated form of rawData
 */
export function checkCarrierScripts({ psbt, carrierScripts, encoding, actionString, rawData, rawDataCompressed,
                                      network, callerIdentities, verifyCarrierScripts }) {
    // Encoding first, THEN wiring. A non-chunk encoding genuinely has nothing
    // to check here (inline OP_RETURN has its own byte-match), so skipping is
    // honest. MULTISIGN is read back by checkActionByteMatch.
    const enc = String(encoding || '').toUpperCase();
    if (enc !== 'P2SH' && enc !== 'P2WSH') {
        return { ok: true, skipped: true };
    }
    // But a CHUNK lane with no verifier injected is a wiring failure, and
    // returning ok there would be "cannot verify" reading as "verified" - the
    // exact shape of the §5.4 session store and the §8.5 drift gate, both of
    // which sat inert for months looking like shipped features. Fail closed:
    // the PSBT variant never reaches this, because it skips on encoding above.
    if (typeof verifyCarrierScripts !== 'function') {
        return { ok: false, reason: 'no-verifier', checked: 0 };
    }
    return verifyCarrierScripts({
        psbt, carrierScripts, encoding: enc, actionString, rawData,
        rawDataCompressed: rawDataCompressed === true, network, callerIdentities,
    });
}

/** The carrier lanes the encoder can answer with, in the exact case it writes them. */
export const ACTION_ENCODINGS = Object.freeze(['OP_RETURN', 'P2SH', 'P2WSH', 'MULTISIGN', 'TAPROOT']);

// Each content check skips the lanes it does not own, so an action whose lane
// is none of them would clear every check while carrying nothing. The raw
// value is matched by exact case because the submit path routes on exact
// equality (the envelope pair, the phase-2 reveal). TAPROOT is safe to admit
// only because both callers refuse an incomplete envelope before this runs,
// and its carrier is checked as an addressed slot and by the reveal check.
// OP_RETURN, MULTISIGN and the chunk lanes read their carrier out of the PSBT
// in their own checks.
function assertKnownActionLane(expected, actionString) {
    if (typeof actionString !== 'string' || actionString.length === 0) return;
    const reported = expected.reportedEncoding !== undefined ? expected.reportedEncoding : expected.encoding;
    const mismatch = (reason) => new TamperDetectedError(
        'The action encoded in the transaction does not match what you approved.',
        { reason, encoding: reported });
    if (!ACTION_ENCODINGS.includes(reported)) throw mismatch('unknown-encoding');
}

function committedCarrierScript(encoding, scriptHex) {
    const value = typeof scriptHex === 'string' ? scriptHex.trim() : '';
    if (!/^(?:[0-9a-fA-F]{2})+$/.test(value)) return null;
    const redeem = hexToBytes(value);
    const digest = encoding === 'P2SH'
        ? bytesToHex(ripemd160(sha256(redeem)))
        : bytesToHex(sha256(redeem));
    return encoding === 'P2SH' ? `a914${digest}87` : `0020${digest}`;
}

function assertCarrierOutputMatches({ expected, carrierScripts, carrierOutputs, mismatch }) {
    const available = carrierOutputs.map((output) => String(output?.scriptPubKeyHex || '').toLowerCase());
    const commitments = carrierScripts.map((script) => committedCarrierScript(expected.encoding, script));
    if (commitments.some((committed) => committed === null)) {
        throw mismatch('carrier-script-invalid');
    }
    // Consume one output per script: identical chunks are honest and each needs its own output.
    for (const committed of commitments) {
        const index = available.indexOf(committed);
        if (index < 0) throw mismatch('carrier-output-unbound');
        available.splice(index, 1);
    }
    if (available.length) throw mismatch('carrier-output-unbound');
}

function assertChunkCarrierBinding({ expected, carrier, carrierScripts, carrierOutputs }) {
    if (expected.encoding !== 'P2SH' && expected.encoding !== 'P2WSH') return;
    const mismatch = (reason, details = {}) => new TamperDetectedError(
        'The action encoded in the transaction does not match what you approved.',
        { reason, ...details });
    if (expected.carrierExactCount === null) throw mismatch('carrier-count-unknown');
    const scripts = Array.isArray(carrierScripts)
        ? carrierScripts
        : [];
    const outputCount = carrierOutputs.length;
    if (!Number.isSafeInteger(carrier.checked) || carrier.checked !== outputCount) {
        throw mismatch('carrier-unverified', { checked: carrier.checked, outputs: outputCount });
    }
    if (Number.isSafeInteger(expected.carrierExactCount)
        && outputCount !== expected.carrierExactCount) {
        throw mismatch('carrier-count-mismatch', {
            expected: expected.carrierExactCount,
            outputs: outputCount,
        });
    }
    assertCarrierOutputMatches({ expected, carrierScripts: scripts, carrierOutputs, mismatch });
}

/**
 * Run ALL THREE checks and THROW a TamperDetectedError on any failure. This
 * is the action-variant hook's blocking path; the PSBT variant calls the
 * individual functions directly in report-only mode.
 *
 * @param {Object} args   see checkOutputSet + checkActionByteMatch args, plus:
 * @param {string} args.actionString
 * @returns {{ outputSet: object, actionBytes: object, carrier: object }}
 */
export function assertNoTamper({ psbtHex, expected, ownAddresses, decomposePsbt, actionString, decodeActionFromPsbt,
                                 psbt, carrierScripts, rawData, rawDataCompressed, network, verifyCarrierScripts,
                                 rawDataMatches }) {
    const outputSet = checkOutputSet({ psbtHex, expected, ownAddresses, decomposePsbt });
    // Injected outputs first: when a response both adds and drops one, the
    // added output is the thing the user is being asked to pay, so it is the
    // one the message should name.
    if (outputSet.unexpected.length) {
        throw new TamperDetectedError(
            `The transaction contains ${outputSet.unexpected.length} output(s) you did not approve.`,
            { outputs: outputSet.unexpected, expected: expected.addressed });
    }
    if (outputSet.missing.length) {
        throw new TamperDetectedError(
            `The transaction is missing ${outputSet.missing.length} output(s) you approved.`,
            { missing: outputSet.missing, expected: expected.addressed });
    }
    const inputs = checkInputOwnership({ psbtHex, ownAddresses, decomposePsbt });
    if (!inputs.ok) {
        throw new TamperDetectedError(
            `The transaction spends ${inputs.foreign.length} coin(s) this wallet does not hold.`,
            { inputs: inputs.foreign, reason: 'foreign-input' });
    }
    assertKnownActionLane(expected, actionString);
    const actionBytes = checkActionByteMatch({
        psbtHex, actionString, encoding: expected.encoding, decodeActionFromPsbt,
        rawData, rawDataCompressed, rawDataMatches,
    });
    if (!actionBytes.ok) {
        throw new TamperDetectedError(
            'The action encoded in the transaction does not match what you approved.',
            { decoded: actionBytes.decoded, reason: actionBytes.reason });
    }
    const carrier = checkCarrierScripts({
        psbt, carrierScripts, encoding: expected.encoding, actionString, rawData, rawDataCompressed,
        network, callerIdentities: ownAddresses, verifyCarrierScripts,
    });
    if (!carrier.ok) {
        // Same copy as the action-byte mismatch on purpose: from the user's
        // seat these are the same event (the bytes are not what was approved),
        // and the encoding that produced it is not their concern.
        throw new TamperDetectedError(
            'The action encoded in the transaction does not match what you approved.',
            { reason: carrier.reason, checked: carrier.checked });
    }
    assertChunkCarrierBinding({
        expected, carrier, carrierScripts, carrierOutputs: outputSet.carrierOutputs,
    });
    return { outputSet, actionBytes, carrier };
}
