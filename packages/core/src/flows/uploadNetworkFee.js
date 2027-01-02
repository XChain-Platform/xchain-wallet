// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The network fee of a whole upload, for the Network fee line of the file
// forms. The speeds price one 250-vbyte send; an upload pays for the real size
// of its file and for every transaction it takes.

import { compiledPayloadByteLen } from './envelopeSelection.js';
import { displayRateToPerByte, satsToCoinDecimal } from './feeEstimate.js';
import { uploadMethodSizes } from './uploadMethod.js';

const SPEEDS = Object.freeze(['low', 'normal', 'fast']);

/** The size of the transaction that links uploaded artwork to its token. */
export function artworkLinkVbytes({ descriptor, coinTicker, source = null }) {
    // An action index is not known before the upload, so each counts ten digits.
    const end = `${coinTicker}|${'9'.repeat(10)}`;
    return uploadMethodSizes({
        compiledBytes: compiledPayloadByteLen(`LINK|0|${end}|${end}`), descriptor, source,
    }).standard || 0;
}

/**
 * One speed or custom estimate priced for `vbytes`, or without an amount while
 * the size is unknown.
 *
 * @param {object | null | undefined} estimate
 * @param {string | undefined} unit
 * @param {number | null} vbytes
 * @param {{ perByte: number, fee: number, extraVbytes: number } | null} [quoted]
 *   a quote in parts is a fee, not a size: at its own rate it is taken as it stands
 */
export function estimateForSize(estimate, unit, vbytes, quoted = null) {
    if (!estimate) return null;
    const rate = displayRateToPerByte(unit, Number(estimate.rateValue));
    const known = Number.isFinite(vbytes) && vbytes > 0 && Number.isFinite(rate) && rate > 0;
    const asQuoted = known && quoted?.perByte === rate;
    const whole = known && !asQuoted ? Math.ceil(rate * vbytes) : null;
    const sats = asQuoted ? quoted.fee + Math.ceil(rate * quoted.extraVbytes) : whole;
    return { ...estimate, sats, coinAmount: known ? satsToCoinDecimal(sats) : null, vsize: known ? vbytes : null };
}

/** Every speed priced for `vbytes`. */
export function tiersForSize(tiers, vbytes, quoted = null) {
    if (!tiers) return null;
    return {
        ...tiers,
        ...Object.fromEntries(SPEEDS.map((speed) => [speed, estimateForSize(tiers[speed], tiers.unit, vbytes, quoted)])),
    };
}
