// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The coins a saved upload adds to a part that was funded too low. All sums are
// in base units. `lack` is what the part misses when it spends its own coin
// alone, room for a change output included; `costs` prices one more input.

import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { hash160 } from '../signers/verifyInputSignatures.js';
import { LEGACY_INPUT_VBYTES, walletShape } from './uploadMethod.js';

// What the encoder charges for a wrapped input when it is not given the key.
const KEYLESS_WRAPPED_INPUT_BYTES = 289;

/** Name a coin by its outpoint. */
export const coinKey = (coin) => `${String(coin.txid).toLowerCase()}:${Number(coin.vout)}`;

/**
 * The coins a saved upload still needs beside what it set aside: each signed pair
 * that waits to be sent, or to be numbered, spends its own coin and the added ones.
 * `except` names parts that are built again, whose old pair no longer counts.
 */
export function savedPairCoins(record, except = []) {
    const wave = record?.wave ?? record;
    return (wave?.pieces ?? []).flatMap((piece, position) => (
        piece.resend && piece.txid && !piece.actionIndex && !except.includes(piece.index)
            ? [wave.fundingOutputs[position], ...(piece.added ?? [])] : []
    ));
}

/**
 * The one rule for which coins an upload never adds: those another send holds, those
 * any upload set aside, and those any saved pair spends. `sentBy` leaves out a hold
 * the named transaction of this very upload placed.
 */
export function coinsInUse({ held, uploads, record, except = [], sentBy = '' }) {
    const others = uploads.filter(({ id }) => id !== record.id);
    return new Set([
        ...held.filter((coin) => !sentBy || coin.sentBy !== sentBy),
        ...[...others, record].flatMap((upload) => (upload.wave ?? upload).fundingOutputs ?? []),
        ...others.flatMap((upload) => savedPairCoins(upload)),
        ...savedPairCoins(record, except),
    ].map(coinKey));
}

const sum = (coins) => coins.reduce((total, coin) => total + Number(coin.value), 0);

// Is this address the wrapped SegWit one of its own key? Its input is smaller than
// that of any other base58 address.
function isWrapped({ address, publicKey } = {}) {
    try {
        const hash = bytesToHex(base58check(sha256).decode(address).slice(1));
        return hash === hash160(`0014${hash160(publicKey)}`);
    } catch {
        return false;
    }
}

/** What one more coin adds to a commit, and the floors and sizes the encoder prices it by. */
export function topUpCosts({ descriptor, source, rate, outputFloor, feeFloor = 0, lane }) {
    const wrapped = isWrapped(source);
    const shape = walletShape(descriptor, wrapped ? { ...source, addressType: 'p2sh-p2wpkh' } : source);
    const segwit = descriptor?.addressTypes?.includes('p2wpkh') === true;
    const inputBytes = segwit ? shape.input : LEGACY_INPUT_VBYTES;
    return {
        input: Math.ceil(rate * inputBytes),
        floor: outputFloor,
        feeFloor,
        inputBytes,
        // A witness adds its marker to the frame; a data output is a Taproot or a P2SH one.
        overhead: inputBytes < LEGACY_INPUT_VBYTES ? 11 : 10,
        legBytes: lane === 'envelope' ? 43 : 32,
        rate,
        // The transaction that sets coins aside names only the address.
        ...(wrapped ? { funding: {
            input: Math.ceil(rate * KEYLESS_WRAPPED_INPUT_BYTES), inputBytes: KEYLESS_WRAPPED_INPUT_BYTES, overhead: 10,
        } } : {}),
    };
}

/**
 * The output floor that spreads `spare` over the data outputs of a commit, so the
 * second transaction pays back what is too small for a change output of its own.
 */
export function floorWithSpare(legs, spare) {
    const ordered = [...legs].sort((a, b) => a - b);
    let left = spare;
    for (let count = 1; ; count += 1) {
        const step = ((ordered[count] ?? Infinity) - ordered[count - 1]) * count;
        if (left < step) return ordered[count - 1] + Math.floor(left / count);
        left -= step;
    }
}

// What spending `coins` takes from the address, null when they do not cover the
// part. Change under the floor cannot be paid out. `lack` is a sum, or a function
// that names all a count of coins has to bring.
function takenBy(coins, lack, costs) {
    const needed = typeof lack === 'function' ? lack(coins.length) : lack + coins.length * costs.input;
    const left = sum(coins) - needed;
    if (left < 0) return null;
    return left >= costs.floor
        ? { coins, taken: sum(coins) - left, change: left } : { coins, taken: sum(coins), change: 0 };
}

function pickFrom(coins, lack, costs) {
    const ordered = coins.filter((coin) => Number(coin.value) > costs.input)
        .sort((a, b) => Number(a.value) - Number(b.value));
    let best = null;
    for (const coin of ordered) {
        const pick = takenBy([coin], lack, costs);
        if (pick && (!best || pick.taken < best.taken)) best = pick;
    }
    for (let count = 2; !best && count <= ordered.length; count += 1) {
        best = takenBy(ordered.slice(-count), lack, costs);
    }
    return best;
}

/** The fewest coins that cover a part, confirmed ones first, or null. */
export function pickCoins(coins, lack, costs) {
    return pickFrom(coins.filter((coin) => Number(coin.confirmations) >= 1), lack, costs)
        ?? pickFrom(coins, lack, costs);
}

/**
 * The coins of every short part, each spending the change of the one before, and the
 * ones left `free`; null when they run out. Change that is not at the address yet is
 * named by the position of the part that pays it (`from`).
 */
export function pickAll(coins, lacks, costs) {
    let free = coins;
    const picks = [];
    for (const [from, lack] of lacks.entries()) {
        const pick = pickCoins(free, lack, costs);
        if (!pick) return null;
        picks.push(pick);
        free = free.filter((coin) => !pick.coins.includes(coin));
        if (pick.change > 0) free = [...free, { value: pick.change, confirmations: 0, from }];
    }
    return { picks, free };
}
