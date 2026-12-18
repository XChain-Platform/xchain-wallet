// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Single-encode pipeline compose step (§5.3.1).
//
// The load-bearing v3 fix: today submitWithSigner runs
// createAction -> encoder.createTx -> sign ATOMICALLY on Approve, so any
// modal preview would be a throwaway encode and the signed PSBT a
// rebuild (different UTXO selection, different fee). composeForConfirm
// hoists the whole build to BEFORE the modal opens:
//
//   createAction -> native-fee quote -> side-effect-free ADS plan ->
//   encoder.createTx
//
// It returns the exact PSBT the modal previews AND the checks run
// against; submitWithSigner then signs that PSBT byte-identically via
// its `prebuiltPsbt` option. The ADS accumulator is NOT advanced here
// (that stays a post-broadcast concern, §1 decision) - only the
// donation OUTPUT is resolved and folded into the PSBT.
//
// Runs PRE-OPEN (before any modal-open state flips): compose failures
// reject the confirm() promise unwrapped so each form's existing error
// rendering works unmodified (§5.6 migration keystone).

import { applyNativeFeePreflight } from '../sdk/nativeFeePreflight.js';
import { annotateEncoderFeeRequirement } from '../sdk/encoderErrors.js';
import { assertCompleteEnvelope, isEnvelopePair } from '../sdk/submitWithSigner.js';
import { nativeFeeOutputOf, isChunkEncoding, withoutCustomOutput } from './nativeFeeLane.js';
import { applyOracleFeePreflight } from '../sdk/oracleFeePreflight.js';
import {
    adsOutputOf,
    adsReservationOf,
    createTxWithAdsFallback,
    newAdsReservationId,
    reconcileAdsReservation,
    releaseAdsReservation,
    reserveAdsPayout,
    resolveAdsPayout,
    withoutAdsPayout,
} from './ads.js';
import { buildExpectedOutputs } from './confirmChecks.js';
import { MAX_COMPILED_ACTION_BYTES } from './fileSizeLimits.js';
import { isBareNativePayment, withNativePaymentOutput } from './nativePayment.js';
import { compressionFieldOf, declaresDeflateRaw } from './payloadCompression.js';
import { compiledPayloadByteLen, envelopeEncoderOpts, rawDataByteLen } from './envelopeSelection.js';
import { capRbfToDescriptor } from './rbfCap.js';
import { assertSafeActionText } from '../shared/utils/actionTextSafety.js';
import { withDefaultFeePerKb } from './feeEstimate.js';
import {
    encodedFeeRateInfo,
    meetsFeeRate,
    scaledFeePerKb,
} from './psbtFeeRate.js';

export class ComposedFeeRateError extends Error {
    constructor(chosenRate, bestRate) {
        super(`The composed transaction does not meet the chosen fee rate (chosen ${chosenRate} sat/vB; best ${bestRate} sat/vB).`);
        this.name = 'ComposedFeeRateError';
        this.chosenRate = chosenRate;
        this.bestRate = bestRate;
    }
}

function bestAdjustedFeeRate(transactions) {
    const hundredths = transactions.reduce((best, transaction) => {
        const current = (BigInt(transaction.feeSats) * 100n) / BigInt(transaction.adjustedVsize);
        return best === null || current < best ? current : best;
    }, null);
    return Number(hundredths) / 100;
}

// FILE v0's COMPRESSION field index in the full action string, and the encoder's
// own field-setting rule mirrored byte for byte (pad the optional fields up to
// it, then drop the trailing empties). Mirrored rather than imported because the
// encoder is a separate container with no shared module tree; it is used ONLY to
// re-derive the one string the encoder is allowed to have written, never to
// compress anything here.
const COMPRESSION_FIELD_INDEX = 10;

function withCompressionField(actionString, value) {
    const parts = String(actionString).split('|');
    while (parts.length <= COMPRESSION_FIELD_INDEX) parts.push('');
    parts[COMPRESSION_FIELD_INDEX] = String(value == null ? '' : value);
    while (parts.length > 2 && parts[parts.length - 1] === '') parts.pop();
    return parts.join('|');
}

/**
 * The action string and payload the built PSBT ACTUALLY carries.
 *
 * The encoder's transparent FILE compression rewrites the COMPRESSION field and
 * deflates the payload inside create_tx, so the string this wallet composed is
 * not the string in the transaction. Stating the composed one made a
 * compressible FILE upload refuse itself as tampered; re-deriving the written
 * one LOCALLY is worse, because the reveal then rebuilds from the caller's
 * uncompressed payload and cannot reproduce the commit's carrier, stranding the
 * commit. Both halves have to come from the encoder, which now returns them.
 *
 * The encoder is the artifact the confirm check polices, so its answer is
 * VERIFIED, not trusted: the written string must be this wallet's own composed
 * string with nothing but the COMPRESSION field set to a codec we know, and the
 * stored payload must be no larger than the bytes handed over. Anything else is
 * an encoder writing something the user did not approve, and refusing here -
 * before the modal opens and before any signature - is the recoverable outcome.
 */
