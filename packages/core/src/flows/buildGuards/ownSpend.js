// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pre-signing checks for transactions a background job asks the encoder to
// build on the wallet's behalf (a funding split, a piece or batch commit).
//
// The encoder is a network service and the signer signs every input of what it
// returns with the source key, so each answer is decoded here and compared with
// what the job asked for before any signature exists: which outpoints it
// spends, and that every output is the wallet's own, a zero-value data output,
// or one the caller has bound itself.

import { sameSats, TamperDetectedError } from '../confirmChecks.js';
import { conservativeTransactionBytes } from '../feeSizeEstimate.js';
import { exactSats } from '../psbtNetworkFee.js';

const MISMATCH = 'The transaction the encoder built does not match what this wallet asked for.';

function refuse(reason, label, details = {}) {
    return new TamperDetectedError(MISMATCH, { reason, label, ...details });
}

/**
 * Decode a PSBT through the SDK, refusing an answer that does not decode.
 *
 * @param {(hex: string) => { inputs?: object[], outputs?: object[] }} decomposePsbt
 * @param {string} psbtHex
 * @param {string} label
 * @returns {{ inputs: object[], outputs: object[] }}
 */
export function decodeBuild(decomposePsbt, psbtHex, label) {
    let decoded = null;
    try { decoded = decomposePsbt(psbtHex); } catch { decoded = null; }
    if (!decoded || !Array.isArray(decoded.inputs) || !Array.isArray(decoded.outputs)
        || decoded.inputs.length === 0 || decoded.outputs.length === 0) {
        throw refuse('build-unreadable', label);
    }
    return decoded;
}

/**
 * Refuse a build that spends anything but the one outpoint the job funded for it,
 * beside the coins the job added to it.
 *
 * @param {{ inputs: object[] }} decoded
 * @param {{ txid: string, vout: number }} outpoint
 * @param {string} label
 * @param {Array<{ txid: string, vout: number }>} [added]
 */
export function assertSpendsOnlyOutpoint(decoded, outpoint, label, added = []) {
    const inputs = decoded.inputs;
    const planned = [outpoint, ...added].every((coin, index) => {
        const txid = String(coin?.txid ?? '').toLowerCase();
        const vout = Number(coin?.vout);
        const input = inputs[index] || {};
        return txid && Number.isInteger(vout)
            && String(input.prevTxHash ?? '').toLowerCase() === txid && input.prevTxIndex === vout;
    });
    if (!planned || inputs.length !== 1 + added.length) {
        throw refuse('spends-unplanned-input', label, { inputCount: inputs.length });
    }
}

function isZeroDataOutput(out) {
    return typeof out?.scriptPubKeyHex === 'string'
        && out.scriptPubKeyHex.toLowerCase().startsWith('6a')
        && sameSats(out.value, 0);
}

/**
 * Refuse a build with any output that is not the wallet's own, a zero-value
 * data output, or one `bound(out, index)` accounts for.
 *
 * @param {{ outputs: object[] }} decoded
 * @param {{ ownAddresses: Iterable<string>, label: string,
 *   bound?: (out: object, index: number) => boolean, boundCount?: number }} args
 *   boundCount, when set, is the exact number of outputs `bound` may account for
 */
export function assertOutputsAccounted(decoded, { ownAddresses, label, bound = () => false, boundCount }) {
    const own = new Set([...(ownAddresses || [])].filter(Boolean).map(String));
    let accepted = 0;
    decoded.outputs.forEach((out, index) => {
        if (out?.address && own.has(String(out.address))) return;
        if (isZeroDataOutput(out)) return;
        if (bound(out, index)) {
            accepted += 1;
            return;
        }
        throw refuse('pays-unrequested-output', label, { index, address: out?.address ?? null });
    });
    if (boundCount !== undefined && accepted !== boundCount) {
        throw refuse('bound-output-count', label, { expected: boundCount, found: accepted });
    }
}

/**
 * Decode a build and refuse it unless it spends only `outpoint` (skipped when
 * null, for a reveal whose inputs the caller binds) and every output is
 * accounted for as in assertOutputsAccounted.
 *
 * @param {{ decomposePsbt: (hex: string) => object, psbtHex: string,
 *   outpoint: { txid: string, vout: number } | null, ownAddresses: Iterable<string>, label: string,
 *   bound?: (out: object, index: number) => boolean, boundCount?: number }} args
 */
export function assertSpendBound({
    decomposePsbt, psbtHex, outpoint, ownAddresses, label, bound, boundCount,
}) {
    const decoded = decodeBuild(decomposePsbt, psbtHex, label);
    if (outpoint !== null) assertSpendsOnlyOutpoint(decoded, outpoint, label);
    assertOutputsAccounted(decoded, { ownAddresses, label, bound, boundCount });
}

/**
 * Refuse, before signing, a funding split that pays anything but the source,
 * leaves out a requested output, or spends an excessive miner fee.
 *
 * @param {{ decomposePsbt: (hex: string) => object, psbtHex: string,
 *   expectedOutputs: Array<{ address: string, value: number }>, ownAddress: string, label: string,
 *   feeRate: number, dustAllowanceSats?: number|string|bigint }} args
 */
export function assertSelfFundingBuild({
    decomposePsbt, psbtHex, expectedOutputs, ownAddress, label, feeRate, dustAllowanceSats = 0,
}) {
    const decoded = decodeBuild(decomposePsbt, psbtHex, label);
    const slots = (expectedOutputs || []).map((out) => ({ ...out, consumed: false }));
    decoded.outputs.forEach((out, index) => {
        if (!out?.address || String(out.address) !== String(ownAddress)) {
            throw refuse('pays-unrequested-output', label, { index, address: out?.address ?? null });
        }
        const slot = slots.find((item) => !item.consumed
            && String(item.address) === String(out.address) && sameSats(item.value, out.value));
        if (slot) slot.consumed = true;
    });
    if (slots.some((slot) => !slot.consumed)) throw refuse('requested-output-missing', label);
    if (!Number.isFinite(feeRate) || feeRate <= 0) throw refuse('fee-rate-missing', label);
    const inputs = decoded.inputs.map((input) => exactSats(input?.value));
    const outputs = decoded.outputs.map((output) => exactSats(output?.value));
    if (inputs.some((value) => value === null)) throw refuse('input-value-unknown', label);
    if (outputs.some((value) => value === null)) throw refuse('output-value-unknown', label);
    const dust = exactSats(dustAllowanceSats);
    if (dust === null) throw refuse('dust-allowance-invalid', label);
    const totalIn = inputs.reduce((sum, value) => sum + value, 0n);
    const totalOut = outputs.reduce((sum, value) => sum + value, 0n);
    if (totalOut > totalIn) throw refuse('outputs-exceed-inputs', label);
    const size = conservativeTransactionBytes(decoded.inputs.length, decoded.outputs.length);
    const ceiling = BigInt(Math.ceil(feeRate * size * 2)) + dust;
    const fee = totalIn - totalOut;
    if (fee > ceiling) {
        throw refuse('fee-over-ceiling', label, { fee: fee.toString(), ceiling: ceiling.toString() });
    }
}
