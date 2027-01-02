// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// uploadFunds: what an address must hold to send every transaction of one file
// upload, and whether a balance covers it. Pure, so the forms and their tests
// judge the same sums.
//
// A need is the network fee of all transactions plus the coins they park on the
// way: the commit funds the reveal and the reveal's own change output
// (xchain-encoder data_outputs.js and script_hash_legs.js). Two figures leave
// here beside `fee`, the amount of the form's Network fee line: `need`, that fee
// with the parked coins, the sum to name, and `minimum`, the least the address
// must hold: the same sum for the bytes left after compression, and for parts
// funded in several waves the dearest moment, since a wave spends what the one
// before returned. The encoder never asks for less, so only a balance under
// `minimum` is short.

import {
    automaticEncodingForPayload,
    legacySourceVbytes,
    multipartPairSizes,
    pairSizesForSource,
    standardPairParts,
    uploadMethodSizes,
    walletShape,
    UPLOAD_METHOD_TAPROOT,
} from './uploadMethod.js';
import { multipartQuoteLanes } from './multipartQuoteLanes.js';
import { piecePayloadBytes, planMultipartFileBySize, quoteMultipartFile } from './multipartFilePlan.js';
import { multipartWaveRanges } from './multipartWaves.js';

/** The coins a single upload parks beside its fees, returned by the reveal. */
function parkedCoins({ method, encoding, compiledBytes, shape, lanes, perByte }) {
    if (encoding === 'OP_RETURN') return 0;
    if (method === UPLOAD_METHOD_TAPROOT) {
        return lanes.envelope.outputFloor * (lanes.envelope.revealPad ? 2 : 1);
    }
    const floor = lanes.standard.outputFloor;
    const { commit, reveal } = standardPairParts(compiledBytes, shape);
    const legs = Math.round((commit - shape.overhead - shape.input - shape.change) / 32);
    const revealFee = Math.ceil(perByte * reveal);
    return Math.max(legs * floor, revealFee) + floor - revealFee;
}

/**
 * The need of an upload that fits one transaction or one commit and reveal.
 *
 * @param {object} args
 * @param {string} args.method                 'taproot' or 'standard'
 * @param {object} args.descriptor
 * @param {object | string | null} [args.source]  the address that pays
 * @param {number} args.perByte                fee rate in base units per (v)byte
 * @param {number} args.compiledBytes          the payload the form prices
 * @param {number} [args.leastCompiledBytes]   the payload after compression, when smaller
 * @param {number} [args.inputs]               coins the first transaction spends
 * @param {number} [args.extraVbytes]          transactions that follow the upload, such as an artwork's LINK
 * @returns {{ fee: number, need: number, minimum: number } | null}  null when this method cannot carry it
 */
export function singleUploadNeed({
    method, descriptor, source = null, perByte, compiledBytes, leastCompiledBytes = compiledBytes,
    inputs = 1, extraVbytes = 0,
}) {
    if (!(perByte > 0)) return null;
    const shape = walletShape(descriptor, source);
    const lanes = multipartQuoteLanes({ descriptor });
    const extraFee = Math.ceil(perByte * extraVbytes);
    const total = (bytes) => {
        const vbytes = uploadMethodSizes({ compiledBytes: bytes, descriptor, source })[method];
        if (!Number.isFinite(vbytes)) return null;
        const fee = Math.ceil(perByte * (vbytes + extraVbytes + (inputs - 1) * shape.input));
        const encoding = automaticEncodingForPayload(bytes);
        const parked = parkedCoins({ method, encoding, compiledBytes: bytes, shape, lanes, perByte });
        // The reveal returns the parked coins, so they can pay for what follows it.
        return { fee, need: fee + Math.max(0, parked - extraFee) };
    };
    const priced = total(compiledBytes);
    const least = total(Math.min(leastCompiledBytes, compiledBytes));
    return priced && least ? { ...priced, minimum: least.need } : null;
}

// One funding transaction: one coin in, one output per piece and the change.
function fundingVbytes({ pieces, descriptor, source }) {
    const shape = walletShape(descriptor);
    return shape.overhead + shape.input + legacySourceVbytes(source, descriptor) + shape.change * (pieces + 1);
}

/** The fee of the transactions that fund the pieces of a multi-part quote. */
export function multipartFundingFee({ quote, descriptor, source = null, perByte }) {
    return quote.fundingFee ?? Math.ceil(perByte * fundingVbytes({ pieces: quote.parts + 1, descriptor, source }));
}

