// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { bech32IdentityKey } from '../../airdrop/bech32IdentityKey.js';

/**
 * Where each SEND version keeps its outputs, as field positions in the
 * action text. `count` is the length with the last memo written. Mirrors the
 * SDK's formats, because `@xchain-wallet/core` ships without the SDK.
 */
export const SEND_WIRE_LAYOUTS = {
    0: { count: 6,  outputs: [{ tick: 2, amount: 3, destination: 4, memo: 5 }] },
    1: { count: 8,  outputs: [{ tick: 2, amount: 3, destination: 4, memo: 7 },
                              { tick: 2, amount: 5, destination: 6, memo: 7 }] },
    2: { count: 9,  outputs: [{ tick: 2, amount: 3, destination: 4, memo: 8 },
                              { tick: 5, amount: 6, destination: 7, memo: 8 }] },
    3: { count: 10, outputs: [{ tick: 2, amount: 3, destination: 4, memo: 5 },
                              { tick: 6, amount: 7, destination: 8, memo: 9 }] },
};

/**
 * The SDK's `isPosNum`, the gate every output of its own SEND reader passes:
 * a bare decimal above zero, with no sign, no exponent and no surrounding
 * whitespace. The shape alone settles "above zero", since a string of digits
 * is zero exactly when none of them is 1-9, so no JS number is involved.
 *
 * @param {unknown} v
 */
export function isWireAmount(v) {
    const s = String(v);
    return /^\d+(\.\d+)?$/.test(s) && /[1-9]/.test(s);
}

// Every trimmed spelling the platform reads as version 0 to 3. A longer text, a
// quoted one or an empty one is not a version there, and every field moves.
const SEND_VERSION = /^(?:[+0]?[0-3]|[0-3]\.|-0)$/;

/**
 * A token name in capitals. Only a to z change: the platform matches names
 * without regard to case, but a character that merely capitalizes to a Latin
 * letter belongs to another name.
 *
 * @param {unknown} name
 */
export function upperTicker(name) {
    return String(name ?? '').replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}

/**
 * Whether an output pays one of `addresses`. Case is ignored only for a segwit
 * address; two older addresses that differ in case are two addresses.
 *
 * @param {{ destination: string }} output
 * @param {string[]} addresses
 */
export function outputPays(output, addresses) {
    const paid = bech32IdentityKey(output.destination);
    return paid !== '' && addresses.some((address) => bech32IdentityKey(address) === paid);
}

/**
 * The outputs of a SEND, or null when the text is not one the wallet can
 * read with certainty.
 *
 * The SDK drops the empty fields at the end of an action, so a SEND without
 * a last memo is exactly one field shorter than its layout. No other length
 * is accepted: a pipe inside a memo shifts every field after it, and an
 * amount must never stand beside another output's token or address.
 *
 * Pass the text as the network carries it. The platform trims each field but
 * never normalizes it, and normalizing here would change names and addresses.
 *
 * @param {string[]} segments the action text split at its pipes
 * @returns {Array<{tick: string, amount: string, destination: string, memo: string}> | null}
 */
export function readSendOutputs(segments) {
    if (String(segments[0] || '').trim().toUpperCase() !== 'SEND') return null;
    const version = String(segments[1] || '').trim();
    if (!SEND_VERSION.test(version)) return null;
    const layout = SEND_WIRE_LAYOUTS[Number(version)];
    if (segments.length !== layout.count && segments.length !== layout.count - 1) return null;
    const outputs = [];
    for (const map of layout.outputs) {
        const tick = upperTicker(segments[map.tick]).trim();
        const amount = String(segments[map.amount] || '');
        const destination = String(segments[map.destination] || '').trim();
        // Not trimmed first: the SDK does not trim an amount either.
        if (!isWireAmount(amount) || !tick || !destination) return null;
        outputs.push({ tick, amount, destination, memo: String(segments[map.memo] || '').trim() });
    }
    return outputs;
}
