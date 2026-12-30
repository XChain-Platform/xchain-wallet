// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The confirm pipeline's tamper checks (§5.3.2), for a PSBT the ATOMIC submit
// path built itself.
//
// The in-app confirm flow composes one PSBT, runs assertNoTamper on it and
// signs those exact bytes. A dApp `signAction` (bridge SEND / SWEEP) takes the
// other road: the user approves the intent, then submitWithSigner asks the
// encoder service for a PSBT and signed whatever came back. The encoder is a
// network service, so that was an unchecked signature over bytes nobody had
// compared to the approved action. This runs the same three checks on those
// bytes, between createTx and the signer, against what the wallet itself
// asked the encoder for:
//
//   - every output is one the wallet requested (the recipient, a protocol or
//     oracle fee, the ADS donation), change to the spender, or the carrier;
//     every requested output is present at its exact value;
//   - an inline OP_RETURN carries exactly the action string the wallet made;
//   - chunk-lane carrier scripts hash to the PSBT's outputs and spell the
//     action; a Taproot envelope's reveal spends only the commit and pays only
//     the wallet.
//
// The expected-output set is assembled the way composeForConfirm assembles it,
// so a request that passes the confirm screen's check passes this one. That
// includes transparent FILE compression: the encoder's report is verified by
// the same carriedPayloadOf the confirm lane uses, then the checks read the
// string and payload the PSBT really carries.
// Read-only: it never changes the bytes, so a request that passes signs
// exactly what it signed before.

import { assertNoTamper, buildExpectedOutputs, TamperDetectedError } from './confirmChecks.js';
import { isChunkEncoding } from './nativeFeeLane.js';
import { compiledPayloadByteLen } from './envelopeSelection.js';
import { checkEnvelopeReveal, envelopeRevealRefusalMessage } from './envelopeRevealCheck.js';
import { carriedPayloadOf } from './carriedPayload.js';
import { assertReadsAs, readActionString } from './readBackAction.js';

const MISMATCH = 'The action encoded in the transaction does not match what you approved.';

// The verified string and payload behind a compression report, or a typed refusal.
function carriedOrRefuse(actionString, rawData, compression) {
    if (!actionString) {
        if (compression?.compressed === true) {
            throw new TamperDetectedError(MISMATCH, { reason: 'unrequested-compression' });
        }
        return { actionString, rawData, compressed: false };
    }
    try {
        return carriedPayloadOf(actionString, rawData, compression);
    } catch {
        throw new TamperDetectedError(MISMATCH, { reason: 'compression-mismatch' });
    }
}

/**
 * The action that is built is the one that was approved; anything else throws
 * TamperDetectedError. A bare payment, which carries no string, is compared by
 * its fields.
 *
 * @param {Object} args
 * @param {string} args.approvedActionString
 * @param {{ action: string, params: object }} args.actionData
 * @param {string | null} args.actionString   what will be encoded; null for a bare payment
 */
export function assertActionWasApproved({ approvedActionString, actionData, actionString }) {
    if (actionString === approvedActionString) return;
    if (actionString === null) {
        try {
            assertReadsAs(readActionString(approvedActionString), actionData.action, actionData.params);
            return;
        } catch { /* refused below */ }
    }
    throw new TamperDetectedError(MISMATCH, { reason: 'not-the-approved-action' });
}

/**
 * Throw TamperDetectedError unless `encoded` is the transaction the wallet asked for.
 *
 * @param {Object} args
 * @param {any} args.sdk                            the chain's SDK (wallet.decomposePsbt, decoder.*)
 * @param {{ psbt: string, encoding: string, carrierScripts?: string[], compression?: any, revealPsbt?: string, envelope?: any }} args.encoded
 *   the encoder's create_tx answer
 * @param {string | null} args.actionString         the action string the wallet created; null for a bare payment
 * @param {boolean} args.bareNativePayment
 * @param {Array<{ address: string, value: number | string }>} [args.customOutputs]
 *   every output the wallet asked the encoder to add, read AFTER createTx (the ADS fold appends to the same array)
 * @param {Iterable<string>} args.ownAddresses      the spender and the change address
 * @param {unknown} [args.rawData]                   the payload handed to the encoder, if any
 */
