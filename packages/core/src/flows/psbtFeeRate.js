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

export function psbtFeeRateInfo(value) {
    const bytes = psbtBytes(value);
    if (!bytes) return null;
    const cursor = new Cursor(bytes);
    if (bytesToHex(cursor.take(5)) !== '70736274ff') throw new Error('PSBT magic is invalid');
    const globalMap = cursor.map();
    const unsignedBytes = mapValue(globalMap, 0x00);
    if (!unsignedBytes) throw new Error('PSBT has no unsigned transaction');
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
