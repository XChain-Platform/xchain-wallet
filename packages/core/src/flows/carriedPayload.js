// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The encoder's transparent FILE compression rewrites the COMPRESSION field and
// deflates the payload inside create_tx, so the string the wallet composed is
// not the string in the transaction. Both the confirm lane and the atomic
// submit lane read the written string and stored payload from the encoder's
// report, and both verify that report here instead of trusting it.

import { rawDataByteLen } from './envelopeSelection.js';
import { compressionFieldOf, declaresDeflateRaw } from './payloadCompression.js';

// FILE v0's COMPRESSION field index in the full action string, and the encoder's
// own field-setting rule mirrored byte for byte (pad the optional fields up to
// it, then drop the trailing empties). Mirrored rather than imported because the
// encoder is a separate container with no shared module tree; it is used ONLY to
// re-derive the one string the encoder is allowed to have written, never to
// compress anything here.
const COMPRESSION_FIELD_INDEX = 10;
const MISMATCH = 'The action encoded in the transaction does not match what you approved.';

/** Return the FILE action string with only its COMPRESSION field replaced. */
export function withCompressionField(actionString, value) {
    const parts = String(actionString).split('|');
    while (parts.length <= COMPRESSION_FIELD_INDEX) parts.push('');
    parts[COMPRESSION_FIELD_INDEX] = String(value == null ? '' : value);
    while (parts.length > 2 && parts[parts.length - 1] === '') parts.pop();
    return parts.join('|');
}

/**
 * The action string and payload the built PSBT ACTUALLY carries.
 *
 * Stating the composed string made a compressible FILE upload refuse itself as
 * tampered; re-deriving the written one LOCALLY is worse, because a reveal
 * rebuilt from the caller's uncompressed payload cannot reproduce the commit's
 * carrier, stranding the commit. Both halves come from the encoder.
 *
 * The encoder is the artifact the tamper check polices, so its answer is
 * VERIFIED: the written string must be this wallet's own composed string with
 * nothing but the COMPRESSION field set to a codec we know, and the stored
 * payload must be no larger than the bytes handed over. Anything else is an
 * encoder writing something the user did not approve, and throws before any
 * signature.
 *
 * @param {string} composedActionString
 * @param {unknown} suppliedRawData
 * @param {{ compressed?: boolean, data?: string, rawData?: string } | null | undefined} compression
 * @returns {{ actionString: string, rawData: any, compressed: boolean }}
 */
export function carriedPayloadOf(composedActionString, suppliedRawData, compression) {
    if (!compression || compression.compressed !== true) {
        return { actionString: composedActionString, rawData: suppliedRawData, compressed: false };
    }

    const written = typeof compression.data === 'string' ? compression.data : '';
    const code = compressionFieldOf(written);
    if (!written || !declaresDeflateRaw(code)
        || written !== withCompressionField(composedActionString, code)) {
        throw new Error(MISMATCH);
    }

    const stored = typeof compression.rawData === 'string' ? compression.rawData : null;
    if (stored !== null && stored.length > rawDataByteLen(suppliedRawData)) {
        throw new Error(MISMATCH);
    }

    return { actionString: written, rawData: stored, compressed: true };
}
