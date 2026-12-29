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

import { dustThresholdForCoin } from '../sdk/nativeFeePreflight.js';
import { displayRateToPerByte, satsToCoinDecimal } from './feeEstimate.js';
import { FUNDING_INPUTS, sourceShape } from './largeMultiSend/jobCost.js';
import { multipartOutputFloor } from './multipartQuoteLanes.js';
import { standardPairParts } from './uploadMethod.js';

const CHUNK_BYTES = 476;
const FEE_OUTPUT_BYTES = 34;

/** What one part pays the network: its funding transaction and the one that spends it. */
function pairFee({ compiledBytes, shape, rate, feeFloor, outputFloor, paidInCoin }) {
    const { commit, reveal } = standardPairParts(compiledBytes, shape);
    const extra = paidInCoin ? FEE_OUTPUT_BYTES : 0;
    const charged = (bytes) => Math.max(Math.ceil(rate * bytes), feeFloor);
    const revealFee = charged(reveal + extra);
    if (!paidInCoin) return charged(commit) + revealFee;
    // Each carrier output holds its own share of the spend, and what is left
    // over is too small to come back as change below the output floor.
    let held = 0;
    for (let left = compiledBytes; left > 0; left -= CHUNK_BYTES) {
        const share = standardPairParts(Math.min(left, CHUNK_BYTES) - 4, shape).reveal - shape.change;
        held += Math.max(Math.ceil(rate * share), outputFloor);
    }
    const leftOver = Math.max(0, held + Math.ceil(rate * extra) - revealFee);
    return charged(commit) + revealFee + (leftOver < outputFloor ? leftOver : 0);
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
    const feeFloor = dustThresholdForCoin(descriptor.coin);
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(feeFloor)) return null;
    const source = sourceShape(from, descriptor);
    const priced = {
        // The balance may be spread over a few coins, so each part allows for them.
        shape: { ...source, input: source.input * FUNDING_INPUTS },
        rate, feeFloor, paidInCoin,
        outputFloor: multipartOutputFloor({ descriptor }),
    };
    const sats = payloadBytes.reduce((sum, compiledBytes) => sum + pairFee({ compiledBytes, ...priced }), 0);
    return { sats, coinAmount: satsToCoinDecimal(sats) };
}
