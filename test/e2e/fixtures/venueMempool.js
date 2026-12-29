// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Can this venue show a spec an unconfirmed transaction right now?
//
// The decoder is the platform's only mempool store, so a pending payment can be
// seen only while the explorer answers the mempool read and the decoder keeps
// up with its node. Both are asked of the venue at run time. A chain named in a
// spec instead would keep skipping long after its decoder was healthy again.

import { MIN_SEED_MARGIN_SECONDS } from './priceSeed.js';
import { explorerJson, REGTEST_COIN, seedPrices } from './regtest.js';

/**
 * The verdict on one pair of readings: null when a pending payment can be
 * observed, else the measured reason.
 *
 * @param {{ mempool: object, status: object }} readings the explorer's `mempool` and `status` bodies
 * @param {string} coin
 * @returns {string | null}
 */
export function mempoolVerdict({ mempool, status }, coin) {
    if (!Array.isArray(mempool?.data)) return `the ${coin} mempool read answered without a list of rows`;

    const health = status?.decoder_health?.[coin];
    if (health !== 'healthy') return `the ${coin} decoder reports "${health ?? 'nothing'}"`;

    const chain = status?.chain_tip?.[coin];
    const decoded = status?.decoder_tip?.[coin];
    if (typeof chain !== 'number' || typeof decoded !== 'number') {
        return `the ${coin} heights are unknown (chain tip ${chain ?? 'none'}, decoder tip ${decoded ?? 'none'})`;
    }
    if (decoded < chain) {
        return `the ${coin} decoder is ${chain - decoded} block(s) behind its chain (${decoded} of ${chain})`;
    }
    return null;
}

/**
 * Whether the explorer says outright that this chain has no decoder configured,
 * and so no mempool store. Every other bad reading is trouble, not absence.
 */
function hasNoMempoolStore(status, coin) {
    return status?.decoder_health?.[coin] === 'unconfigured';
}

/**
 * Asks the venue, and gives a decoder that is only a block or two behind
 * `waitMs` to catch up. One good pair of readings is enough.
 *
 * @returns {Promise<string | null>} the reason to skip when this chain has no
 *     mempool store, or null to run
 * @throws when the venue has a store and it could not be read in time
 */
export async function mempoolAbsence({
    read = explorerJson, coin = REGTEST_COIN, waitMs = 60_000, pauseMs = 3_000,
} = {}) {
    const deadline = Date.now() + waitMs;
    while (true) {
        let reason;
        try {
            const status = await read('status');
            if (hasNoMempoolStore(status, coin)) return `the ${coin} chain has no mempool store here`;
            reason = mempoolVerdict({ mempool: await read('mempool'), status }, coin);
        } catch (err) {
            reason = err?.message || String(err);
        }
        if (!reason) return null;
        if (Date.now() >= deadline) {
            throw new Error(`this venue should show pending payments and does not: ${reason}, for ${Math.round(waitMs / 1000)}s`);
        }
        await new Promise((resolve) => { setTimeout(resolve, pauseMs); });
    }
}

/** Longer than any spec here holds the miner: the mempool wait, then a silent window. */
const HOLD_SECONDS = 600;

/**
 * Call this right before `pause_mining`. The price keeper refreshes the venue
 * price when its margin runs low and mines a block to do it, which a paused
 * miner still allows, and that block would confirm the payment under test.
 * Topping the price up first leaves the keeper nothing to do during the hold.
 */
export async function pricedForHold() {
    await seedPrices({ minMarginSeconds: MIN_SEED_MARGIN_SECONDS + HOLD_SECONDS });
}