function carriedPayloadOf(composedActionString, suppliedRawData, compression) {
    if (!compression || compression.compressed !== true)
        return { actionString: composedActionString, rawData: suppliedRawData, compressed: false };

    const written = typeof compression.data === 'string' ? compression.data : '';
    const code = compressionFieldOf(written);
    if (!written || !declaresDeflateRaw(code)
        || written !== withCompressionField(composedActionString, code)) {
        throw new Error(
            'The action encoded in the transaction does not match what you approved.');
    }

    const stored = typeof compression.rawData === 'string' ? compression.rawData : null;
    if (stored !== null && stored.length > rawDataByteLen(suppliedRawData)) {
        throw new Error(
            'The action encoded in the transaction does not match what you approved.');
    }

    return { actionString: written, rawData: stored, compressed: true };
}

/**
 * The INTERNAL compose result, host-side only.
 *
 * Distinct from the `HostComposeEnvelope` that crosses the messaging boundary
 * (`composeActionForConfirm.js`): that one drops `encoderOpts` and
 * `carrierScripts` and adds the exact fees, the projection and the decoded
 * intent. Six fields below were absent from this list while the return already
 * carried them, and four were typed non-null that the bare-payment lane nulls.
 * The key set is asserted in `test/unit/flows/composeForConfirm.test.js`.
 *
 * @typedef {Object} ComposedAction
 * @property {string|null} actionString        NULL on a bare native payment (there is no action)
 * @property {string|null} approvedActionString  the action string as composed, before any transparent compression rewrote its COMPRESSION field; NULL on a bare native payment
 * @property {string|null} action              NULL on a bare native payment
 * @property {number|string|null} version      NULL on a bare native payment
 * @property {boolean} bareNativePayment       true when the request carries no XChain content
 * @property {string} psbt                     the PSBT hex the modal previews and the signer signs
 * @property {string|null} encoding            chosen by the encoder; NULL on a bare native payment
 * @property {string[]} carrierScripts         P2SH/P2WSH redeem scripts create_tx committed to; [] off the chunk lanes
 * @property {object|null} quote               native-fee quote, when native-fee mode was active
 * @property {boolean} payFeeInNativeCoin      read off the quote, not off encoderOpts (which strips it)
 * @property {{ address: string, value: number|string }|null} deferredFeeOutput  protocol fee the reveal emits
 * @property {Array<{ address: string, value: number|string }>} deferredOutputs  EVERY output the reveal emits
 * @property {{ change: string|null, rawData: string|null }|null} revealOpts     what the reveal must be built with
 * @property {string|null} revealPsbt          TAPROOT envelope reveal PSBT built against `psbt`; NULL off the envelope lane
 * @property {{ commitTxid: string, commitVout: number, commitValue: number|string, commitAddress: string, internalPubkey?: string, tapleafHash: string }|null} envelope  TAPROOT recovery record; NULL off the envelope lane
 * @property {object|null} oracleFeeQuote      Mode B dispenser oracle usage fee quote, when one was priced
 * @property {object} adsPlan                  resolved ADS plan (donationAmount / canSubmit / ...); `reservationId` names the review claim when these bytes carry the donation
 * @property {ReturnType<typeof buildExpectedOutputs>} expectedOutputs
 * @property {(() => Promise<any>)|undefined} releaseEncoderInputs  releases the encoder's held inputs, and the review claim on the donation queue, when this compose is abandoned; a function, so MessageHost swaps it for a releaseEncoderInputsToken before the result crosses sendMessage or IPC
 * @property {object} encoderOpts              the FINAL encoderOpts used to build the PSBT (fee + ADS folded in)
 * @property {{ compressed: boolean, data?: string, rawData?: string }|null} compression  the encoder's transparent-compression report for these bytes; NULL when it did not compress
 * @property {Array<{ role: string, feeSats: number|string, rawVsize: number, adjustedVsize: number }>} transactionVsizes  miner-counted size of each PSBT the encoder returned
 * @property {number|null} networkFeeVsize     total miner-counted size, or NULL until every transaction is available
 * @property {number|null} rawVsize            total raw unsigned size beside networkFeeVsize
 */