export function assertBuiltActionMatchesIntent({
    sdk, encoded, actionString, bareNativePayment, customOutputs = [], ownAddresses, rawData,
}) {
    if (!encoded || typeof encoded.psbt !== 'string' || encoded.psbt.length === 0) {
        throw new TamperDetectedError(MISMATCH, { reason: 'no-psbt' });
    }
    // A bare payment carries no action string, so any compression report
    // refuses there; an action's report is verified against its own string.
    const carried = carriedOrRefuse(
        bareNativePayment ? null : actionString, rawData ?? null, encoded.compression);
    const own = [...new Set([...(ownAddresses || [])].filter(Boolean).map(String))];
    const requested = Array.isArray(customOutputs) ? customOutputs : [];

    // On the chunk lane the commit carries no custom output: the encoder folds
    // each one's value into the script output and the reveal emits it. So the
    // phase-1 expected set drops them all, exactly as composeForConfirm drops
    // its deferred outputs.
    const chunk = !bareNativePayment && isChunkEncoding(encoded.encoding);
    // The carrier scripts hash the stored payload, so a chunk build reported
    // compressed without those bytes cannot be checked; composeForConfirm
    // refuses the same answer.
    if (chunk && carried.compressed && carried.rawData === null) {
        throw new TamperDetectedError(MISMATCH, { reason: 'compressed-payload-missing' });
    }
    // The TAPROOT label alone makes a pair: the lane check admits TAPROOT only
    // because its reveal is checked below, so a label with no reveal is refused.
    const envelopePair = Boolean(encoded.revealPsbt || encoded.envelope || encoded.encoding === 'TAPROOT');
    if (envelopePair && !(encoded.revealPsbt && encoded.envelope)) {
        throw new TamperDetectedError(MISMATCH, { reason: 'envelope-incomplete' });
    }
    // A reveal pair under any label but TAPROOT is an answer this lane cannot
    // verify: the content checks follow the label, so the pair would go out
    // checked as a carrier it is not.
    if (!bareNativePayment && envelopePair && encoded.encoding !== 'TAPROOT') {
        throw new TamperDetectedError(MISMATCH, { reason: 'envelope-label-mismatch' });
    }
    const envelope = envelopePair ? encoded.envelope : null;
    const expectedCustom = [
        ...(chunk ? [] : requested),
        ...(envelope ? [{ address: envelope.commitAddress, value: envelope.commitValue }] : []),
    ];
    const expected = buildExpectedOutputs({
        customOutputs: expectedCustom,
        encoding: bareNativePayment ? null : encoded.encoding,
        payloadByteLen: bareNativePayment || !actionString
            ? undefined
            : compiledPayloadByteLen(
                carried.actionString,
                carried.rawData ?? rawData ?? null,
                carried.compressed ? encoded.compression : null),
    });

    assertNoTamper({
        psbtHex: encoded.psbt,
        expected,
        ownAddresses: own,
        decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
        actionString: carried.actionString,
        // The raw string extractor, as the confirm lane uses for the wallet's
        // own actions; decodeActionFromPsbt is the co-signer policy decoder.
        decodeActionFromPsbt: (hex) => sdk.decoder.decodeActionStringFromPsbt(hex),
        psbt: encoded.psbt,
        carrierScripts: Array.isArray(encoded.carrierScripts) ? encoded.carrierScripts : [],
        // The payload the wallet handed over, not the stored form: the decoder
        // inflates a compressed push and compares it to these bytes.
        rawData: rawData ?? null,
        rawDataCompressed: carried.compressed,
        network: sdk.config && sdk.config.network,
        verifyCarrierScripts: sdk.decoder?.verifyCarrierScripts,
        rawDataMatches: sdk.decoder?.rawDataMatches,
    });

    if (envelope) {
        const verdict = checkEnvelopeReveal({
            commit: sdk.wallet.decomposePsbt(encoded.psbt),
            reveal: sdk.wallet.decomposePsbt(encoded.revealPsbt),
            envelope,
            ownAddresses: own,
            actionString: carried.actionString,
            // The binding rule reads the composed string, as on the confirm lane.
            approvedActionString: actionString,
            rawData: rawData ?? null,
            decodeRevealAction: () => sdk.decoder.decodeActionFromPsbt(encoded.revealPsbt),
            revealPsbt: encoded.revealPsbt,
            network: sdk.config && sdk.config.network,
            assertEnvelopeCarrierBinding: sdk.decoder?.assertEnvelopeCarrierBinding,
        });
        if (!verdict.ok) {
            throw new TamperDetectedError(envelopeRevealRefusalMessage(verdict.reason),
                { reason: verdict.reason, decodeReason: verdict.decodeReason });
        }
    }
}
