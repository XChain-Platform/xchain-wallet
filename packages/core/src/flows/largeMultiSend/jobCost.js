// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { automaticEncodingForPayload, standardPairParts } from '../uploadMethod.js';

// Fund a job in transactions of at most this many batch outputs.
export const MAX_FUNDING_OUTPUTS = 24;
export const FEE_MARGIN = 1.25;

// Mirror the sizes the encoder charges for, which run above the signed sizes.
const TX_OVERHEAD_VBYTES = 10;
const OUTPUT_VBYTES = 43;
const LEGACY_INPUT_VBYTES = 180;
const SEGWIT_INPUT_VBYTES = 69;
const PLANNED_INPUT_VBYTES = 68;
const DATA_OUTPUT_VBYTES = 92;
const CHUNK_BYTES = 476;
const FULL_CHUNK_SPEND_VBYTES = 695;
// Allow for a balance spread over a few coins, which the first wave gathers.
export const FUNDING_INPUTS = 5;
const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{25,35}$/;

function spendsLegacyInput(from, descriptor) {
    if (!descriptor.addressTypes?.includes('p2wpkh')) return true;
    return BASE58_ADDRESS.test(String((typeof from === 'string' ? from : from?.address) ?? ''));
}

/** The input, change and overhead sizes the encoder charges a transaction from this source. */
export function sourceShape(from, descriptor) {
    return {
        overhead: TX_OVERHEAD_VBYTES,
        input: spendsLegacyInput(from, descriptor) ? LEGACY_INPUT_VBYTES : SEGWIT_INPUT_VBYTES,
        change: OUTPUT_VBYTES,
    };
}

/** Count the vbytes a base58 source adds to a commit that the pair sizes price with a segwit input. */
export function legacySourceVbytes(from, descriptor) {
    return descriptor.addressTypes?.includes('p2wpkh') && spendsLegacyInput(from, descriptor)
        ? LEGACY_INPUT_VBYTES - PLANNED_INPUT_VBYTES
        : 0;
}

export function isSingleTransaction(carrier, compiledBytes) {
    return carrier === 'data' && automaticEncodingForPayload(compiledBytes) === 'OP_RETURN';
}

/** Price each funding transaction the job sends, at the chain's fee floor or above. */
export function fundingWaveFees({ batchCount, from, descriptor, rate, feeFloor }) {
    const { overhead, input, change } = sourceShape(from, descriptor);
    const fees = [];
    for (let start = 0; start < batchCount; start += MAX_FUNDING_OUTPUTS) {
        const outputs = Math.min(MAX_FUNDING_OUTPUTS, batchCount - start);
        const inputs = start === 0 ? FUNDING_INPUTS : 1;
        const vbytes = overhead + inputs * input + outputs * OUTPUT_VBYTES + change;
        fees.push(Math.max(Math.ceil(FEE_MARGIN * rate * vbytes), feeFloor));
    }
    return fees;
}

// Bound a chunked batch: change under the output floor stays in the commit fee,
// and the reveal pays its own fee out of the carrier outputs.
function chunkedCost({ compiledBytes, output, from, descriptor, rate, feeFloor, outputFloor }) {
    const { commit, reveal } = standardPairParts(compiledBytes, sourceShape(from, descriptor));
    const chunks = Math.ceil(compiledBytes / CHUNK_BYTES);
    const charged = (vbytes, margin = 1) => Math.max(Math.ceil(margin * rate * vbytes), feeFloor);
    const leastLocked = (chunks + 1) * outputFloor;
    const mostLocked = outputFloor + Math.max(
        chunks * Math.max(charged(FULL_CHUNK_SPEND_VBYTES), outputFloor), charged(reveal),
    );
    const commitFee = charged(commit, FEE_MARGIN);
    const returnsChange = output - mostLocked - charged(commit) >= outputFloor;
    const commitCost = returnsChange
        ? commitFee : Math.min(commitFee + outputFloor, output - leastLocked);
    return commitCost + charged(reveal, FEE_MARGIN);
}

/** Bound the coin one funded batch pays away, given the output that funds it. */
export function batchCost({ carrier, compiledBytes, output, returned, ...priced }) {
    // Count everything the reveal does not pay back to the source as spent.
    if (carrier === 'envelope') return output - returned;
    if (!isSingleTransaction(carrier, compiledBytes)) {
        return chunkedCost({ compiledBytes, output, ...priced });
    }
    const { overhead, input, change } = sourceShape(priced.from, priced.descriptor);
    const vbytes = overhead + input + DATA_OUTPUT_VBYTES + change;
    return Math.max(Math.ceil(FEE_MARGIN * priced.rate * vbytes), priced.feeFloor);
}
