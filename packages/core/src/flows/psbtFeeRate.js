// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { rawTxid, readSignedRawTx } from '../signers/verifySignedTx.js';
import { sigopAdjustedVsize } from './txVsize.js';
import { Transaction } from 'bitcoinjs-lib';
import { displayRateToPerByte, fetchNativeSendFeeTiers } from './feeEstimate.js';

function bytesToHex(bytes) {
    let out = '';
    for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
    return out;
}

function hexToBytes(hex) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
        throw new Error('PSBT contains invalid hexadecimal data');
    }
    const bytes = new Uint8Array(hex.length / 2);
    for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes;
}

function psbtBytes(value) {
    const compact = typeof value === 'string' ? value.trim() : '';
    if (/^70736274ff/i.test(compact)) return hexToBytes(compact);
    if (!/^cHNid/i.test(compact)) return null;
    const binary = typeof atob === 'function'
        ? atob(compact)
        : Buffer.from(compact, 'base64').toString('binary');
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

class Cursor {
    constructor(bytes) {
        this.bytes = bytes;
        this.offset = 0;
    }

    take(length) {
        if (!Number.isSafeInteger(length) || length < 0 || length > this.bytes.length - this.offset) {
            throw new Error('PSBT is truncated');
        }
        const value = this.bytes.subarray(this.offset, this.offset + length);
        this.offset += length;
        return value;
    }

    uintLE(length) {
        const bytes = this.take(length);
        let value = 0n;
        for (let index = bytes.length - 1; index >= 0; index -= 1) {
            value = (value << 8n) | BigInt(bytes[index]);
        }
        return value;
    }

    compactSize() {
        const first = Number(this.uintLE(1));
        if (first < 0xfd) return first;
        const width = first === 0xfd ? 2 : first === 0xfe ? 4 : 8;
        const value = this.uintLE(width);
        if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('PSBT length is too large');
        return Number(value);
    }

    map() {
        const items = [];
        while (true) {
            const keyLength = this.compactSize();
            if (keyLength === 0) return items;
            items.push({ key: this.take(keyLength), value: this.take(this.compactSize()) });
        }
    }
}

function mapValue(items, type) {
    return items.find((item) => item.key.length === 1 && item.key[0] === type)?.value ?? null;
}

function witnessPrevout(value) {
    const cursor = new Cursor(value);
    const amount = cursor.uintLE(8);
    const script = cursor.take(cursor.compactSize());
    if (cursor.offset !== value.length) throw new Error('PSBT witness UTXO has trailing data');
    return { value: amount, script };
}

function nonWitnessPrevout(value, input) {
    const txHex = bytesToHex(value);
    if (rawTxid(txHex) !== input.prevTxHash) {
        throw new Error('PSBT non-witness UTXO does not match its input');
    }
    const previous = readSignedRawTx(txHex).tx.outputs[input.prevTxIndex];
    if (!previous) throw new Error('PSBT input names a missing previous output');
    return { value: previous.valueSat, script: hexToBytes(previous.scriptPubKeyHex) };
}

function renderedSats(value) {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString();
}

function unsignedTxAt(cursor) {
    if (bytesToHex(cursor.take(5)) !== '70736274ff') throw new Error('PSBT magic is invalid');
    const unsignedBytes = mapValue(cursor.map(), 0x00);
    if (!unsignedBytes) throw new Error('PSBT has no unsigned transaction');
    return unsignedBytes;
}

// The size of a P2PKH unlocking script: a signature push and a compressed key push.
const SIGNATURE_FILLER = `48${'00'.repeat(72)}21${'00'.repeat(33)}`;

/**
 * The transaction a PSBT holds, before anything is signed. `filled` puts bytes of a
 * signature's size into every input, for a reader that only prices signed bytes.
 */
export function unsignedTxHex(psbtHex, { filled = false } = {}) {
    const bytes = unsignedTxAt(new Cursor(hexToBytes(psbtHex)));
    if (!filled) return bytesToHex(bytes);
    const cursor = new Cursor(bytes);
    let out = bytesToHex(cursor.take(4));
    const from = cursor.offset;
    const inputs = cursor.compactSize();
    out += bytesToHex(bytes.subarray(from, cursor.offset));
    for (let index = 0; index < inputs; index += 1) {
        out += bytesToHex(cursor.take(36));
        cursor.take(cursor.compactSize());
        out += (SIGNATURE_FILLER.length / 2).toString(16) + SIGNATURE_FILLER + bytesToHex(cursor.take(4));
    }
    return out + bytesToHex(cursor.take(bytes.length - cursor.offset));
}

function psbtFeeParts(value) {
    const bytes = psbtBytes(value);
    if (!bytes) return null;
    const cursor = new Cursor(bytes);
    const unsignedBytes = unsignedTxAt(cursor);
    const unsignedHex = bytesToHex(unsignedBytes);
    const parsed = readSignedRawTx(unsignedHex);
    const inputMaps = parsed.tx.inputs.map(() => cursor.map());
    parsed.tx.outputs.forEach(() => cursor.map());
    if (cursor.offset !== bytes.length) throw new Error('PSBT has trailing data');

    const prevouts = inputMaps.map((items, index) => {
        const witness = mapValue(items, 0x01);
        if (witness) return witnessPrevout(witness);
        const nonWitness = mapValue(items, 0x00);
        if (nonWitness) return nonWitnessPrevout(nonWitness, parsed.tx.inputs[index]);
        throw new Error('PSBT input has no previous output');
    });
    const totalIn = prevouts.reduce((sum, prevout) => sum + prevout.value, 0n);
    const totalOut = parsed.tx.outputs.reduce((sum, output) => sum + output.valueSat, 0n);
    const fee = totalIn - totalOut;
    if (fee < 0n) throw new Error('PSBT outputs exceed its inputs');

    return { fee, parsed, prevouts, unsignedBytes };
}

export function psbtFeeRateInfo(value) {
    const parts = psbtFeeParts(value);
    if (!parts) return null;
    const { fee, parsed, prevouts, unsignedBytes } = parts;

    const tx = {
        ins: parsed.tx.inputs.map((_input, index) => ({
            script: hexToBytes(parsed.signatures[index].scriptSigHex),
            witness: parsed.signatures[index].witness.map(hexToBytes),
        })),
        outs: parsed.tx.outputs.map((output) => ({ script: hexToBytes(output.scriptPubKeyHex) })),
        weight: () => unsignedBytes.length * 4,
    };
    return {
        feeSats: renderedSats(fee),
        rawVsize: unsignedBytes.length,
        adjustedVsize: sigopAdjustedVsize(tx, prevouts),
    };
}

/** How many times the wallet's own fast rate a network fee pays before the review warns. */
export const FEE_FAR_ABOVE_RATE = 5;

/**
 * Whether any of these unsigned transactions pays far above the wallet's fast rate.
 * False when its fee cannot be read. Each input counts with a generous signature, so
 * the rate never reads higher than it is.
 *
 * @param {{ psbts: unknown[], messaging?: any, chainId: string, chainRegistry: any }} args
 * @returns {Promise<boolean>}
 */
export async function isFeeFarAboveRate({ psbts, messaging, chainId, chainRegistry }) {
    const tiers = await fetchNativeSendFeeTiers({ messaging, chainId, chainRegistry });
    const fast = displayRateToPerByte(tiers?.unit, tiers?.fast?.rateValue);
    return fast > 0 && psbts.some((psbt) => {
        let parts = null;
        try { parts = psbtFeeParts(psbt); } catch { /* read as unknown */ }
        if (!parts) return false;
        const size = parts.prevouts.reduce((sum, { script }) => sum + (script.length === 23 ? 260 : 110), parts.unsignedBytes.length);
        return Number(parts.fee) > FEE_FAR_ABOVE_RATE * fast * size;
    });
}

function sameUnsignedTransaction(expected, actual) {
    if (expected.version !== actual.version || expected.locktime !== actual.locktime
        || expected.inputs.length !== actual.inputs.length
        || expected.outputs.length !== actual.outputs.length) return false;
    const inputsMatch = expected.inputs.every((input, index) => {
        const other = actual.inputs[index];
        return input.prevTxHash === other.prevTxHash
            && input.prevTxIndex === other.prevTxIndex
            && input.sequence === other.sequence;
    });
    const outputsMatch = expected.outputs.every((output, index) => {
        const other = actual.outputs[index];
        return output.valueSat === other.valueSat
            && output.scriptPubKeyHex === other.scriptPubKeyHex;
    });
    return inputsMatch && outputsMatch;
}

/** Fee and actual signed size for bytes produced from a PSBT. */
export function signedTxFeeRateInfo({ txHex, psbt }) {
    const parts = psbtFeeParts(psbt);
    if (!parts) throw new Error('signed fee-rate check requires a PSBT');
    const signed = readSignedRawTx(txHex);
    if (!sameUnsignedTransaction(parts.parsed.tx, signed.tx)) {
        throw new Error('signed transaction does not match its PSBT');
    }
    const transaction = Transaction.fromHex(txHex);
    const sized = {
        ins: transaction.ins.map((input) => ({
            ...input,
            script: Uint8Array.from(input.script),
            witness: input.witness.map((item) => Uint8Array.from(item)),
        })),
        outs: transaction.outs.map((output) => ({
            ...output,
            script: Uint8Array.from(output.script),
        })),
        weight: () => transaction.weight(),
    };
    return {
        feeSats: renderedSats(parts.fee),
        rawVsize: transaction.virtualSize(),
        adjustedVsize: sigopAdjustedVsize(sized, parts.prevouts),
    };
}

export class SignedFeeRateError extends Error {
    constructor(feePerKb, info) {
        super('The signed reveal does not meet the selected fee rate.');
        this.name = 'SignedFeeRateError';
        this.feePerKb = feePerKb;
        this.info = info;
    }
}

/** Refuse a signed reveal below its selected fee rate. */
export function assertSignedTxMeetsFeeRate({ txHex, psbt, feePerKb }) {
    if (feePerKb == null) return null;
    if (!Number.isSafeInteger(feePerKb) || feePerKb <= 0) {
        throw new RangeError('signed fee-rate check requires a positive integer feePerKb');
    }
    const info = signedTxFeeRateInfo({ txHex, psbt });
    if (!meetsFeeRate(info, feePerKb)) throw new SignedFeeRateError(feePerKb, info);
    return info;
}

export function encodedFeeRateInfo(encoded) {
    const transactions = [];
    let commit = null;
    let reveal = null;
    try { commit = psbtFeeRateInfo(encoded?.psbt); } catch { commit = null; }
    if (commit) transactions.push({ role: 'commit', ...commit });
    try { reveal = psbtFeeRateInfo(encoded?.revealPsbt); } catch { reveal = null; }
    if (reveal) transactions.push({ role: 'reveal', ...reveal });
    return transactions;
}

export function meetsFeeRate(transaction, feePerKb) {
    if (!transaction || !Number.isSafeInteger(feePerKb) || feePerKb <= 0) return true;
    const paid = BigInt(transaction.feeSats);
    const requiredNumerator = BigInt(feePerKb) * BigInt(transaction.adjustedVsize);
    return (paid + 1n) * 1000n >= requiredNumerator;
}

export function scaledFeePerKb(feePerKb, transactions) {
    return transactions.reduce((scaled, transaction) => Math.max(
        scaled,
        Math.ceil(feePerKb * transaction.adjustedVsize / transaction.rawVsize),
    ), feePerKb);
}

function bestAdjustedFeeRate(transactions) {
    const hundredths = transactions.reduce((best, transaction) => {
        const current = (BigInt(transaction.feeSats) * 100n) / BigInt(transaction.adjustedVsize);
        return best === null || current < best ? current : best;
    }, null);
    return Number(hundredths) / 100;
}

export class ComposedFeeRateError extends Error {
    constructor(chosenRate, bestRate) {
        super(`The composed transaction does not meet the chosen fee rate (chosen ${chosenRate} sat/vB; best ${bestRate} sat/vB).`);
        this.name = 'ComposedFeeRateError';
        this.chosenRate = chosenRate;
        this.bestRate = bestRate;
    }
}

/**
 * Rebuild once when sigop-adjusted size misses the selected rate. An output
 * added by the encoder also lowers the rate, so `verify` (throws on a build
 * that does not match the request) runs on every build that misses it, before
 * the miss is retried or reported. A build that meets the rate is returned
 * unverified: checking it stays the caller's job.
 */
export async function buildAtChosenFeeRate({
    encoded,
    encoderOpts,
    build,
    releaseInputs = async () => {},
    verify = () => {},
}) {
    const verifyOrRelease = async (value) => {
        try {
            verify(value);
        } catch (err) {
            await releaseInputs(value);
            throw err;
        }
    };
    let transactionVsizes = encodedFeeRateInfo(encoded);
    const chosenFeePerKb = encoderOpts?.feePerKb;
    if (!transactionVsizes.some((transaction) => !meetsFeeRate(transaction, chosenFeePerKb))) {
        return { encoded, encoderOpts, transactionVsizes };
    }

    await verifyOrRelease(encoded);
    const expectedRoles = transactionVsizes.map((transaction) => transaction.role).join(',');
    const retryEncoderOpts = {
        ...encoderOpts,
        feePerKb: scaledFeePerKb(chosenFeePerKb, transactionVsizes),
    };
    await releaseInputs(encoded);
    const rebuilt = await build(retryEncoderOpts);
    transactionVsizes = encodedFeeRateInfo(rebuilt);
    if (transactionVsizes.map((transaction) => transaction.role).join(',') !== expectedRoles
        || transactionVsizes.some((transaction) => !meetsFeeRate(transaction, chosenFeePerKb))) {
        await verifyOrRelease(rebuilt);
        await releaseInputs(rebuilt);
        throw new ComposedFeeRateError(
            chosenFeePerKb / 1000,
            bestAdjustedFeeRate(transactionVsizes),
        );
    }
    return { encoded: rebuilt, encoderOpts: retryEncoderOpts, transactionVsizes };
}
