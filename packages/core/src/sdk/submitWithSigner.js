// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// submitWithSigner: §10.4. Reproduces `sdk.submitAction`'s end-to-end
// lifecycle (create → encode → sign → broadcast → wait) but routes
// signing through a Signer interface instead of an in-memory WIF, so the
// same wrapper drives Software, Trezor, and Ledger (once those land).
//
// §26.5 / G068: panic-mode signing freeze is enforced at the top of
// the flow via `assertSigningAllowed()`. See `flows/panicMode.js`.
//
// The wrapper does NOT re-derive the caller's pubkey; supply it via
// `encoderOpts.pubkey`. The caller already knew which address/path they
// were spending from when they built the action; duplicating derivation
// inside the wrapper would hide a signer-mismatch bug rather than
// surface it.
//
// Step 5 (indexer wait) is opt-in via a `waitForTxid` callback. The SDK
// bundles `ActionWaiter` but doesn't expose it on the instance. Shells
// wire this themselves (e.g., via `new ActionWaiter(sdk).waitForTxid`)
// or skip the wait and poll separately.

import { assertSigningAllowed } from '../flows/panicMode.js';
import { nativeFeeOutputOf, isChunkEncoding } from '../flows/nativeFeeLane.js';
import { signerSupportsChunkReveal } from '../flows/signerCapability.js';
import { capRbfToDescriptor } from '../flows/rbfCap.js';
import {
    ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
    CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
    resolveWalletSignedPolicyActive,
    walletPolicyBlockHeight,
} from '../flows/protocolActivations.js';
import {
    assertSignedTxMeetsFeeRate,
    buildAtChosenFeeRate,
} from '../flows/psbtFeeRate.js';
import { applyNativeFeePreflight } from './nativeFeePreflight.js';
import { annotateEncoderFeeRequirement } from './encoderErrors.js';
import { applyOracleFeePreflight } from './oracleFeePreflight.js';
import {
    isBareNativePayment, withNativePaymentOutput, hasNativePaymentOutput, nativeSendOutput,
} from '../flows/nativePayment.js';
import { recordPendingCommit, clearPendingCommit } from '../shared/utils/envelopeRecoveryMemory.js';
import { isAlreadyOnNetworkRejection, isBroadcastUnanswered } from '../flows/broadcastPermanence.js';
import { isOnNetwork } from '../flows/landedLookup.js';
import { assertRevealSpendsCommitLegs } from './p2shRevealInputs.js';
import { assertRevealPaysApprovedOutputs } from './p2shRevealOutputs.js';
import { compiledPayloadByteLen, envelopeEncoderOpts } from '../flows/envelopeSelection.js';
import { chunkLaneOpener, signerSubject } from '../shared/utils/chunkLaneCopy.js';
import { assertActionWasApproved, assertBuiltActionMatchesIntent } from '../flows/verifyBuiltAction.js';
import { isDeviceSignerKind } from '../schemas/constants.js';
import { buildExpectedOutputs } from '../flows/confirmChecks.js';
import { changeOutputsForPsbt } from '../signers/changeOutputs.js';

export { RevealInputsRefusedError } from './p2shRevealInputs.js';

// A device signer cannot sign a segwit input from its amount and script alone:
// Ledger and Trezor both need the whole previous transaction. The encoder
// attaches it only when asked, so a build whose signer is a device asks here,
// once, for every flow that reaches the atomic build.
function deviceSignerBuildOpts(signer) {
    let kind;
    try { kind = signer?.kind; } catch { kind = undefined; }
    return isDeviceSignerKind(kind) ? { attachPrevTx: true } : {};
}

// Broadcast signed bytes, treating "the node already holds this txid" as delivery: the
// answer comes from a later re-send of the same signed bytes after a lost response.
// A send that ends without an answer is delivered too when the network has its txid.
async function broadcastSigned(sdk, signedTx, address) {
    try {
        await sdk.encoder.broadcastTx(signedTx.txHex);
    } catch (err) {
        if (isAlreadyOnNetworkRejection(err)) return;
        if (isBroadcastUnanswered(err) && await isOnNetwork({ sdk, txid: signedTx.txid, address })) return;
        throw err;
    }
}

/**
 * Thrown when a transaction was signed successfully but the broadcast
 * leg failed (encoder unreachable, network timeout, etc.). Carries the
 * signed hex so callers (typically `submitAction` and the bridge
 * background handlers) can hand it off to the queued-broadcast surface
 * (§49.5) instead of dropping the work.
 *
 * A failed two-phase commit also carries its signed reveal, so the queue holds
 * both and sends the commit and then the reveal: a commit queued alone spends
 * its coin into a script that nothing opens.
 *
 * `phase` names the leg that failed, and the message reads
 * `broadcast failed (<phase>): ...`:
 *   - 'phase1': the first (or only) transaction did not broadcast; nothing from
 *     this attempt is known to have reached the network.
 *   - 'envelope_reveal': the commit is on the network and the signed reveal
 *     this error carries did not broadcast.
 *   - 'phase2': the commit is on the network and the signed phase-2 spend this
 *     error carries did not broadcast.
 * Both 'envelope_reveal' and 'phase2' mean the commit already landed.
 *
 * Cluster G FOLLOWUP 1.
 */
export class BroadcastFailedError extends Error {
    /**
     * @param {{
     *   cause: unknown,
     *   signedTxHex: string,
     *   txid: string,
     *   chainId: string,
     *   signedAt: number,
     *   encoding: string,
     *   phase: 'phase1' | 'envelope_reveal' | 'phase2',
     *   revealTxHex?: string | null,
     *   revealTxid?: string | null,
     * }} fields
     */
    constructor({ cause, signedTxHex, txid, chainId, signedAt, encoding, phase, revealTxHex = null, revealTxid = null }) {
        const inner = cause && typeof cause === 'object' && 'message' in cause
            ? /** @type {{ message: string }} */ (cause).message
            : String(cause);
        super(`broadcast failed (${phase}): ${inner}`);
        this.name = 'BroadcastFailedError';
        this.cause = cause;
        this.signedTxHex = signedTxHex;
        this.txid = txid;
        this.chainId = chainId;
        this.signedAt = signedAt;
        this.encoding = encoding;
        this.phase = phase;
        // The reveal that must follow this commit, or null for a transaction
        // that is the whole action (or is itself the reveal).
        this.revealTxHex = typeof revealTxHex === 'string' && revealTxHex ? revealTxHex : null;
        this.revealTxid = this.revealTxHex && typeof revealTxid === 'string' && revealTxid ? revealTxid : null;
    }
}

