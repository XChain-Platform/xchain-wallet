// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The spend of a Taproot envelope output: the second transaction of a two-phase
// action reveals the payload by spending a p2tr output through its only leaf,
//
//     OP_0 OP_IF <"XCHN"> <0x00> <payload push 1..n> OP_ENDIF <32-byte key> OP_CHECKSIG
//
// with the witness `<signature> <leaf script> <control block>`. The output's
// internal key is the leaf's own key. The queued broadcast check verifies that
// shape and nothing wider: another leaf, another key, a deeper tree, an annex or
// a signature that is not 64 bytes is not an envelope spend and stays refused.

import { schnorr, secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes, varSlice } from './verifyInputSignatures.js';

// OP_0 OP_IF <push 4 "XCHN"> <push 1 0x00>.
const LEAF_HEAD = '0063045843484e0100';
// OP_ENDIF <push 32> <32 bytes> OP_CHECKSIG.
const LEAF_TAIL = /^6820([0-9a-f]{64})ac$/;
const LEAF_TAIL_HEX_LENGTH = 70;
const LEAF_VERSION = 0xc0;
const MAX_PUSH_BYTES = 520;

/** Tell whether `hex` between two offsets is one or more data pushes and nothing else. */
function isPayload(hex, from, to) {
    const byteAt = (p) => parseInt(hex.slice(p, p + 2), 16);
    let pos = from;
    while (pos < to) {
        const op = byteAt(pos);
        let header;
        let size;
        if (op >= 0x01 && op <= 0x4b) {
            header = 1;
            size = op;
        } else if (op === 0x4c) {
            header = 2;
            size = byteAt(pos + 2);
        } else if (op === 0x4d) {
            header = 3;
            size = byteAt(pos + 2) | (byteAt(pos + 4) << 8);
        } else {
            return false;
        }
        if (size === 0 || size > MAX_PUSH_BYTES) return false;
        pos += (header + size) * 2;
    }
    return pos === to && to > from;
}

/**
 * The key an envelope leaf's OP_CHECKSIG names, or null when the script is not
 * exactly an envelope leaf.
 *
 * @param {string} scriptHex  lower-case hex
 * @returns {string|null}
 */
function envelopeLeafKey(scriptHex) {
    const tailAt = scriptHex.length - LEAF_TAIL_HEX_LENGTH;
    if (tailAt <= LEAF_HEAD.length || !scriptHex.startsWith(LEAF_HEAD)) return null;
    const tail = LEAF_TAIL.exec(scriptHex.slice(tailAt));
    return tail && isPayload(scriptHex, LEAF_HEAD.length, tailAt) ? tail[1] : null;
}

/** The output key and its parity bit for `internalKey` committing to one leaf (BIP341). */
function tweakedKey(internalKey, leafHash) {
    const tweak = schnorr.utils.taggedHash('TapTweak', hexToBytes(internalKey), leafHash);
    const point = secp256k1.Point.fromHex(`02${internalKey}`)
        .add(secp256k1.Point.BASE.multiply(BigInt(`0x${bytesToHex(tweak)}`)));
    const compressed = bytesToHex(point.toBytes(true));
    return { outputKey: compressed.slice(2), parity: parseInt(compressed.slice(0, 2), 16) & 1 };
}

/**
 * Read an input's spending data as an envelope spend. The output key is computed
 * from the leaf and the control block, so it names the one output they can spend.
 *
 * @param {string} scriptSigHex
 * @param {string[]} witness
 * @returns {{ outputKey: string, leafHash: string, leafKey: string }|null}
 */
export function readEnvelopeSpend(scriptSigHex, witness) {
    if (scriptSigHex.length !== 0 || witness.length !== 3) return null;
    const [sigHex, scriptHex, controlHex] = witness;
    const leafKey = envelopeLeafKey(scriptHex);
    if (!leafKey || sigHex.length !== 128 || controlHex.slice(2) !== leafKey) return null;
    const leafHash = schnorr.utils.taggedHash('TapLeaf', hexToBytes(LEAF_VERSION.toString(16) + varSlice(scriptHex)));
    try {
        const { outputKey, parity } = tweakedKey(leafKey, leafHash);
        if (parseInt(controlHex.slice(0, 2), 16) !== (LEAF_VERSION | parity)) return null;
        return { outputKey, leafHash: bytesToHex(leafHash), leafKey };
    } catch {
        return null;
    }
}
