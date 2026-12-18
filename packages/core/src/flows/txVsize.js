// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const OP_0 = 0x00;
const OP_PUSHDATA1 = 0x4c;
const OP_PUSHDATA2 = 0x4d;
const OP_PUSHDATA4 = 0x4e;
const OP_1 = 0x51;
const OP_16 = 0x60;
const OP_HASH160 = 0xa9;
const OP_EQUAL = 0x87;
const OP_CHECKSIG = 0xac;
const OP_CHECKSIGVERIFY = 0xad;
const OP_CHECKMULTISIG = 0xae;
const OP_CHECKMULTISIGVERIFY = 0xaf;
const WITNESS_SCALE_FACTOR = 4;
const BYTES_PER_SIGOP = 20;

function scriptBytes(value, name) {
    if (!(value instanceof Uint8Array)) throw new TypeError(`${name} must be a Buffer or Uint8Array`);
    return value;
}

function readPushLength(bytes, opcode, offset) {
    if (opcode <= 75) return { length: opcode, offset };
    if (opcode === OP_PUSHDATA1) {
        if (offset >= bytes.length) return null;
        return { length: bytes[offset], offset: offset + 1 };
    }
    if (opcode === OP_PUSHDATA2) {
        if (offset + 2 > bytes.length) return null;
        return { length: bytes[offset] | (bytes[offset + 1] << 8), offset: offset + 2 };
    }
    if (opcode === OP_PUSHDATA4) {
        if (offset + 4 > bytes.length) return null;
        const length = bytes[offset]
            + (bytes[offset + 1] * 0x100)
            + (bytes[offset + 2] * 0x10000)
            + (bytes[offset + 3] * 0x1000000);
        return { length, offset: offset + 4 };
    }
    return undefined;
}

function parseScript(value) {
    const bytes = scriptBytes(value, 'script');
    const ops = [];
    let offset = 0;
    while (offset < bytes.length) {
        const opcode = bytes[offset];
        offset += 1;
        const push = readPushLength(bytes, opcode, offset);
        if (push === null) return { complete: false, ops };
        if (push !== undefined) {
            if (push.length > bytes.length - push.offset) return { complete: false, ops };
            const data = bytes.subarray(push.offset, push.offset + push.length);
            ops.push({ opcode, data });
            offset = push.offset + push.length;
        } else {
            ops.push({ opcode, data: null });
        }
    }
    return { complete: true, ops };
}

function countScriptSigops(value, accurate) {
    let total = 0;
    let previous = OP_0;
    for (const { opcode } of parseScript(value).ops) {
        if (opcode === OP_CHECKSIG || opcode === OP_CHECKSIGVERIFY) total += 1;
        if (opcode === OP_CHECKMULTISIG || opcode === OP_CHECKMULTISIGVERIFY) {
            total += accurate && previous >= OP_1 && previous <= OP_16
                ? previous - OP_1 + 1
                : 20;
        }
        previous = opcode;
    }
    return total;
}

function isP2sh(value) {
    const bytes = scriptBytes(value, 'prevout script');
    return bytes.length === 23
        && bytes[0] === OP_HASH160
        && bytes[1] === 20
        && bytes[22] === OP_EQUAL;
}

function lastScriptData(value, pushOnly) {
    const bytes = scriptBytes(value, 'scriptSig');
    const parsed = parseScript(bytes);
    if (!parsed.complete || parsed.ops.length === 0) return null;
    let last = new Uint8Array(0);
    for (const op of parsed.ops) {
        if (pushOnly && op.opcode > OP_16) return null;
        last = op.data ?? new Uint8Array(0);
    }
    return last;
}

function witnessProgram(value) {
    const bytes = scriptBytes(value, 'witness program');
    if (bytes.length < 4 || bytes.length > 42) return null;
    const version = bytes[0] === OP_0
        ? 0
        : bytes[0] >= OP_1 && bytes[0] <= OP_16
            ? bytes[0] - OP_1 + 1
            : -1;
    const length = bytes[1];
    if (version < 0 || length < 2 || length > 40 || length + 2 !== bytes.length) return null;
    return { version, length };
}