/**
 * Thrown BEFORE anything is signed or broadcast when the encoder chose the
 * P2SH/P2WSH two-phase lane and the injected signer cannot sign its reveal.
 *
 * The reveal is signed before the phase-1 commit is broadcast, and a commit
 * whose reveal cannot be signed spends coin into a script nothing can open, so
 * a signer that cannot sign the reveal is refused before it signs anything
 * rather than failing inside its vendor layer once the commit is signed. This
 * is the pre-dispatch capability check `Signer.js#assertCannotSignEnvelopeReveal`
 * says must live here rather than at the signer. Typed and `userFacing` so the
 * forms render the remedy instead of "Couldn't send."
 */
export class HardwareChunkLaneError extends Error {
    /** @param {{ action: string, encoding: string, signerKind?: string }} fields */
    constructor({ action, encoding, signerKind }) {
        super(`${chunkLaneOpener(action)}, and both must be signed before the first is `
            + `broadcast. ${signerSubject(signerKind)} cannot sign that second transaction, and `
            + 'broadcasting only the first would spend coin into a script that nothing can open '
            + 'and record no action at all. Use a software wallet key for this action.');
        this.name = 'HardwareChunkLaneError';
        this.userFacing = true;
        this.action = action;
        this.encoding = encoding;
        this.signerKind = signerKind;
    }
}

/**
 * Thrown BEFORE anything is signed when a TAPROOT envelope arrives without all
 * three of its parts: the commit, the reveal and the recovery record.
 *
 * The confirm lane carries the pair from compose to Approve, so a part can go
 * missing on the way (an older host envelope, a reveal under the wrong label).
 * Signing the commit alone spends coin into a script nothing can open, and a
 * commit with no recovery record cannot be cancelled. Typed and `userFacing`
 * so the forms render the refusal instead of "Couldn't send."
 */
export class EnvelopeConfirmLaneError extends Error {
    /**
     * @param {{ action: string, encoding: string, commitMismatch?: boolean }} fields
     *   commitMismatch: the signed commit is not the one the reveal spends
     */
    constructor({ action, encoding, commitMismatch = false }) {
        super(`${chunkLaneOpener(action)}, and both must be signed before the first is broadcast. `
            + (commitMismatch
                ? 'The first transaction that was signed is not the one the second spends, and '
                  + 'broadcasting it would spend coin into a script that nothing can open and record '
                  + 'no action at all, so nothing was broadcast. '
                : 'The second transaction or its recovery record did not arrive with the first, '
                  + 'and broadcasting only the first would spend coin into a script that nothing can '
                  + 'open and record no action at all, so nothing was signed. ')
            + 'Try again.');
        this.name = 'EnvelopeConfirmLaneError';
        this.userFacing = true;
        this.action = action;
        this.encoding = encoding;
        this.commitMismatch = commitMismatch;
    }
}

/**
 * Thrown after signing and BEFORE anything is broadcast when the recovery
 * record of an envelope commit could not be saved: a commit that goes out
 * unrecorded cannot be cancelled. Only the name crosses to the page, which
 * words the refusal from it (submitFailureMessage.js).
 */
export class EnvelopeRecoveryUnsavedError extends Error {
    /** @param {unknown} cause  what the store answered */
    constructor(cause) {
        super('The recovery record for this transaction could not be saved, so nothing was sent.');
        this.name = 'EnvelopeRecoveryUnsavedError';
        this.cause = cause;
    }
}

// A TAPROOT label in any case marks a pair, so a label the completeness gate
// below would not accept as written is refused there rather than signed as a
// plain transaction with no reveal. Completeness itself keeps the exact label.
function isTaprootLabel(encoding) {
    return typeof encoding === 'string' && encoding.toUpperCase() === 'TAPROOT';
}

/**
 * Whether an encoder answer (or a prebuilt PSBT) is a TAPROOT commit/reveal pair.
 *
 * @param {{ encoding?: unknown, revealPsbt?: unknown, envelope?: unknown } | null | undefined} built
 * @returns {boolean}
 */
export function isEnvelopePair(built) {
    if (!built || typeof built !== 'object') return false;
    return isTaprootLabel(built.encoding) || Boolean(built.revealPsbt) || Boolean(built.envelope);
}

/**
 * Whether an envelope pair carries everything needed to sign and recover it:
 * the TAPROOT label, the reveal PSBT, and the recovery record the key-path
 * cancel is rebuilt from (commit outpoint, value, address and tapleaf hash).
 *
 * @param {{ encoding?: unknown, revealPsbt?: unknown, envelope?: any } | null | undefined} built
 * @returns {boolean}
 */
export function isCompleteEnvelope(built) {
    if (!isEnvelopePair(built)) return false;
    const env = built.envelope;
    return built.encoding === 'TAPROOT'
        && typeof built.revealPsbt === 'string' && built.revealPsbt.length > 0
        && !!env && typeof env === 'object'
        && typeof env.commitTxid === 'string' && env.commitTxid.length > 0
        && Number.isInteger(env.commitVout) && env.commitVout >= 0
        && env.commitValue != null
        && typeof env.commitAddress === 'string' && env.commitAddress.length > 0
        && typeof env.tapleafHash === 'string' && env.tapleafHash.length > 0;
}

/**
 * Refuse an envelope pair that is missing a part, before anything is signed.
 *
 * @param {object} built   an encoder answer or a prebuilt PSBT
 * @param {string} action
 */
export function assertCompleteEnvelope(built, action) {
    if (isEnvelopePair(built) && !isCompleteEnvelope(built)) {
        throw new EnvelopeConfirmLaneError({
            action,
            encoding: typeof built.encoding === 'string' ? built.encoding : 'TAPROOT',
        });
    }
}

