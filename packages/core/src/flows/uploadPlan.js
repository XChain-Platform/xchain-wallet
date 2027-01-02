// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What finishing a saved upload costs, over every piece and every wave still to go.
// All sums are in base units, and each one is the most it can be.
//
// A piece is `{ index, own, lack, profile }`: the value of its own coin, what it
// misses, and what one built pair of its size showed. Of its commit that is `inputs`,
// `fee` (`exact` when it paid change), `legs` and `legCount`, its data outputs; of
// its reveal `reveal`, the fee, and `backs`, what it pays back.

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { coinKey, pickAll } from './uploadTopUp.js';

// The most inputs the encoder puts in one transaction.
const MOST_INPUTS = 500;
const OUTPUT_BYTES = 43;

const totalOf = (coins) => coins.reduce((total, coin) => total + Number(coin.value), 0);
const coinOf = (value) => ({ value, confirmations: 1 });

/** The largest coins one transaction can take, largest first. */
export const largestFirst = (coins) => [...coins]
    .sort((a, b) => Number(b.value) - Number(a.value)).slice(0, MOST_INPUTS);

// The encoder's own sum for a transaction that pays change beside `legs` bytes of outputs.
const sizeFee = (legs, inputs, { rate, overhead, inputBytes, feeFloor }) => Math.max(
    feeFloor, Math.ceil(rate * (overhead + legs + OUTPUT_BYTES + inputBytes * inputs)),
);

// The fee the built pair paid, for another count of inputs: the encoder's sum when the
// pair paid just that. Its size caps the one that is not sure: with a remainder on top,
// or lifted to the floor with room for more.
function commitFee(profile, inputs, costs) {
    const sized = (count) => sizeFee(profile.legCount * costs.legBytes, count, costs);
    if (profile.exact && sized(profile.inputs) === profile.fee) return sized(inputs);
    const more = inputs - profile.inputs;
    const moved = profile.fee + more * (more > 0 ? costs.input : costs.input - 1);
    const fee = Math.max(costs.feeFloor, moved);
    if (profile.exact && profile.fee > costs.feeFloor) return fee;
    return Math.min(fee, sized(inputs));
}

// What a piece needs from `count` more coins, their own inputs paid for.
const needOf = ({ own, lack, profile }, costs) => (count) => (profile
    ? Math.max(0, profile.legs + commitFee(profile, 1 + count, costs) - own)
    : lack + count * costs.input);

// What a piece uses up for good, and the coins its two transactions pay back.
function piecePrice({ own, profile }, pick, costs) {
    const added = pick?.coins ?? [];
    const spent = own + totalOf(added);
    const counted = pick?.change ?? 0;
    // Nothing is known about a piece no pair could be built for: all it takes may be used up.
    if (!profile) return { cost: spent - counted, back: [] };
    const fees = commitFee(profile, 1 + added.length, costs) + profile.reveal;
    if (pick) {
        // A remainder spread evenly over the data outputs leaves less than one unit each.
        const cost = Math.min(spent, fees + (counted > 0 ? 0 : profile.legCount - 1));
        return { cost, back: profile.backs.map(coinOf) };
    }
    const left = own - profile.legs - (fees - profile.reveal);
    // Change under the floor cannot be paid out and goes to the fee.
    const change = left >= costs.floor ? left : 0;
    return {
        cost: change > 0 ? fees : Math.max(fees, own - profile.legs + profile.reveal),
        back: [change, ...profile.backs].map(coinOf),
    };
}

/**
 * The coins that pay for the next wave, its fee and the coins left after it, or null.
 * One more coin is taken when the remainder is too small to be paid back: it would go
 * to the fee, and how much that is depends on coins that are not there yet.
 */
export function pickFunding(coins, values, pairCosts) {
    const costs = { ...pairCosts, ...pairCosts.funding };
    const needed = values.reduce((total, value) => total + value, 0);
    // A coin that costs more to spend than it holds only takes away.
    const ordered = largestFirst(coins).filter((coin) => Number(coin.value) > costs.input);
    const sum = totalOf(ordered);
    let paid = 0;
    for (let count = 1; count <= ordered.length; count += 1) {
        paid += Number(ordered[count - 1].value);
        const fee = sizeFee(values.length * OUTPUT_BYTES, count, costs);
        const left = paid - needed - fee;
        if (left < costs.floor) continue;
        return { coins: ordered.slice(0, count), fee, free: [...ordered.slice(count), coinOf(left)] };
    }
    const fee = sizeFee(values.length * OUTPUT_BYTES, ordered.length, costs);
    return sum < needed + fee ? null : { coins: ordered, fee: fee + costs.floor, free: [] };
}

/**
 * Walk the whole rest of an upload over `coins`: the `pieces` of this wave, then each
 * later wave. Null when the coins do not reach. `more` is the most the address is ever
 * down by on the way, `cost` what is used up in the end, `planned` and `fundings` what
 * each piece and each later funding transaction has in it.
 *
 * @param {object[]} coins
 * @param {{ pieces: object[], later: object[][], costs: object }} rest
 */
export function walkUpload(coins, { pieces, later, costs }) {
    const short = pieces.filter((piece) => piece.lack > 0);
    const picked = pickAll(coins, short.map((piece) => needOf(piece, costs)), costs);
    if (!picked) return null;
    // Change that is still to come is named by the part that pays it.
    const picks = new Map(short.map((piece, position) => {
        const pick = picked.picks[position];
        const coins = pick.coins.map((coin) => (
            coin.from === undefined ? coin : { ...coin, from: short[coin.from].index }
        ));
        return [piece.index, { ...pick, coins }];
    }));
    const setAside = pieces.reduce((total, piece) => total + piece.own, 0);
    const planned = new Map();
    const fundings = [];
    let { free } = picked;
    let cost = 0;
    const count = (piece, pick) => {
        const price = piecePrice(piece, pick, costs);
        planned.set(piece.index, price.cost);
        cost += price.cost;
        return price.back;
    };
    free = [...free, ...pieces.flatMap((piece) => count(piece, picks.get(piece.index)))];
    let more = picked.picks.reduce((total, pick) => total + pick.taken, 0);
    for (const wave of later) {
        const values = wave.map((piece) => piece.own);
        const funding = pickFunding(free, values, costs);
        if (!funding) return null;
        fundings.push(funding.fee);
        cost += funding.fee;
        more = Math.max(more, cost - setAside + values.reduce((total, value) => total + value, 0));
        free = largestFirst([...funding.free, ...wave.flatMap((piece) => count(piece))]);
    }
    return { picks, planned, fundings, more, cost, setAside, back: Math.max(0, setAside + more - cost) };
}

/** The smallest payment to the address that lets the whole rest go out. */
export function missingForUpload(coins, rest) {
    const covers = (value) => walkUpload([...coins, coinOf(value)], rest) !== null;
    let high = rest.costs.floor;
    while (!covers(high)) high *= 2;
    let low = rest.costs.floor - 1;
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (covers(middle)) high = middle;
        else low = middle;
    }
    return high;
}

/** Name the plan a price belongs to, so an approval of it counts for no other. */
export function planId({ record, address, rate, wave, pieces, more, cost }) {
    return bytesToHex(sha256(utf8ToBytes(JSON.stringify([
        record.id, record.chainId, record.fileHash, address, rate, wave,
        pieces.map(({ index, coin }) => [index, coinKey(coin), String(coin.value)]),
        String(more), String(cost),
    ]))));
}