/** The most coins an upload in several waves needs at one moment, at fees without any margin. */
function dearestWave({ quote, plan, pairBytes, descriptor, source, perByte }) {
    // The publisher sends the parts first and the manifest, first in the quote, last.
    const inSendOrder = ([manifest, ...parts]) => [...parts, manifest];
    const outputs = inSendOrder(quote.outputs);
    const payloads = inSendOrder(piecePayloadBytes(plan));
    let spent = 0;
    let most = 0;
    for (const { from, to } of multipartWaveRanges(plan.parts.length)) {
        spent += perByte * fundingVbytes({ pieces: to - from + 1, descriptor, source });
        let parked = 0;
        let fees = 0;
        for (let piece = from; piece <= to; piece += 1) {
            parked += outputs[piece];
            fees += perByte * pairBytes(payloads[piece]);
        }
        most = Math.max(most, spent + parked);
        spent += fees;
    }
    return Math.floor(Math.max(most, spent));
}

/** One multi-part quote plus the funding transactions it leaves out. */
function multipartTotals({ carrier, descriptor, source, perByte, bytes, meta, gate, compression }) {
    const lanes = multipartQuoteLanes({ descriptor });
    const sizes = pairSizesForSource(multipartPairSizes(descriptor), source, descriptor);
    const plan = planMultipartFileBySize(bytes, meta, { carrier, gate, compression });
    const quote = quoteMultipartFile(plan, perByte, lanes[carrier], sizes);
    const need = quote.fundingTotal + multipartFundingFee({ quote, descriptor, source, perByte });
    const pairBytes = carrier === 'envelope' ? sizes.envelopePairVbytes : sizes.standardPairBytes;
    const minimum = quote.fundingFee === undefined
        ? need
        : dearestWave({ quote, plan, pairBytes, descriptor, source, perByte });
    return { parts: plan.parts.length, fee: quote.fee, need, minimum };
}

/**
 * The need of a multi-part upload, every part, its manifest and the
 * transactions that fund them included.
 *
 * @param {object} args
 * @param {string} args.method
 * @param {object} args.descriptor
 * @param {object | string | null} [args.source]  the address that pays
 * @param {number} args.perByte
 * @param {number} args.pricedBytes    the stored size the form's quote splits
 * @param {number} [args.leastBytes]   the stored size after compression, when smaller
 * @param {number} [args.extraVbytes]  transactions that follow the upload
 * @param {object} [args.meta]         the name, type, title and memo the manifest carries
 * @param {object | null} [args.gate]  the gate the form's quote is given
 * @param {string} [args.compression]  the manifest's compression field
 * @returns {{ fee: number, need: number, minimum: number } | null}
 */
export function multipartUploadNeed({
    method, descriptor, source = null, perByte, pricedBytes, leastBytes = pricedBytes, extraVbytes = 0,
    meta = {}, gate = null, compression = '1',
}) {
    if (!(perByte > 0)) return null;
    const carrier = method === UPLOAD_METHOD_TAPROOT ? 'envelope' : 'standard';
    const shared = { carrier, descriptor, source, perByte, meta, gate, compression };
    const priced = multipartTotals({ ...shared, bytes: pricedBytes });
    if (priced.parts < 2) return null;
    // What compression leaves may fit one part; its piece and the manifest still cost that much.
    const least = leastBytes < pricedBytes ? multipartTotals({ ...shared, bytes: leastBytes }) : priced;
    // The form's fee line adds what follows, so the need does too. What the
    // reveals return can pay for it, so `minimum` leaves it out.
    const extraFee = Math.ceil(perByte * extraVbytes);
    return { fee: priced.fee + extraFee, need: priced.need + extraFee, minimum: Math.min(least.minimum, priced.minimum) };
}

/**
 * The largest file, in bytes, a balance covers in a single upload, or null
 * when not even one byte fits or when what one upload can carry ends before
 * the balance does: a larger file then goes up in parts, at a price not asked
 * here. `needFor` must not fall as the size grows.
 *
 * @param {object} args
 * @param {number} args.balance
 * @param {number} args.below                         a size already known not to fit
 * @param {(bytes: number) => number | null} args.needFor  null for a size the method cannot carry
 * @returns {number | null}
 */
export function largestCoveredFile({ balance, below, needFor }) {
    let fits = 0;
    let over = below;
    while (over - fits > 1) {
        const middle = Math.floor((fits + over) / 2);
        const need = needFor(middle);
        if (need !== null && need <= balance) fits = middle;
        else over = middle;
    }
    return fits > 0 && needFor(over) !== null ? fits : null;
}