/**
 * @typedef {Object} SubmitEncoderOpts
 * @property {string} pubkey                 hex; caller-supplied (we do NOT derive from the signer)
 * @property {string} [sourceAddress]         address whose UTXOs fund the action
 * @property {string} [change]               change address
 * @property {unknown[]} [utxos]             hand-selected utxos (otherwise encoder selects)
 * @property {string} [rawData]            binary string (Latin-1): gated-FILE ciphertext, ECIES envelopes
 * @property {string} [encoding]             'OP_RETURN' | 'P2SH' | 'P2WSH' | ... (encoder chooses if omitted)
 * @property {number} [fee]                  absolute fee in sats
 * @property {number} [feePerKb]
 * @property {boolean} [rbf]
 * @property {number} [dust]
 * @property {boolean} [unconfirmed]
 * @property {boolean} [compressedPubKey]
 * @property {unknown[]} [customOutputs]
 * @property {{ address: string, amount: number }} [feeQuote]  protocol fee output to inject directly (address + amount in satoshis)
 * @property {boolean} [payFeeInNativeCoin]  when true, native-coin fee pre-flight runs and the fee destination output is sized automatically
 */

/**
 * @typedef {Object} PrebuiltPsbt
 * @property {string} psbtHex        the exact PSBT the modal previewed + checked (signed byte-identically)
 * @property {string} encoding       the encoding composeForConfirm chose
 * @property {string} actionString   for the two-phase reveal + result
 * @property {number|string} [version]
 * @property {{ address: string, value: string | number } | null} [deferredFeeOutput]
 * @property {Array<{ address: string, value: string | number }>} [deferredOutputs]
 * @property {{ change?: string | null, rawData?: string | null, rbf?: boolean | null, feePerKb?: number | null, fee?: number | null } | null} [revealOpts]  what the compose built the commit with, so the phase-2 reveal agrees
 * @property {{ included: boolean, fiat?: string | null, currency?: string | null, reservationId?: string | null } | null} [adsDonation]  whether THESE bytes carry the automatic donation, the queued fiat amount it settles, and the review claim the compose took for it
 * @property {{ compressed: boolean, data?: string, rawData?: string } | null} [compression]  the encoder's transparent-compression report for these bytes, carried so the result can state the size actually stored on chain
 * @property {{ addressed: Array<{ address: string, value: number|string }> } | null} [expectedOutputs]  recipient outputs approved on the confirm screen; hardware change detection excludes every address named here
 * @property {string | null} [revealPsbt]  TAPROOT only: the reveal PSBT composed with `psbtHex`, signed byte-identically before the commit is broadcast
 * @property {{ commitTxid: string, commitVout: number, commitValue: number|string, commitAddress: string, internalPubkey?: string, tapleafHash: string } | null} [envelope]  TAPROOT only: the recovery record persisted before the commit is broadcast
 */

/**
 * @typedef {Object} SubmitWithSignerOpts
 * @property {import('./SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {{ action: string, params: object }} actionData
 * @property {SubmitEncoderOpts} encoderOpts
 * @property {import('../signers/Signer.js').Signer} signer
 * @property {Array<{ inputIndex: number, path: string, sighashType?: number }>} signingPaths
 * @property {Array<{ address: string, path: string }>} [ownOutputPaths] hardware-owned address records eligible for transaction-scoped change detection
 * @property {PrebuiltPsbt} [prebuiltPsbt] single-encode pipeline: when set, skip
 *                                           createAction + encoder.createTx and sign THIS PSBT
 *                                           byte-identically (the one composeForConfirm built,
 *                                           the modal previewed, and the tamper checks passed).
 * @property {(txid: string, opts?: { timeout?: number, pollInterval?: number, requireValid?: boolean }) => Promise<unknown>} [waitForTxid]
 * @property {{ timeout?: number, pollInterval?: number, requireValid?: boolean }} [waitOpts]
 * @property {(phase: SubmitPhase, data: object) => void} [onProgress]
 * @property {(transactions: { signed: { signedPsbtHex: string, txHex: string, txid: string }, revealSigned: { signedPsbtHex: string, txHex: string, txid: string } | null, psbtHex: string, finalPsbtHex: string }) => void | Promise<void>} [beforeBroadcast] called after the commit and any reveal (the TAPROOT envelope reveal or the P2SH/P2WSH phase-2 spend) are signed and before anything is broadcast
 * @property {() => void | Promise<void>} [assertBroadcastAllowed] side-effect-free final check after the durable broadcast checkpoint and before phase 1 reaches the network
 * @property {boolean} [verifyBuiltTx]   accepted for existing callers and ignored: the atomic path always runs the
 *                                       confirm pipeline's tamper checks on the PSBT the encoder returns before the
 *                                       signer sees it (flows/verifyBuiltAction.js), whatever this says.
 * @property {string} [approvedActionString] the string an approval showed before this build; any other action is refused unsigned
 */

/**
 * @typedef {'creating' | 'encoding' | 'signing' | 'broadcasting' | 'envelope_revealing' | 'envelope_revealed' | 'p2sh_spending' | 'waiting' | 'confirmed'} SubmitPhase
 */

/**
 * @typedef {Object} SubmitResult
 * @property {string} txid                   final txid (phase-2 in P2SH/P2WSH case)
 * @property {string} actionString
 * @property {string} action
 * @property {number | string} [version]
 * @property {string} encoding               chosen by the encoder
 * @property {{ signedPsbtHex: string, txHex: string, txid: string }} signed
 * @property {unknown} indexed               result from `waitForTxid` if supplied, else null
 * @property {{ address: string, amount: number }} [nativeFeeQuote]  native-coin fee quote used during pre-flight, if native-fee mode was active
 */

/**
 * @param {SubmitWithSignerOpts} opts
 * @returns {Promise<SubmitResult>}
 */
