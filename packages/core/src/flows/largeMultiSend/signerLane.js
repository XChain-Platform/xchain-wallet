// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { compiledPayloadByteLen } from '../envelopeSelection.js';
import {
    LargeMultiSendSignerCapabilityError,
    signerSupportsChunkReveal,
    signerSupportsEnvelopeReveal,
} from '../signerCapability.js';
import { automaticEncodingForPayload } from '../uploadMethod.js';

// Device signers can sign a single OP_RETURN carrier but not a P2SH/P2WSH
// reveal or an envelope reveal, the same split submitWithSigner draws. A job
// is refused before it is stored or funded when one of its batches will need
// such a reveal, and each data commit is checked again on its actual encoding
// before it is signed, so a device never signs a commit whose reveal it cannot
// sign.

function isChunkEncoding(encoding) {
    const normalized = String(encoding || '').toUpperCase();
    return normalized === 'P2SH' || normalized === 'P2WSH';
}

function refuse(signer, carrier) {
    let signerKind;
    try { signerKind = signer?.kind; } catch { signerKind = undefined; }
    throw new LargeMultiSendSignerCapabilityError({
        carrier,
        signerKind: typeof signerKind === 'string' ? signerKind : undefined,
    });
}

/**
 * Whether a data-carrier batch still needs a P2SH/P2WSH reveal signed: its
 * stored commit is a chunk encoding with no reveal yet, or it is unsigned and
 * its action is too large for the encoder's default OP_RETURN lane.
 *
 * @param {{ state?: string, encoding?: string, revealTxHex?: string, actionString?: string }} batch
 * @returns {boolean}
 */
export function batchNeedsChunkReveal(batch) {
    if (isChunkEncoding(batch?.encoding)) return !batch.revealTxHex;
    if ((batch?.state ?? 'planned') !== 'planned') return false;
    const bytes = compiledPayloadByteLen(String(batch.actionString ?? ''), null, null);
    return automaticEncodingForPayload(bytes) !== 'OP_RETURN';
}

/**
 * Refuse a job its signer cannot finish, before it is stored, reconciled or
 * funded.
 *
 * @param {object} signer
 * @param {{ carrier?: string, batches?: Array<object> }} job
 */
export function assertSignerCanRunJob(signer, job) {
    if (job?.carrier === 'envelope') {
        if (!signerSupportsEnvelopeReveal(signer)) refuse(signer, 'envelope');
        return;
    }
    if (signerSupportsChunkReveal(signer)) return;
    const batches = Array.isArray(job?.batches) ? job.batches : [];
    if (batches.some(batchNeedsChunkReveal)) refuse(signer, 'data');
}

/**
 * Refuse a composed data commit before it is signed when its encoding needs a
 * reveal the signer cannot sign. Throwing leaves the batch planned, so the job
 * resumes with a capable signer.
 *
 * @param {object} signer
 * @param {string} encoding
 */
export function assertSignerCanSignCommit(signer, encoding) {
    if (isChunkEncoding(encoding) && !signerSupportsChunkReveal(signer)) refuse(signer, 'data');
}
