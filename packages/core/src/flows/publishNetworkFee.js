// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The network fee of a publish in several parts. Each part is a funding
// transaction and the one that spends it, both priced from the part's own bytes.

import { displayRateToPerByte, satsToCoinDecimal } from './feeEstimate.js';
import { FUNDING_INPUTS, sourceShape } from './largeMultiSend/jobCost.js';
import { multipartOutputFloor } from './multipartQuoteLanes.js';
import { standardPairParts } from './uploadMethod.js';

const CHUNK_BYTES = 476;
const FEE_OUTPUT_BYTES = 34;

/** What one part pays the network: its funding transaction and the one that spends it. */
function pairFee({ compiledBytes, shape, rate, outputFloor, paidInCoin }) {
    const { commit, reveal } = standardPairParts(compiledBytes, shape);
    const charged = (bytes) => Math.ceil(rate * bytes);
    if (!paidInCoin) return charged(commit) + charged(reveal);
    // Each carrier output holds its own share of the spend, at the output floor or
    // above. A lone one also holds the protocol fee, so it needs no padding.
    let shares = 0;
    let padded = 0;
    for (let left = compiledBytes; left > 0; left -= CHUNK_BYTES) {
        const share = charged(standardPairParts(Math.min(left, CHUNK_BYTES) - 4, shape).reveal - shape.change);
        shares += share;
        padded += Math.max(share, outputFloor);
    }
    const held = (compiledBytes > CHUNK_BYTES ? padded : shares)
        + charged(FEE_OUTPUT_BYTES) + Math.max(0, charged(reveal) - padded);
    // What is left over comes back as change, unless it is under the output floor.
    const revealFee = charged(reveal + FEE_OUTPUT_BYTES);
    return charged(commit) + (held - revealFee >= outputFloor ? revealFee : held);
}

/**
 * Estimate the network fee of the parts still to be sent, at the rate on the
 * page. Null when a size or the rate is unknown.
 *
 * @param {object} args
 * @param {number[] | null | undefined} args.payloadBytes  compiled bytes of each part to send
 * @param {boolean} args.paidInCoin  the protocol fee is an output of the part
 * @param {string | { address?: string } | null | undefined} args.from
 * @param {object | null | undefined} args.descriptor
 * @param {{ unit?: string, rateValue?: number | string } | null | undefined} args.feeEstimate
 * @returns {{ sats: number, coinAmount: string } | null}
 */
export function publishNetworkFee({ payloadBytes, paidInCoin, from, descriptor, feeEstimate }) {
    const rateValue = Number(feeEstimate?.rateValue);
    if (!Array.isArray(payloadBytes) || !payloadBytes.length || !descriptor?.coin || !feeEstimate?.unit) return null;
    if (!payloadBytes.every((bytes) => Number.isSafeInteger(bytes) && bytes > 0)) return null;
    const rate = displayRateToPerByte(feeEstimate.unit, rateValue);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    const source = sourceShape(from, descriptor);
    const priced = {
        // The balance may be spread over a few coins, so each part allows for them.
        shape: { ...source, input: source.input * FUNDING_INPUTS },
        rate, paidInCoin,
        outputFloor: multipartOutputFloor({ descriptor }),
    };
    const sats = payloadBytes.reduce((sum, compiledBytes) => sum + pairFee({ compiledBytes, ...priced }), 0);
    return { sats, coinAmount: satsToCoinDecimal(sats) };
}
