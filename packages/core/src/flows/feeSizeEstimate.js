// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Conservative transaction sizes for pre-signing fee ceilings. A legacy
// P2PKH input is about 148 bytes and an output at most about 43 bytes, so these
// bounds over-estimate the wallet's supported script types.
const INPUT_BYTES = 150;
const OUTPUT_BYTES = 45;
const OVERHEAD_BYTES = 12;

export function conservativeTransactionBytes(inputCount, outputCount) {
    if (!Number.isSafeInteger(inputCount) || inputCount < 1
        || !Number.isSafeInteger(outputCount) || outputCount < 1) return null;
    return OVERHEAD_BYTES + INPUT_BYTES * inputCount + OUTPUT_BYTES * outputCount;
}