function witnessSigops(input, prevoutScript) {
    let programScript = prevoutScript;
    if (isP2sh(prevoutScript)) {
        programScript = lastScriptData(input.script, true);
        if (!programScript) return 0;
    }
    const program = witnessProgram(programScript);
    if (!program || program.version !== 0) return 0;
    if (program.length === 20) return 1;
    if (program.length !== 32 || !Array.isArray(input.witness) || input.witness.length === 0) return 0;
    return countScriptSigops(input.witness[input.witness.length - 1], true);
}

function checkedPrevouts(tx, prevouts) {
    if (!tx || !Array.isArray(tx.ins) || !Array.isArray(tx.outs)) {
        throw new TypeError('tx must be a bitcoinjs-lib Transaction');
    }
    if (!Array.isArray(prevouts) || prevouts.length !== tx.ins.length) {
        throw new TypeError('prevouts must contain one spent output per transaction input');
    }
    return prevouts.map((prevout, index) => ({
        ...prevout,
        script: scriptBytes(prevout?.script, `prevouts[${index}].script`),
    }));
}

export function sigopCost(tx, prevouts) {
    const spent = checkedPrevouts(tx, prevouts);
    let legacy = 0;
    for (const input of tx.ins) legacy += countScriptSigops(input.script, false);
    for (const output of tx.outs) legacy += countScriptSigops(output.script, false);

    let p2sh = 0;
    let witness = 0;
    for (let index = 0; index < tx.ins.length; index += 1) {
        const prevoutScript = spent[index].script;
        if (isP2sh(prevoutScript)) {
            const redeemScript = lastScriptData(tx.ins[index].script, false);
            if (redeemScript) p2sh += countScriptSigops(redeemScript, true);
        }
        witness += witnessSigops(tx.ins[index], prevoutScript);
    }
    return (legacy + p2sh) * WITNESS_SCALE_FACTOR + witness;
}

// Longest low-S DER signature a wallet signer returns, sighash byte included.
const MAX_ECDSA_SIGNATURE_BYTES = 72;

function ecdsaSlackBytes(bytes) {
    const isSignature = bytes?.length >= 9 && bytes.length < MAX_ECDSA_SIGNATURE_BYTES
        && bytes[0] === 0x30 && bytes[1] === bytes.length - 3;
    return isSignature ? MAX_ECDSA_SIGNATURE_BYTES - bytes.length : 0;
}

/**
 * Weight a transaction can gain when its inputs are signed again, because an
 * ECDSA signature shorter than the longest one may come back longer.
 */
export function resigningSlackWeight(tx) {
    let slack = 0;
    for (const input of tx.ins) {
        for (const { data } of parseScript(input.script).ops) slack += ecdsaSlackBytes(data) * WITNESS_SCALE_FACTOR;
        for (const item of Array.isArray(input.witness) ? input.witness : []) slack += ecdsaSlackBytes(item);
    }
    return slack;
}

export function sigopAdjustedVsize(tx, prevouts) {
    checkedPrevouts(tx, prevouts);
    if (typeof tx.weight !== 'function') throw new TypeError('tx must expose weight()');
    return estimateSigopAdjustedVsize({ weight: tx.weight(), sigopCost: sigopCost(tx, prevouts) });
}

export function estimateSigopAdjustedVsize({ weight, sigopCost: cost } = {}) {
    if (!Number.isFinite(weight) || weight < 0 || !Number.isInteger(weight)) {
        throw new TypeError('weight must be a non-negative integer');
    }
    if (!Number.isFinite(cost) || cost < 0 || !Number.isInteger(cost)) {
        throw new TypeError('sigopCost must be a non-negative integer');
    }
    return Math.ceil(Math.max(weight, cost * BYTES_PER_SIGOP) / WITNESS_SCALE_FACTOR);
}