export async function submitWithSigner({
    sdkRegistry,
    chainId,
    chainRegistry,
    actionData,
    encoderOpts,
    signer,
    signingPaths,
    ownOutputPaths = [],
    prebuiltPsbt,
    waitForTxid,
    waitOpts,
    onProgress = () => {},
    beforeBroadcast,
    assertBroadcastAllowed,
    approvedActionString,
}) {
    if (!sdkRegistry) throw new Error('submitWithSigner: sdkRegistry is required');
    if (!actionData?.action) throw new Error('submitWithSigner: actionData.action is required');
    if (!encoderOpts?.pubkey) {
        throw new Error('submitWithSigner: encoderOpts.pubkey is required');
    }
    if (!signer) throw new Error('submitWithSigner: signer is required');
    if (!Array.isArray(signingPaths) || signingPaths.length === 0) {
        throw new Error('submitWithSigner: signingPaths must be a non-empty array');
    }

    // §26.5 / G068: refuse to drive any signer while panic mode is on.
    // Cleared automatically once the timer expires.
    assertSigningAllowed();
    const sdk = sdkRegistry.get(chainId);
    const encoder = sdk.encoder;
    if (!encoder) {
        throw new Error(
            'submitWithSigner: SDK encoder not initialized; call sdkRegistry.initActive([chainId]) first',
        );
    }
    let policyHeightPromise = null;
    const getPolicyHeight = () => {
        if (policyHeightPromise === null) {
            const read = walletPolicyBlockHeight(sdk);
            let cached;
            cached = read.then((height) => {
                if (height === null && policyHeightPromise === cached) policyHeightPromise = null;
                return height;
            }, (error) => {
                if (policyHeightPromise === cached) policyHeightPromise = null;
                throw error;
            });
            policyHeightPromise = cached;
        }
        return policyHeightPromise;
    };
    const revealPolicyActive = await resolveWalletSignedPolicyActive({
        chainId,
        heights: CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
        getBlockHeight: getPolicyHeight,
    });
    const atomicFeeRatePolicyActive = await resolveWalletSignedPolicyActive({
        chainId,
        heights: ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
        getBlockHeight: getPolicyHeight,
    });

    // single-encode pipeline: when the caller supplies a prebuilt PSBT
    // (composeForConfirm's output, already previewed + tamper-checked), skip
    // createAction and encoder.createTx entirely and sign THAT PSBT byte-
    // identically. The atomic createAction->createTx->sign path below is the
    // legacy behaviour; both converge at Step 3.
    let createResult, effectiveEncoderOpts, encoded, preflight;
    // Hands an atomic build's reserved inputs back to the encoder.
    let releaseBuiltInputs = async () => {};
    const assertBuildMatchesRequest = (built) => assertBuiltActionMatchesIntent({
        sdk,
        encoded: built,
        actionString: bareNativePayment ? null : createResult.actionString,
        bareNativePayment,
        customOutputs: effectiveEncoderOpts.customOutputs,
        ownAddresses: [effectiveEncoderOpts.sourceAddress, effectiveEncoderOpts.change],
        rawData: effectiveEncoderOpts.rawData,
    });
    let bareNativePayment = false;
    // Set when the native-fee output has been moved off the phase-1
    // commit and on to the phase-2 reveal, which is the transaction the
    // indexer validates the protocol fee against.
    let deferredNativeFeeOutput = null;
    // Every output the phase-1 commit reserved value for but did not emit. Supersedes
    // deferredNativeFeeOutput (which it contains): the chunk lane emits NO custom output
    // on the commit, so an oracle usage fee, an ADS donation or a native payment output
    // was burned as miner fee when only the protocol fee was carried across.
    let deferredOutputs = [];
    // What the COMMIT was built with, on the prebuilt path. The reveal is built
    // fresh at submit time and was taking these from the submit flow's own opts,
    // which never saw the change address the compose rotated onto - so the
    // commit's change went to the fresh internal address and the reveal's
    // surplus sweep went back to the spending address (D-9 rotation, defeated).
    let revealOpts = null;
    if (prebuiltPsbt) {
        // An envelope rides this branch whole or not at all: a commit whose
        // reveal or recovery record was lost on the way is refused unsigned.
        assertCompleteEnvelope(prebuiltPsbt, actionData.action);
        // Preserve the phase events submitAction's lifecycle tracker consumes,
        // but do NO rebuild: the PSBT is the one the user approved.
        onProgress('creating', { action: actionData.action });
        onProgress('encoding', { actionString: prebuiltPsbt.actionString });
        createResult = {
            actionString: prebuiltPsbt.actionString,
            action: actionData.action,
            version: prebuiltPsbt.version,
        };
        effectiveEncoderOpts = revealPolicyActive
            ? capRbfToDescriptor(chainRegistry?.get(chainId), encoderOpts)
            : encoderOpts;
        // The compression report rides along when compose produced one, so the
        // result carries it exactly as the live-encode branch does. The result
        // builder below only sets `compression` when `encoded.compression`
        // exists, so omitting it here is what made the report vanish on the
        // lane every non-watcher publish now takes.
        encoded = {
            psbt: prebuiltPsbt.psbtHex,
            encoding: prebuiltPsbt.encoding,
            ...(prebuiltPsbt.compression ? { compression: prebuiltPsbt.compression } : {}),
            // The composed reveal and recovery record, so the envelope steps
            // below sign and persist them exactly as on the live-encode branch.
            ...(isEnvelopePair(prebuiltPsbt)
                ? { revealPsbt: prebuiltPsbt.revealPsbt, envelope: prebuiltPsbt.envelope }
                : {}),
        };
        // The fee output is already baked into the prebuilt PSBT (composeForConfirm
        // ran applyNativeFeePreflight before building), so no quote is recomputed here.
        preflight = { quote: null };
        // ...EXCEPT on the two-phase lane, where composeForConfirm deliberately
        // left the protocol fee OFF the previewed PSBT because it belongs on the
        // reveal. It hands the output along so this path can attach it
        // without re-quoting, and so the previewed bytes stay exactly what the
        // §5.3.2 output-set check verified.
        deferredNativeFeeOutput = prebuiltPsbt.deferredFeeOutput || null;
        // A composer built before the whole-set deferral still sends only the fee, so
        // fall back to it rather than silently emitting nothing on the reveal.
        deferredOutputs = Array.isArray(prebuiltPsbt.deferredOutputs) && prebuiltPsbt.deferredOutputs.length
            ? prebuiltPsbt.deferredOutputs
            : (deferredNativeFeeOutput ? [deferredNativeFeeOutput] : []);
        // An envelope from an older composer carries none, and falls back to
        // today's behaviour below rather than to a null change address.
        revealOpts = prebuiltPsbt.revealOpts || null;
    } else {
        // Step 1: create action string (no network call, just formatting).
        onProgress('creating', { action: actionData.action });
        // A plain native-coin payment has no XChain action to create.
        // This atomic path must agree with composeForConfirm, or the same send
        // would produce different bytes depending on which route built it.
        bareNativePayment = isBareNativePayment(actionData, chainRegistry?.get(chainId));
        createResult = bareNativePayment ? null : sdk.actions.createAction(actionData);
        if (approvedActionString !== undefined) {
            assertActionWasApproved({
                approvedActionString, actionData, actionString: createResult ? createResult.actionString : null,
            });
        }

        const envelopeRequest = createResult
            ? envelopeEncoderOpts({
                descriptor: chainRegistry?.get(chainId),
                signer,
                encoderOpts,
                compiledBytes: compiledPayloadByteLen(
                    createResult.actionString,
                    encoderOpts.rawData,
                ),
            })
            : null;
        const requestedEncoderOpts = envelopeRequest
            ? { ...encoderOpts, ...envelopeRequest }
            : encoderOpts;

        // Step 1a: pay the recipient. Suppressing the SEND action string and
        // adding the destination output are ONE decision, and this path made
        // only the first half: it relied on every caller having put the payment
        // in `customOutputs`. `sendToken` and `buildSendPsbt` do; the generic
        // `advancedAction` route forwards pubkey/sourceAddress/change/fee opts
        // and nothing else, so a native SEND through the parallel composer built
        // a transaction with no OP_RETURN and no payment. Idempotent, so the
        // callers that pre-supply it keep their bytes. Not gated on a bare
        // payment, exactly like composeForConfirm: a native SEND carrying a
        // MEMO keeps its action string and still pays the recipient. Folded
        // before every fee and the donation, where composeForConfirm folds it,
        // so both routes build one output order.
        const paymentDescriptor = chainRegistry?.get(chainId);
        const paidEncoderOpts = withNativePaymentOutput({
            actionData,
            descriptor: paymentDescriptor,
            encoderOpts: requestedEncoderOpts,
        });

        // Step 1b: native-coin fee pre-flight. When the caller opted to pay the protocol fee in the
        // native coin, this sizes the FEE_DESTINATION output and REFUSES (throws NativeFeeForfeitError)
        // a transaction that can't be safely priced. A failed native-fee action forfeits the fee.
        // No-op when payFeeInNativeCoin is not set.
        let nativeFeeEncoderOpts = paidEncoderOpts;
        if (bareNativePayment) {
            const {
                payFeeInNativeCoin: _payFeeInNativeCoin,
                approvedNativeFeeSats: _approvedNativeFeeSats,
                ...plainPaymentEncoderOpts
            } = paidEncoderOpts;
            nativeFeeEncoderOpts = plainPaymentEncoderOpts;
        }
        preflight = bareNativePayment ? { encoderOpts: nativeFeeEncoderOpts, quote: null }
            : await applyNativeFeePreflight({
            sdk,
            actionData,
            encoderOpts: nativeFeeEncoderOpts,
            // Who is SPENDING, which the dry run behind this quote resolves the
            // holder and the balance from. `sourceAddress` is the address the SDK
            // funds from and is that spender on every flow that sets it; `change`
            // is only where the leftovers land, and it stays as the fallback
            // because a flow that sets one and not the other must still quote
            // with a source rather than none (D-146).
            //
            // Precedence, not equivalence. The two WERE the same address when
            // D-146 landed, and change rotation then broke that: submitAction
            // rotates the self-change default onto a fresh internal address and
            // leaves `sourceAddress` alone, so reading `change` first quoted the
            // rotated address - unfunded, holding none of the token - and the
            // indexer's `valid:false` surfaced as a NativeFeeForfeitError on a
            // transaction that was perfectly fundable.
            source: requestedEncoderOpts.sourceAddress || requestedEncoderOpts.change,
            onProgress,
        });
        // Step 1c: PRICE v1 oracle usage fee. A Mode B dispenser must pay its oracle
        // operator up front as a real output or the indexer rejects the create, so this
        // sizes that output from the indexer's own quote and refuses one it cannot price.
        // No-op for Mode A and for every non-DISPENSER action.
        const oraclePreflight = await applyOracleFeePreflight({
            sdk,
            actionData,
            encoderOpts: preflight.encoderOpts,
            onProgress,
        });
        // Cap RBF to the chain's descriptor; the encoder signals it on any chain it is asked to.
        effectiveEncoderOpts = capRbfToDescriptor(chainRegistry?.get(chainId), oraclePreflight.encoderOpts);

        // Step 1d: the native-fee output must be EMITTED on the
        // transaction that carries the ACTION. The indexer validates the
        // protocol fee against that transaction's outputs
        // (`data['TX_OUTPUTS']`), and on the two-phase lane that is the phase-2
        // REVEAL, not the phase-1 commit. Paying it on phase 1 spends the fee
        // on a transaction with no action, and the action is then rejected for
        // not paying it. On LTC/DOGE, where the native fee is the only lane,
        // that was every DEPLOY plus every large FILE, gated publish and
        // multi-recipient SEND.
        //
        // It is nonetheless PASSED to the phase-1 build below, always.
        // The encoder skips emitting a customOutput on a P2SH/P2WSH funding tx
        // but folds its value and reveal-side byte cost into the script output,
        // and that reservation is what pays for it on the reveal. Withholding
        // it left the reveal unable to balance.
        const feeOutput = nativeFeeOutputOf(preflight.quote);

        // Step 1e: fail closed rather than sign a native send that pays nobody.
        // The Step 1a fold makes this unreachable today; it is here so the next
        // route that skips it fails loudly instead of broadcasting.
        const owedPayment = nativeSendOutput(actionData, paymentDescriptor);
        if (owedPayment && !hasNativePaymentOutput(actionData, paymentDescriptor, effectiveEncoderOpts)) {
            throw new Error(
                'submitWithSigner: a native-coin send must carry its destination payment output',
            );
        }

        // Step 2: encode to PSBT via the encoder service.
        onProgress('encoding', { actionString: bareNativePayment ? null : createResult.actionString });
        // A build that fails here fails BEFORE signing, and the
        // pre-flight quote is the amount the user is short. Stamp it on so the
        // form's message can say how much, not just that something is missing.
        const buildAtomic = (opts) => encoder.createTx({
            ...(bareNativePayment ? {} : { data: createResult.actionString }),
            ...opts,
            ...deviceSignerBuildOpts(signer),
        });
        const releaseAtomicInputs = async (value) => {
            const reservationId = value?.reservation?.id;
            if (!reservationId || typeof encoder.releaseInputs !== 'function') return;
            try { await encoder.releaseInputs(reservationId); } catch { /* Let the reservation lapse. */ }
        };
        try {
            encoded = await buildAtomic(effectiveEncoderOpts);
            if (atomicFeeRatePolicyActive) {
                ({ encoded } = await buildAtChosenFeeRate({
                    encoded,
                    encoderOpts: effectiveEncoderOpts,
                    build: buildAtomic,
                    releaseInputs: releaseAtomicInputs,
                    // A tampered build is named as tampering, not as a low fee rate.
                    verify: assertBuildMatchesRequest,
                }));
            }
        } catch (err) {
            throw annotateEncoderFeeRequirement(err, preflight.quote);
        }

        assertCompleteEnvelope(encoded, actionData.action);

        // Placement, read off the encoding the encoder actually chose rather
        // than predicted from the action size: a chunk encoding means the
        // action rides a reveal, so the fee output is emitted there. Anything
        // else carries the action in the transaction just built, which already
        // contains the output.
        if (isChunkEncoding(encoded.encoding)) {
            if (feeOutput) deferredNativeFeeOutput = feeOutput;
            // The oracle usage fee and the ADS donation live in effectiveEncoderOpts
            // alongside the fee and are equally unemitted by the commit.
            deferredOutputs = Array.isArray(effectiveEncoderOpts.customOutputs)
                ? effectiveEncoderOpts.customOutputs.slice()
                : [];
        }

        releaseBuiltInputs = releaseAtomicInputs;
    }

    // P2SH/P2WSH two-phase: the encoder paid to a script and phase 2 spends it
    // with a second transaction the signer must also sign. Decided ONCE here, and
    // gated HERE, before the phase-1 commit is signed: step 3c signs the reveal
    // before the commit is broadcast, because a commit without a signed reveal
    // would leave coin in a script nothing can open, the stranded-funds event §6
    // forbids. A signer that cannot produce the reveal (hardware and remote
    // signers drop the `reveal` flag and fail inside their vendor format layer)
    // is refused here with a typed error instead of failing there after the
    // user approved the commit: the pre-dispatch check
    // Signer.js#assertCannotSignEnvelopeReveal says belongs in this file.
    // Same reading as the fee placement above: a chunk label in any case is a
    // two-transaction action, so its commit never goes out without the reveal.
    const needsPhase2 = isChunkEncoding(encoded.encoding);
    if (needsPhase2 && !signerSupportsChunkReveal(signer)) {
        let signerKind;
        try { signerKind = signer.kind; } catch { signerKind = undefined; }
        throw new HardwareChunkLaneError({
            action: actionData.action,
            encoding: encoded.encoding,
            signerKind: typeof signerKind === 'string' ? signerKind : undefined,
        });
    }

    // Nobody has seen encoder-built bytes: the encoder is a network service and
    // no confirm screen compared its answer to the request. So every atomic
    // build is held to the confirm pipeline's checks before any signer is
    // asked, whichever caller reached that branch. Read after createTx: the
    // ADS fold appends its donation to the same customOutputs array on the way
    // in. Throws, unsigned, on a mismatch; never changes the bytes of a build
    // that passes. A refused build hands its reserved inputs back.
    if (!prebuiltPsbt) {
        try {
            assertBuildMatchesRequest(encoded);
        } catch (err) {
            await releaseBuiltInputs(encoded);
            throw err;
        }
    }
    // Read the commit's outputs before anything is signed; the reveal check needs them
    const phase1Outputs = needsPhase2 ? sdk.wallet.decomposePsbt(encoded.psbt).outputs : null;

    // The software signer signs ONLY the inputs named in signingPaths (so a dApp
    // PSBT cannot get extra UTXOs signed); hardware signers are all-or-refuse
    // and need an entry for EVERY input (Signer.js#assertFullInputCoverage). But
    // this is the wallet's OWN action tx: every input is the active key's (the
    // encoder funds greedily from the change address and can pick more than one
    // UTXO). The flows declare just one signingPaths entry, so expand it to one
    // entry per actual PSBT input, reusing the active key's source, or those
    // extra funding inputs would be left unsigned and the broadcast would fail.
    // (The dApp bridge path keeps its strict user-approved scope and does not
    // call this helper.)
    const expandSigningPaths = (psbtHex) => {
        try {
            const base = signingPaths[0];
            const count = sdk.wallet.decomposePsbt(psbtHex).inputs.length;
            if (count <= signingPaths.length) return signingPaths;
            return Array.from({ length: count }, (_unused, inputIndex) => ({ ...base, inputIndex }));
        } catch {
            // If the PSBT cannot be decomposed for any reason, fall back to the
            // caller-provided paths so behaviour is never worse than before.
            return signingPaths;
        }
    };

    // A TAPROOT envelope comes back as a PAIR from this one
    // call, and the ORDER is the safety property, not merely completing both. §6:
    // "the reveal must be signable before the commit is broadcast; anything else
    // manufactures a stranded-funds event, not an error message". So the reveal is
    // signed HERE, while nothing is on chain and a throw costs only an error, and
    // the recovery record is persisted before either transaction goes out (§3.5).
    // On the prebuilt branch assertCompleteEnvelope above has already refused a
    // pair missing its reveal or record, so a pair here always has both.
    const envelopePair = Boolean(encoded && encoded.revealPsbt);
    let envelopeRevealSigned = null;
    let finalPsbtHex = encoded.psbt;

    // Step 3: sign via the injected Signer.
    onProgress('signing', { encoding: encoded.encoding });
    const commitSigningPaths = expandSigningPaths(encoded.psbt);
    const expectedOutputs = prebuiltPsbt
        ? prebuiltPsbt.expectedOutputs
        : buildExpectedOutputs({
            customOutputs: effectiveEncoderOpts.customOutputs,
            encoding: encoded.encoding,
        });
    const changeOutputs = changeOutputsForPsbt({
        psbtHex: encoded.psbt,
        ownOutputPaths,
        signingPaths: commitSigningPaths,
        expectedOutputs,
        decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
    });
    const signed = await signer.signPsbt({
        psbtHex: encoded.psbt,
        chainId,
        signingPaths: commitSigningPaths,
        ...(changeOutputs.length ? { changeOutputs } : {}),
    });

    // The reveal and the recovery record both name the commit by txid, so a
    // signed commit with any other txid is one the reveal cannot spend.
    if (envelopePair && encoded.envelope && signed.txid !== encoded.envelope.commitTxid) {
        throw new EnvelopeConfirmLaneError({
            action: actionData.action, encoding: encoded.encoding, commitMismatch: true,
        });
    }

    // Step 3b: the envelope reveal, signed while nothing is on chain yet.
    if (envelopePair) {
        finalPsbtHex = encoded.revealPsbt;
        envelopeRevealSigned = await signer.signPsbt({
            psbtHex: encoded.revealPsbt,
            chainId,
            signingPaths: expandSigningPaths(encoded.revealPsbt),
            // routes to sdk.wallet.signEnvelopeRevealPsbt: a Schnorr script-path
            // signature over the envelope leaf. A signer that cannot do it throws
            // here, before the commit exists.
            envelopeReveal: true,
        });
    }

    // Step 3c: the P2SH/P2WSH reveal, built and signed while nothing is on chain,
    // in the order the envelope reveal keeps. The reveal spends the commit's own
    // outputs, so it needs the signed commit bytes and not the commit on the
    // network. An encoder failure after the commit was broadcast would leave its
    // coin in a script with no reveal, while the form reported nothing sent.
    let phase2Signed = null;
    if (needsPhase2) {
        // One value for the encoder's sweep address and the output check below.
        const revealChange = revealOpts?.change ?? effectiveEncoderOpts.change;
        const revealEncoderOpts = revealPolicyActive
            ? capRbfToDescriptor(chainRegistry?.get(chainId), {
                ...effectiveEncoderOpts,
                fee: revealOpts?.fee ?? effectiveEncoderOpts.fee,
                feePerKb: revealOpts?.feePerKb ?? effectiveEncoderOpts.feePerKb,
                rbf: revealOpts?.rbf ?? effectiveEncoderOpts.rbf,
            })
            : effectiveEncoderOpts;
        const spendResult = await encoder.spendP2sh({
            pubkey: effectiveEncoderOpts.pubkey,
            // Phase 2 spends the P2SH/P2WSH output created by phase 1. The encoder
            // identifies that output from the phase-1 transaction itself, so p2shHash
            // is the signed phase-1 txid, not yet broadcast (the create_tx response
            // carries only { psbt, encoding }; there is no separate hash field).
            p2shHash: signed.txid,
            p2shHex: signed.txHex,
            // Phase 2 re-derives the P2SH/P2WSH reveal script chunks from the SAME
            // action data + encoding used in phase 1. Omitting these makes the encoder
            // default to empty data and auto-select OP_RETURN, producing reveal outputs
            // that don't match the phase-1 script, making the spend unspendable and
            // lock funds in the script address. rawData is undefined-safe (the encoder
            // client skips it when absent) and carries gated-FILE / ECIES MESSAGE v2 payloads.
            data: createResult.actionString,
            encoding: encoded.encoding,
            // Prefer what the COMMIT was built with; an absent carry (older
            // composer, or the atomic path) falls back to today's behaviour.
            rawData: revealOpts?.rawData ?? effectiveEncoderOpts.rawData,
            // Carried bytes already have the commit's stored representation.
            compress: revealOpts ? false : effectiveEncoderOpts.compress,
            // The reveal's surplus sweep / floor pad lands here. Taking it from
            // the submit-side opts sent it to the spending address while the
            // commit's change went to the rotated one. Renderer-supplied, like
            // every other field of this envelope: it names no address the same
            // envelope's `psbtHex` could not already name (§5.3's unbound
            // prebuilt-submit seam is its own item).
            change: revealChange,
            fee: revealEncoderOpts.fee,
            feePerKb: revealEncoderOpts.feePerKb,
            rbf: revealEncoderOpts.rbf,
            // The protocol fee rides the REVEAL, the transaction that
            // carries the action and therefore the one the indexer checks.
            // spendP2sh has always accepted customOutputs (xchain-sdk
            // encoder.js); the wallet simply never passed any. It is the WHOLE
            // deferred set rather than the fee alone: the commit reserved value
            // for each of them and emitted none, so any left out here is burned.
            ...(deferredOutputs.length ? { customOutputs: deferredOutputs } : {}),
        });
        finalPsbtHex = spendResult.psbt;
        assertRevealSpendsCommitLegs({
            decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
            revealPsbtHex: spendResult.psbt,
            phase1Outputs,
            phase1Txid: signed.txid,
            phase1TxHex: signed.txHex,
            chainId,
            encoding: encoded.encoding,
        });
        // The reveal pays every deferred output the user approved, and nothing
        // else but wallet change and its marker; the commit pays none of them.
        assertRevealPaysApprovedOutputs({
            decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
            revealPsbtHex: spendResult.psbt,
            deferredOutputs,
            ownAddresses: [revealChange, effectiveEncoderOpts.sourceAddress, effectiveEncoderOpts.change],
            phase1Txid: signed.txid,
            phase1TxHex: signed.txHex,
            chainId,
            encoding: encoded.encoding,
        });
        phase2Signed = await signer.signPsbt({
            psbtHex: spendResult.psbt,
            chainId,
            signingPaths: expandSigningPaths(spendResult.psbt),
            // The reveal spends non-standard P2SH/P2WSH data-carrier outputs
            // that need the SDK's reveal finalizer, not the default single-sig one
            // (otherwise "Can not finalize input #0"). signingPaths still resolves the
            // signing key; the software signer signs+custom-finalizes every input.
            reveal: true,
        });
        if (revealPolicyActive) {
            assertSignedTxMeetsFeeRate({
                txHex: phase2Signed.txHex,
                psbt: spendResult.psbt,
                feePerKb: revealEncoderOpts.feePerKb,
            });
        }
    }

    // The reveal that follows the commit: the TAPROOT envelope reveal, or the
    // P2SH/P2WSH phase-2 spend, both signed above before anything goes out.
    const revealSigned = envelopeRevealSigned ?? phase2Signed;
    if (typeof beforeBroadcast === 'function') {
        // Pass the commit PSBT too (a hardware signer returns signedPsbtHex '').
        await beforeBroadcast({ signed, revealSigned, psbtHex: encoded.psbt, finalPsbtHex });
    }
    // The freeze is checked again at the last moment before the bytes leave:
    // an Undo hold or a hardware signer can keep a signed send waiting here,
    // and panic mode armed meanwhile (another tab, the popup, a duress entry)
    // must stop it. Nothing is persisted or broadcast yet, so the refusal
    // leaves no recovery record and no queued retry.
    assertSigningAllowed();

    // §3.5: the key-path cancel needs {outpoint, internal key path, tapleaf
    // hash} and cannot be rebuilt without them. recordPendingCommit THROWS if it
    // cannot persist, and a throw here means we never broadcast: an unrecorded
    // commit is an unrecoverable one.
    if (envelopePair && encoded.envelope) {
        try {
            await recordPendingCommit({
                commitTxid:      encoded.envelope.commitTxid,
                commitVout:      encoded.envelope.commitVout,
                commitValue:     encoded.envelope.commitValue,
                commitAddress:   encoded.envelope.commitAddress,
                internalKeyPath: signingPaths?.[0]?.path || encoded.envelope.internalPubkey,
                tapleafHash:     encoded.envelope.tapleafHash,
                coin:            chainId,
            });
        } catch (err) {
            throw new EnvelopeRecoveryUnsavedError(err);
        }
    }

    // Step 4: broadcast phase-1 tx. Wrap rejections so submitAction
    // (and ultimately the §49.5 queued-broadcast surface) can recover
    // the signed hex instead of losing it on a network blip.
    //
    // This awaited event writes the durable PendingTx checkpoint, including the
    // exact signed bytes, before the relay can observe them. A restart can then
    // re-offer those bytes without signing a replacement transaction, and a
    // failed checkpoint stops the network effect.
    //
    // A two-phase action's reveal is already signed here, so the checkpoint
    // carries it too: a restart that re-offers the commit alone would spend its
    // coin into a script with no reveal.
    await onProgress('broadcasting', {
        txid: signed.txid,
        txHex: signed.txHex,
        ...(revealSigned ? { revealTxid: revealSigned.txid, revealTxHex: revealSigned.txHex } : {}),
    });
    // The durable checkpoint above yields to storage. Re-check mutable policy
    // after it completes so a network switch or panic freeze cannot race the
    // final pre-broadcast checks. Keep this outside the broadcast error wrapper:
    // a refusal must retire the pending record, never enter the retry queue.
    assertSigningAllowed();
    if (typeof assertBroadcastAllowed === 'function') await assertBroadcastAllowed();
    try {
        await broadcastSigned(sdk, signed, encoderOpts?.sourceAddress);
    } catch (err) {
        throw new BroadcastFailedError({
            cause: err,
            signedTxHex: signed.txHex,
            txid: signed.txid,
            chainId,
            signedAt: Date.now(),
            encoding: encoded.encoding,
            phase: 'phase1',
            revealTxHex: revealSigned?.txHex ?? null,
            revealTxid: revealSigned?.txid ?? null,
        });
    }

    let finalTxid = signed.txid;
    let finalSigned = signed;

    // Step 4a: the envelope reveal, already signed. The decoder indexes the REVEAL,
    // so its txid is the action's identity (§3.1), not the commit's.
    if (envelopePair && envelopeRevealSigned) {
        onProgress('envelope_revealing', { commitTxid: signed.txid });
        try {
            await broadcastSigned(sdk, envelopeRevealSigned, encoderOpts?.sourceAddress);
        } catch (err) {
            // The commit is on chain and the reveal is not: the one stranding path
            // signing-first cannot remove. Surface it as a broadcast failure carrying
            // the signed reveal so the queued-rebroadcast surface can retry it; the
            // recovery record persisted above is what allows a cancel instead.
            throw new BroadcastFailedError({
                cause: err,
                signedTxHex: envelopeRevealSigned.txHex,
                txid: envelopeRevealSigned.txid,
                chainId,
                signedAt: Date.now(),
                encoding: encoded.encoding,
                phase: 'envelope_reveal',
            });
        }
        finalTxid = envelopeRevealSigned.txid;
        finalSigned = envelopeRevealSigned;
        // The reveal is on the network: nothing after it may turn the outcome into a failure.
        try {
            await clearPendingCommit(encoded.envelope?.commitTxid, encoded.envelope?.commitVout);
        } catch { /* the stale recovery record is harmless once the reveal landed */ }
        try {
            await onProgress('envelope_revealed', { txid: finalTxid, commitTxid: signed.txid });
        } catch { /* progress observers cannot fail a delivered reveal */ }
    }

    // Step 4b: P2SH/P2WSH two-phase: the commit is on the network, so the reveal
    // signed in step 3c goes out now.
    if (needsPhase2) {
        onProgress('p2sh_spending', { phase1Txid: signed.txid });
        try {
            await broadcastSigned(sdk, phase2Signed, encoderOpts?.sourceAddress);
        } catch (err) {
            throw new BroadcastFailedError({
                cause: err,
                signedTxHex: phase2Signed.txHex,
                txid: phase2Signed.txid,
                chainId,
                signedAt: Date.now(),
                encoding: encoded.encoding,
                phase: 'phase2',
            });
        }
        finalTxid = phase2Signed.txid;
        finalSigned = phase2Signed;
    }

    /** @type {SubmitResult} */
    const result = {
        // Null on the bare-payment path, where there is no action at all and
        // `createResult` is null: composeForConfirm states the same contract,
        // and reading through the null threw AFTER the broadcast.
        txid: finalTxid,
        actionString: createResult ? createResult.actionString : null,
        action: createResult ? createResult.action : null,
        version: createResult ? createResult.version : null,
        encoding: encoded.encoding,
        signed: finalSigned,
        indexed: null,
        nativeFeeQuote: preflight.quote,
        // What compression ACTUALLY did, reported by the
        // encoder rather than inferred here. With the default ON a caller cannot
        // tell from its own request whether the bytes were compressed, and the
        // wallet has to show the real on-chain size. Shape:
        // { compressed, rawLength, storedLength, reason }; absent on lanes that
        // carry no payload at all.
        ...(encoded.compression ? { compression: encoded.compression } : {}),
    };

    // Step 5: optional indexer confirmation.
    if (waitForTxid) {
        onProgress('waiting', { txid: finalTxid });
        const indexed = await waitForTxid(finalTxid, waitOpts);
        result.indexed = indexed;
        onProgress('confirmed', { txid: finalTxid, action: indexed });
    }

    return result;
}