/**
 * @param {Object} args
 * @param {import('../sdk/SDKRegistry.js').SDKRegistry} args.sdkRegistry
 * @param {import('../registry/index.js').ChainRegistry} args.chainRegistry
 * @param {import('../storage/Vault.js').Vault} args.vault
 * @param {string} args.chainId
 * @param {{ action: string, params: object }} args.actionData
 * @param {object} args.encoderOpts            must include pubkey/change per the encoder contract
 * @param {string} [args.source]               spender address for the native-fee quote
 * @param {{ source?: string }|null} [args.signer]  the spending Address record; decides whether an
 *   oversized payload may ask for the Taproot envelope
 * @param {AbortSignal} [args.signal]
 * @param {boolean} [args.claimAds]            default true. False for a probe that is never
 *   shown or signed (maxSendable): it plans the donation without claiming the queue
 * @returns {Promise<ComposedAction>}
 */
export async function composeForConfirm({
    sdkRegistry, chainRegistry, vault, chainId, actionData, encoderOpts: callerEncoderOpts, source, signal, signer = null,
    claimAds = true,
}) {
    assertSafeActionText(actionData);
    const descriptor = chainRegistry.get(chainId);
    if (!descriptor) throw new Error(`composeForConfirm: unknown chain "${chainId}"`);
    // Cap RBF before anything reads the options, so the preview and the signed bytes agree.
    const requestedEncoderOpts = capRbfToDescriptor(descriptor, withDefaultFeePerKb({
        chainId,
        chainRegistry,
        encoderOpts: callerEncoderOpts,
    }));
    const sdk = sdkRegistry.get(chainId);
    if (!sdk.encoder) {
        throw new Error('composeForConfirm: SDK encoder not initialized; call sdkRegistry.initActive([chainId]) first');
    }

    // A plain native-coin payment carries no XChain action at all, so
    // there is nothing to format, encode or cross-check. It used to compose a
    // SEND the indexer could only ever reject (no native token exists), which
    // cost an output on every send and, once the pre-flight dry-run became
    // reachable, blocked Approve behind a "Sign anyway" override.
    const bareNativePayment = isBareNativePayment(actionData, descriptor);

    // 1. Action string (pure formatting, no network). None for a bare payment.
    const createResult = bareNativePayment ? null : sdk.actions.createAction(actionData);

    // 1b. A payload over the legacy carrier asks for the Taproot envelope when
    // this chain and signer can carry one, whichever action it is.
    const compiledBytes = createResult
        ? compiledPayloadByteLen(createResult.actionString, requestedEncoderOpts?.rawData, null)
        : 0;
    const envelopeRequest = createResult
        ? envelopeEncoderOpts({
            descriptor,
            signer,
            encoderOpts: requestedEncoderOpts,
            compiledBytes,
        })
        : null;
    // Refuse an oversized legacy payload before the encoder can expose its raw
    // carrier error. Larger payloads need both Taproot on the chain and a local
    // software key that can sign the envelope reveal.
    if (compiledBytes > MAX_COMPILED_ACTION_BYTES && !envelopeRequest) {
        const subject = actionData.action === 'FILE' ? 'Files' : 'Payloads';
        throw new Error(
            `${subject} over 8 KB can only be published on a Taproot-capable chain from a software-key address.`,
        );
    }
    const encoderOpts = envelopeRequest ? { ...requestedEncoderOpts, ...envelopeRequest } : requestedEncoderOpts;

    // 1c. Pay a native-coin SEND's recipient with a real output (its OP_RETURN moves
    // no value), once even if the caller supplied it. Folded before every fee and
    // the donation, where sendToken puts it, so both routes build one output order.
    const withNativeOut = withNativePaymentOutput({ actionData, descriptor, encoderOpts });

    // 2. Automatic donation settings are local. Read and reconcile them before
    // starting the three independent remote quotes below.
    let settingsSnapshot = null;
    try { settingsSnapshot = await vault.settings.get(); } catch { settingsSnapshot = null; }
    if (adsReservationOf(settingsSnapshot)) {
        try { settingsSnapshot = (await reconcileAdsReservation({ vault })) ?? settingsSnapshot; } catch { /* the snapshot stands */ }
    }

    // 2a. Native fee, oracle fee, and the ADS rate do not depend on each other's
    // answers. Start them together, then merge their outputs in the same native,
    // oracle order used by the former serial pipeline so the encoder sees the
    // identical options and builds identical bytes.
    const [feeResult, oracleResult, adsResult] = await Promise.allSettled([
        applyNativeFeePreflight({
            sdk, actionData, encoderOpts: withNativeOut, source, signal,
        }),
        applyOracleFeePreflight({
            sdk, actionData, encoderOpts: withNativeOut, signal,
        }),
        resolveAdsPayout({ settings: settingsSnapshot, chainId, chainRegistry, sdk, signal }),
    ]);
    // Preserve the former serial pipeline's visible error precedence even when
    // more than one independent quote fails in the same review attempt.
    if (feeResult.status === 'rejected') throw feeResult.reason;
    if (oracleResult.status === 'rejected') throw oracleResult.reason;
    if (adsResult.status === 'rejected') throw adsResult.reason;
    const feePreflight = feeResult.value;
    const oraclePreflight = oracleResult.value;
    const initialAdsPlan = adsResult.value;
    let quotedEncoderOpts = feePreflight.encoderOpts;
    if (oraclePreflight.oracleFeeQuote) {
        const baseOutputCount = Array.isArray(withNativeOut.customOutputs)
            ? withNativeOut.customOutputs.length
            : 0;
        const oracleOutputs = Array.isArray(oraclePreflight.encoderOpts.customOutputs)
            ? oraclePreflight.encoderOpts.customOutputs.slice(baseOutputCount)
            : [];
        const withoutOracleHints = { ...quotedEncoderOpts };
        delete withoutOracleHints.oracleFeeAddress;
        delete withoutOracleHints.oracleFeeGiveCoin;
        delete withoutOracleHints.oracleFeeGiveTick;
        delete withoutOracleHints.oracleFeeFiatCode;
        delete withoutOracleHints.oracleFeeGetCoin;
        quotedEncoderOpts = {
            ...withoutOracleHints,
            customOutputs: [
                ...(Array.isArray(withoutOracleHints.customOutputs)
                    ? withoutOracleHints.customOutputs
                    : []),
                ...oracleOutputs,
            ],
        };
    }

    // 3. Automatic donation, side-effect-free: when the wallet-wide queue is
    // due, the build below tries the transaction WITH the donation output so
    // it is inside the previewed and signed PSBT, and without it when the
    // address cannot cover it. The queue moves only on broadcast success. Only
    // a mainnet send on the mainnet network carries it, and none while another
    // pending send holds the claim on the queue (a claim whose owner is gone
    // is judged against its PendingTx first, so it never holds it for good).
    let plannedAds = initialAdsPlan;

    // 3a. Bytes built with the donation cannot drop it later, so the queue is
    // claimed now, before the build, as a review claim: a second confirm
    // composed meanwhile (another coin, another window) plans without it. A
    // claim that cannot be taken (held elsewhere, the queue paid, a refused
    // write) means this review carries no donation. The claim goes back on
    // every exit that leaves these bytes without it (a failed or aborted
    // build, the unaffordable rebuild, a refusal below) and through the
    // returned release when the review is abandoned; Approve takes it over.
    let adsClaimId = null;
    if (plannedAds?.canSubmit && claimAds) {
        const claimId = newAdsReservationId('ads-review');
        let claimed = false;
        try {
            claimed = await reserveAdsPayout({
                vault,
                id: claimId,
                fiat: plannedAds.donationFiat,
                currency: plannedAds.currency,
                chainId,
                review: true,
            });
        } catch {
            claimed = false;
        }
        if (claimed) {
            adsClaimId = claimId;
            plannedAds = { ...plannedAds, reservationId: claimId };
        } else {
            plannedAds = withoutAdsPayout(plannedAds, 'reserved');
        }
    }
    // Never fails the compose: a claim left by a refused write lapses on its own.
    const releaseAdsClaim = async () => {
        if (!adsClaimId) return;
        const reservationId = adsClaimId;
        adsClaimId = null;
        try { await releaseAdsReservation({ vault, reservationId }); } catch { /* it lapses after its grace */ }
    };

    // 3b. The protocol fee must ride the transaction that carries the
    // ACTION, which on the two-phase lane is the phase-2 REVEAL, not the
    // phase-1 commit this function builds. Leaving it on phase 1 spends the fee
    // on a transaction with no action and the action is rejected for not paying
    // it - on LTC/DOGE, where native is the only fee lane, that was every
    // DEPLOY and every large FILE, gated publish or multi-recipient SEND.
    //
    // The fee output is still HANDED to the build below. On the chunk
    // lane the encoder does not emit it on the commit, but it does fold its
    // value (and its reveal-side byte cost) into the script output the reveal
    // spends, and that reservation is the only thing that lets the reveal
    // afford it. Removing it from the build was the first cut and it
    // made every chunked native-fee action unbalanced ("Outputs are spending
    // more than Inputs") once the quote outgrew the commit's incidental slack.
    //
    // So only the EXPECTED-OUTPUT set drops it, below: the §5.3.2 check must
    // describe the phase-1 transaction as it actually is, and that transaction
    // does not carry the output. Which transaction pays it is decided after the
    // build from the encoding the encoder chose, so no prediction can be wrong.
    const feeOutput = nativeFeeOutputOf(feePreflight.quote);

    // 4. Encode to the ONE PSBT the modal previews and the signer signs.
    // D-7: give the encoder the spender address so it can build the tx:
    //  - `sourceAddress` (SDK-side only, not on the wire) makes the SDK select the
    //    funding UTXOs BY ADDRESS. Without it the encoder selects by `pubkey`, which
    //    the utxo-tracker cannot resolve to a script ("has no matching Script").
    //  - `change` is the address the leftover value returns to; the spender is the
    //    change sink. Without it the encoder refuses to build ("CHANGE_ADDRESS_REQUIRED"
    //    rather than burn the change as fee). An explicit change in encoderOpts wins
    //    (the spread below overrides this default).
    // The quote taken moments ago is the one thing that makes an
    // "address has no coin" failure actionable ("it needs about 20 DOGE"), and
    // this is the last frame that still has it. Stamp it on the way out so the
    // form's message can say the amount.
    // Named rather than inlined so `revealOpts` below can state the change
    // address the encoder was ACTUALLY given, defaults included.
    //
    // Affordability of a due donation is the encoder's answer, not a guess:
    // the first build carries it, and any refusal rebuilds without it, so the
    // send's own error (if any) is what the user sees. Everything below reads
    // the options and plan of the build that succeeded.
    const withSourceDefaults = (opts) => ({
        ...(source ? { sourceAddress: source, change: source } : {}),
        ...opts,
    });
    const buildEncoded = (opts) => sdk.encoder.createTx({
        ...(bareNativePayment ? {} : { data: createResult.actionString }),
        ...withSourceDefaults(opts),
    });
    const releaseEncodedInputs = async (value) => {
        const reservationId = value?.reservation?.id;
        if (!reservationId || typeof sdk.encoder.releaseInputs !== 'function') return;
        try { await sdk.encoder.releaseInputs(reservationId); } catch { /* Let the reservation lapse. */ }
    };
    let encoded;
    let finalEncoderOpts;
    let adsPlan;
    try {
        ({ encoded, encoderOpts: finalEncoderOpts, plan: adsPlan } = await createTxWithAdsFallback({
            plan: plannedAds,
            encoderOpts: quotedEncoderOpts,
            signal,
            build: buildEncoded,
        }));
    } catch (err) {
        await releaseAdsClaim();
        throw annotateEncoderFeeRequirement(err, feePreflight.quote);
    }
    // Rebuilt without the donation (the address could not cover it): these
    // bytes do not pay it, so the next review may.
    if (!adsPlan?.canSubmit) await releaseAdsClaim();
    let transactionVsizes;
    try {
        transactionVsizes = encodedFeeRateInfo(encoded);
    } catch (err) {
        await releaseAdsClaim();
        await releaseEncodedInputs(encoded);
        throw new Error(`The composed transaction fee could not be verified: ${err.message}`);
    }
    const chosenFeePerKb = finalEncoderOpts?.feePerKb;
    if (transactionVsizes.some((transaction) => !meetsFeeRate(transaction, chosenFeePerKb))) {
        const retryFeePerKb = scaledFeePerKb(chosenFeePerKb, transactionVsizes);
        const expectedSizeRoles = transactionVsizes.map((transaction) => transaction.role).join(',');
        await releaseEncodedInputs(encoded);
        const retryEncoderOpts = { ...finalEncoderOpts, feePerKb: retryFeePerKb };
        try {
            encoded = await buildEncoded(retryEncoderOpts);
            finalEncoderOpts = retryEncoderOpts;
            transactionVsizes = encodedFeeRateInfo(encoded);
        } catch (err) {
            await releaseAdsClaim();
            await releaseEncodedInputs(encoded);
            throw annotateEncoderFeeRequirement(err, feePreflight.quote);
        }
        if (transactionVsizes.map((transaction) => transaction.role).join(',') !== expectedSizeRoles
            || transactionVsizes.some((transaction) => !meetsFeeRate(transaction, chosenFeePerKb))) {
            await releaseAdsClaim();
            await releaseEncodedInputs(encoded);
            throw new ComposedFeeRateError(
                chosenFeePerKb / 1000,
                bestAdjustedFeeRate(transactionVsizes),
            );
        }
    }
    const builtEncoderOpts = withSourceDefaults(finalEncoderOpts);

    // From here the encoder holds this build's inputs for its reservation window.
    // A refusal below (an incomplete envelope, a compression report that does not
    // match, an unspendable reveal) ends the compose before any confirm surface can
    // hand the release back, so every refusal gives the inputs back itself;
    // otherwise the next compose on a one-coin address fails "all candidate
    // inputs are reserved" for five minutes.
    const heldReservationId = encoded?.reservation?.id;
    const refuseAfterBuild = async (err) => {
        await releaseAdsClaim();
        if (heldReservationId && typeof sdk.encoder.releaseInputs === 'function') {
            try { await sdk.encoder.releaseInputs(heldReservationId); } catch { /* the reservation lapses on its own */ }
        }
        throw err;
    };

    // A TAPROOT envelope rides this lane as a pair: the commit PSBT, the reveal
    // PSBT and the recovery record all go to the signer, and a pair missing one
    // is refused before the modal opens. Keyed off the encoder's answer, not the request.
    try { assertCompleteEnvelope(encoded, actionData?.action); } catch (err) { await refuseAfterBuild(err); }
    const envelope = isEnvelopePair(encoded) ? encoded.envelope : null;

    // What the PSBT just built really carries, compression included. Everything
    // below that describes these bytes - the confirm string, the carrier
    // allowance, what the reveal is rebuilt from - reads THIS, not the request.
    let carried;
    try {
        carried = bareNativePayment
            ? { actionString: null, rawData: builtEncoderOpts.rawData ?? null, compressed: false }
            : carriedPayloadOf(createResult.actionString, builtEncoderOpts.rawData, encoded.compression);
    } catch (err) { await refuseAfterBuild(err); }

    // Now that the encoder has answered, place the fee output.
    // A chunk encoding means the action rides a reveal, so the fee rides it too
    // and the submit path emits it there; anything else carries the action in
    // the transaction just built, which already contains the output.
    const deferredFeeOutput = feeOutput && !bareNativePayment && isChunkEncoding(encoded.encoding)
        ? feeOutput
        : null;

    // solved this for the protocol fee and for nothing else, and the gap is a
    // money leak rather than a rejection: on the chunk lane the encoder emits NO custom
    // output on the commit (it folds each one's value and reveal-side byte cost into the
    // script output), and the reveal is built by the submit path, which was handed only
    // the fee. So every OTHER custom output - a Mode B dispenser's oracle usage fee
    //, an ADS donation, a native payment output - was paid for by the commit's
    // reservation and then burned as miner fee on the reveal, because nothing emitted it.
    // Measured on Litecoin regtest 2026-07-31: a Mode B dispenser reserved 0.05005464 LTC
    // in its carrier and the reveal spent all of it as fee, so the oracle was not paid and
    // the create indexed `invalid: ORACLE_ADDRESS (missing oracle fee output)`.
    // The WHOLE set is handed along, fee included, so the reveal emits what the commit
    // reserved. Placement is still read off the encoding the encoder chose, never
    // predicted.
    const deferredOutputs = !bareNativePayment && isChunkEncoding(encoded.encoding)
        ? (Array.isArray(finalEncoderOpts.customOutputs) ? finalEncoderOpts.customOutputs.slice() : [])
        : [];

    // The phase-2 REVEAL is built fresh by the submit path, from ITS OWN
    // encoder opts - which on the prebuilt path are the submit flow's, not the
    // ones that built these previewed bytes. So the commit's change went to the
    // rotated internal address above and the reveal's surplus sweep (P2SH) or
    // floor pad (P2WSH) went back to the spending address, defeating the
    // rotation and reusing the address on chain. Carry what the reveal has to
    // agree with, the same way the deferred outputs already ride along. Null off
    // the chunk lane, where there is no reveal.
    //
    // rawData is the STORED payload, which after a compression pass is the
    // deflated bytes and not the ones handed over. The reveal re-derives the
    // carrier chunks from script.compile([actionString, rawData]) and must
    // reproduce the commit's exactly; rebuilding it from the uncompressed
    // payload under a compressed marker produces a carrier that hashes to
    // nothing the commit created, so the commit is broadcast and can never be
    // spent. Refuse instead of composing that, if the encoder compressed but
    // withheld the bytes: unspendable-after-broadcast is not recoverable.
    if (isChunkEncoding(encoded.encoding) && carried.compressed && carried.rawData === null) {
        await refuseAfterBuild(new Error(
            'The action encoded in the transaction does not match what you approved.'));
    }
    const revealOpts = isChunkEncoding(encoded.encoding)
        ? {
            change: builtEncoderOpts.change ?? null,
            rawData: carried.rawData ?? builtEncoderOpts.rawData ?? null,
        }
        : null;

    const adsOutput = adsOutputOf(adsPlan);
    // A bare payment expects NO carrier leg. The encoder still reports
    // 'OP_RETURN' as its encoding (every downstream single-tx branch keys off
    // that), so the encoding is deliberately not taken from the response here:
    // passing it through would let the matcher wave through one OP_RETURN
    // output that this transaction must not contain. Null tightens the check.
    // The expected set describes the phase-1 transaction as it actually is, so
    // it must drop EVERY output the commit reserved and the reveal emits, not
    // just the protocol fee. `deferredOutputs` above is that whole set (the
    // chunk lane defers all of customOutputs), and it is subtracted here from
    // the same values that decided the deferral, so the two cannot drift.
    // Getting this wrong is now a rejection rather than a leak: the output-set
    // check fails closed on an unconsumed requirement, so a chunk-lane action
    // whose deferred outputs stayed in the expected set would be flagged as
    // tamper on every deploy, large FILE, gated publish and Mode B dispenser.
    const deferredFromExpected = [
        ...deferredOutputs,
        ...(deferredFeeOutput ? [deferredFeeOutput] : []),
    ];
    const remainingCustomOutputs = deferredFromExpected.reduce(
        (opts, out) => withoutCustomOutput(opts, out),
        finalEncoderOpts,
    ).customOutputs;
    // The envelope's commit output pays the tapscript the reveal spends. It is
    // expected at the exact address and value the recovery record names, so the
    // output-set check refuses a commit that funds anything else.
    const expectedCustomOutputs = envelope
        ? [
            ...(Array.isArray(remainingCustomOutputs) ? remainingCustomOutputs : []),
            { address: envelope.commitAddress, value: envelope.commitValue },
        ]
        : remainingCustomOutputs;
    // The action string these PSBT bytes carry: the wallet's composed string
    // unless the encoder's transparent FILE compression rewrote the COMPRESSION
    // field, in which case it is the string the encoder wrote and reported.
    //
    // Stating the composed string instead made every compressible FILE upload
    // refuse itself as tampered. Re-deriving the written string LOCALLY was the
    // withdrawn remedy: it clears the confirm check and leaves the reveal
    // rebuilding from the uncompressed payload, so the commit broadcasts and
    // nothing can spend it. What makes the substitution safe is that the stored
    // payload now travels with it (`carried.rawData` -> `revealOpts.rawData`),
    // so the reveal reproduces the commit's carrier byte for byte. The encoder's
    // claim is verified against this wallet's own string in carriedPayloadOf,
    // never taken on trust.
    const encodedActionString = carried.actionString;
    const expectedOutputs = buildExpectedOutputs({
        customOutputs: expectedCustomOutputs,
        encoding: bareNativePayment ? null : encoded.encoding,
        adsOutput,
        // D-24: a P2SH/P2WSH/MULTISIGN payload larger than one on-chain
        // chunk is carried by SEVERAL data-carrier outputs; the tamper check
        // derives how many to allow from the payload size, so a real contract
        // DEPLOY (or large FILE / gated publish) is not falsely flagged. Byte
        // length, not char length, since the base64 CODE can push the payload
        // past a chunk boundary that char length would under-count.
        //
        // The encoder chunks the COMPILED push, script.compile([action, rawData]),
        // so a payload-carrying action (FILE upload, artwork/TIS attach, gated
        // publish, label sync) needs its rawData counted too. Sizing off the
        // action alone allowed two carriers where a 2 KB file needs five, and
        // checkOutputSet flagged the surplus three as outputs the user never
        // approved - before the confirm modal could open.
        payloadByteLen: bareNativePayment || !createResult?.actionString
            ? undefined
            // The STORED payload where compression rewrote it (carriedPayloadOf has
            // already refused a report claiming more bytes than the wallet handed
            // over), with the reported-length clamp below still standing as the
            // second bound: the encoder is the artifact this allowance polices, so
            // its own numbers may only ever tighten it.
            : compiledPayloadByteLen(
                encodedActionString,
                carried.rawData ?? builtEncoderOpts.rawData,
                encoded.compression),
    });
    const encoderReservationId = encoded.reservation?.id;
    const releaseInputs = encoderReservationId
        && typeof sdk.encoder.releaseInputs === 'function'
        ? sdk.encoder.releaseInputs.bind(sdk.encoder, encoderReservationId)
        : undefined;
    // One release for an abandoned review: the donation claim (which never
    // throws, so a refused settings write cannot turn Reject into an error) and
    // the encoder's held inputs. Present whenever either is held. After Approve
    // took the claim over it no longer names the held claim, so a late call
    // leaves the send's claim alone.
    const releaseEncoderInputs = adsClaimId || releaseInputs
        ? async () => {
            await releaseAdsClaim();
            return releaseInputs ? releaseInputs() : undefined;
        }
        : undefined;
    const hasEveryTransactionSize = !isChunkEncoding(encoded.encoding) || transactionVsizes.length > 1;
    const networkFeeVsize = hasEveryTransactionSize && transactionVsizes.length > 0
        ? transactionVsizes.reduce((sum, transaction) => sum + transaction.adjustedVsize, 0)
        : null;
    const rawVsize = hasEveryTransactionSize && transactionVsizes.length > 0
        ? transactionVsizes.reduce((sum, transaction) => sum + transaction.rawVsize, 0)
        : null;

    return {
        // Null on the bare-payment path: there is no action, and callers must
        // branch rather than be handed a plausible-looking empty string.
        // Post-compression, so it is the string these PSBT bytes really carry:
        // it is what the confirm checks compare against and what the submit path
        // re-declares on the prebuilt lane.
        actionString: encodedActionString,
        // The string before the encoder's compression pass, which is the one the
        // envelope carrier binding rule must be handed beside the original bytes.
        approvedActionString: bareNativePayment ? null : createResult.actionString,
        action: bareNativePayment ? null : createResult.action,
        version: bareNativePayment ? null : createResult.version,
        bareNativePayment,
        psbt: encoded.psbt,
        encoding: bareNativePayment ? null : encoded.encoding,
        // §5.3.2 check 3 needs the redeem scripts create_tx committed to, and
        // this is the only place they exist: the verifier fails CLOSED when
        // they are missing (SCRIPTS_MISSING), by design, so dropping them here
        // did not weaken the check - it made every chunk-lane action
        // unsendable. A three-recipient SEND is past one OP_RETURN, so it
        // takes the P2SH lane, and the confirm pipeline refused it with "The
        // action encoded in the transaction does not match what you approved."
        // before the modal ever opened. Every unit test around the check
        // passed its own scripts in, so nothing saw the gap; the UI-driven
        // regtest round trip did, immediately.
        carrierScripts: Array.isArray(encoded.carrierScripts) ? encoded.carrierScripts : [],
        quote: feePreflight.quote,
        // Which lane this PSBT actually pays its protocol fee through. Stated
        // rather than inferred because the dry run's verdict DEPENDS on it: the
        // XCHAIN mode debits the payer's balance and the native mode pays a coin
        // output, so asking the wrong question gets a confident wrong answer
        // (measured: "invalid: insufficient funds (FEE)" for an action the same
        // endpoint calls valid when asked in native mode).
        // Read off the QUOTE, not off encoderOpts: applyNativeFeePreflight
        // deliberately strips `payFeeInNativeCoin` from the opts it returns once
        // the fee has become a real output, so the flag is gone by this point
        // and reading it there quietly yields false - which is how the first
        // version of this fix looked right and changed nothing on screen. A
        // quote exists exactly when a coin fee was priced and attached.
        payFeeInNativeCoin: !!feePreflight.quote,
        // Present when the protocol fee was moved off this PSBT and on
        // to the reveal the submit path builds. The confirm surface still shows
        // the fee (it reads the quote); this tells the submit path where to put
        // it without re-quoting.
        deferredFeeOutput,
        // Every output the phase-1 transaction reserved value for but did not emit, so
        // the submit path can emit them all on the reveal. Supersedes deferredFeeOutput,
        // which it contains; that field stays for callers built against alone.
        deferredOutputs,
        // What the phase-2 reveal must be built with to agree with this
        // commit. Null off the chunk lane.
        revealOpts,
        // TAPROOT only: the reveal the encoder built against `psbt`, signed
        // byte-identically on Approve before the commit is broadcast.
        revealPsbt: envelope ? encoded.revealPsbt : null,
        // TAPROOT only: the recovery record the submit path persists before the
        // commit goes out, since the key-path cancel cannot be rebuilt without it.
        envelope,
        oracleFeeQuote: oraclePreflight.oracleFeeQuote,
        adsPlan,
        expectedOutputs,
        releaseEncoderInputs,
        encoderOpts: finalEncoderOpts,
        // The encoder's transparent-compression report, so the submit path can
        // hand it back to the success screen. Every non-watcher publish now
        // goes through this lane, and the result envelope is the only route
        // from here to `storedSizeSummary`; without it the screen silently
        // shows nothing, which hides the one number the feature exists to
        // surface (how many bytes the user actually paid to store). Already
        // validated above by `carriedPayloadOf`, which refuses a report that
        // contradicts the approved action, so carrying it widens nothing.
        compression: encoded.compression ?? null,
        transactionVsizes,
        networkFeeVsize,
        rawVsize,
    };
}
