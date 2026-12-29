// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export const RBTC_FUNDING_BUDGET = 60;
/** Reserve a generous miner-fee allowance above the live protocol fee. */
export const NATIVE_FEE_NETWORK_ALLOWANCE_SATS = 20_000;
/** Add 25 percent for quote movement between funding and compose. */
export const NATIVE_FEE_FUNDING_HEADROOM = 0.25;

let rbtcFundingReserved = 0;

/**
 * Bound one Bitcoin regtest run. An accidental loop or inflated fixture fails
 * before it can drain the shared miner.
 */
export function fundingAmountForCoin(requested, coin) {
    if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) {
        throw new TypeError('funding amount must be a positive finite number');
    }
    if (coin !== 'RBTC') return requested;

    const next = rbtcFundingReserved + requested;
    if (next > RBTC_FUNDING_BUDGET) {
        throw new RangeError(`Bitcoin regtest funding budget exceeded: requested ${requested} BTC `
            + `after ${rbtcFundingReserved} BTC of ${RBTC_FUNDING_BUDGET} BTC reserved`);
    }
    rbtcFundingReserved = next;
    return requested;
}

/** Size one funding output from a live native protocol-fee quote. */
export function fundingAmountForNativeFeeQuote(quote, {
    networkFeeSats = NATIVE_FEE_NETWORK_ALLOWANCE_SATS,
    headroom = NATIVE_FEE_FUNDING_HEADROOM,
} = {}) {
    const protocolFeeSats = Number(quote?.requiredFeeSats);
    if (quote?.valid !== true || quote.requiredFeeSats == null
        || !Number.isFinite(protocolFeeSats) || protocolFeeSats < 0) {
        throw new TypeError(`native protocol fee was not quoted: ${JSON.stringify(quote)}`);
    }
    if (!Number.isFinite(networkFeeSats) || networkFeeSats < 0) {
        throw new TypeError('network fee allowance must be a non-negative finite number of sats');
    }
    if (!Number.isFinite(headroom) || headroom < 0) {
        throw new TypeError('native fee funding headroom must be a non-negative finite ratio');
    }

    const fundingSats = Math.ceil((protocolFeeSats + networkFeeSats) * (1 + headroom));
    return fundingSats / 1e8;
}

export function resetFundingBudget() {
    rbtcFundingReserved = 0;
}
