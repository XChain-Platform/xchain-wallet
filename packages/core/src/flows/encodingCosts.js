// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { displayRateToPerByte, satsToCoinDecimal } from './feeEstimate.js';
import { estimateSigopAdjustedVsize } from './txVsize.js';
import { explicitEncodingPairSizes, uploadMethodSizes } from './uploadMethod.js';

const MAGIC_BYTES = 4;
const CHUNK_DATA_BYTES = 476;
const MULTISIGN_DATA_BYTES = 60;
const P2WSH_OUTPUT_BYTES = 43;
const MULTISIGN_OUTPUT_BYTES = 114;
const SCRIPT_HASH_TRAILER_BYTES = 26;
const MARKER_OUTPUT_BYTES = 20;

function compactSizeLen(n) {
    if (n < 0xfd) return 1;
    if (n <= 0xffff) return 3;
    return 5;
}

function pushPrefixLen(n) {
    if (n < 0x4c) return 1;
    if (n <= 0xff) return 2;
    if (n <= 0xffff) return 3;
    return 5;
}

function walletShape(descriptor) {
    const segwit = Array.isArray(descriptor?.addressTypes) && descriptor.addressTypes.includes('p2wpkh');
    return segwit
        ? { input: 68, change: 31, overhead: 11 }
        : { input: 148, change: 34, overhead: 10 };
}

function pieces(total, size) {
    const out = [];
    for (let left = total; left > 0; left -= size) out.push(Math.min(left, size));
    return out;
}

function p2wshPairVbytes(payloadBytes, descriptor) {
    const shape = walletShape(descriptor);
    const chunks = pieces(payloadBytes, CHUNK_DATA_BYTES);
    const commit = shape.overhead + shape.input + (chunks.length * P2WSH_OUTPUT_BYTES) + shape.change;
    let witnessBytes = 2;
    for (const chunk of chunks) {
        const witnessScript = pushPrefixLen(chunk) + chunk + SCRIPT_HASH_TRAILER_BYTES;
        witnessBytes += 1 + (1 + 72) + (1 + 33) + compactSizeLen(witnessScript) + witnessScript;
    }
    const nonWitnessBytes = 10 + (41 * chunks.length) + MARKER_OUTPUT_BYTES + shape.change;
    return commit + nonWitnessBytes + Math.ceil(witnessBytes / 4) + 8;
}

function multisignVbytes(payloadBytes, descriptor) {
    const shape = walletShape(descriptor);
    const chunks = Math.ceil(payloadBytes / MULTISIGN_DATA_BYTES);
    const rawVbytes = shape.overhead + shape.input + shape.change + (chunks * MULTISIGN_OUTPUT_BYTES);
    // Count each bare CHECKMULTISIG output as 20 legacy sigops, scaled by four.
    return estimateSigopAdjustedVsize({ weight: rawVbytes * 4, sigopCost: chunks * 80 });
}

/**
 * Estimated total miner-counted size of each carrier for one payload. Pair
 * methods include both transactions. The shared upload sizer supplies the
 * engine-mirrored OP_RETURN, P2SH and Taproot sizes; the remaining explicit
 * carriers use the same constants and sigop adjustment as the encoder.
 */
export function encodingMethodSizes({ payloadBytes, descriptor } = {}) {
    if (!Number.isFinite(payloadBytes) || payloadBytes <= 0) return {};
    const shared = uploadMethodSizes({ compiledBytes: payloadBytes, descriptor });
    const pairs = explicitEncodingPairSizes({ compiledBytes: payloadBytes, descriptor });
    const automatic = shared.standard;
    const chunks = Math.ceil((payloadBytes + MAGIC_BYTES) / CHUNK_DATA_BYTES);
    const adjusted = (vbytes, sigopCost) => (
        Number.isFinite(vbytes)
            ? estimateSigopAdjustedVsize({ weight: vbytes * 4, sigopCost })
            : null
    );
    return {
        automatic: adjusted(automatic, payloadBytes + MAGIC_BYTES > 80
            ? chunks * 4
            : 0),
        OP_RETURN: payloadBytes + MAGIC_BYTES <= 80 ? adjusted(shared.standard, 0) : null,
        P2SH: adjusted(pairs.p2sh, chunks * 4),
        P2WSH: adjusted(p2wshPairVbytes(payloadBytes, descriptor), Math.ceil(payloadBytes / CHUNK_DATA_BYTES)),
        MULTISIGN: multisignVbytes(payloadBytes, descriptor),
        TAPROOT: adjusted(pairs.taproot, 1),
    };
}

/** Price every encoding from one local size pass and the form's current rate. */
export function estimateEncodingCosts({ payloadBytes, descriptor, feeEstimate } = {}) {
    const sizes = encodingMethodSizes({ payloadBytes, descriptor });
    const rateValue = Number(feeEstimate?.rateValue);
    const perByte = feeEstimate?.unit && Number.isFinite(rateValue) && rateValue > 0
        ? displayRateToPerByte(feeEstimate.unit, rateValue)
        : null;
    return Object.fromEntries(Object.entries(sizes).map(([encoding, vbytes]) => {
        if (!Number.isFinite(vbytes)) return [encoding, null];
        if (!Number.isFinite(perByte) || perByte <= 0) return [encoding, { vbytes }];
        const sats = Math.ceil(perByte * vbytes);
        return [encoding, { vbytes, sats, coinAmount: satsToCoinDecimal(sats) }];
    }));
}
