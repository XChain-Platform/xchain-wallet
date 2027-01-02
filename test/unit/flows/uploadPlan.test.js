// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    largestFirst, missingForUpload, pickFunding, planId, walkUpload,
} from '../../../packages/core/src/flows/uploadPlan.js';

const COSTS = {
    input: 68, inputBytes: 68, overhead: 11, legBytes: 43, rate: 1, floor: 500, feeFloor: 100,
};
// A commit of one input pays 165 and one data output of 2000; its reveal keeps 1200 and pays back 800.
const PROFILE = {
    inputs: 1, fee: 165, exact: true, legs: 2000, legCount: 1, reveal: 1200, backs: [800],
};
const coin = (value, vout = value) => ({ txid: 'aa'.repeat(32), vout, value, confirmations: 1 });
const piece = (index, own, lack = 0) => ({ index, own, lack, profile: PROFILE });
const fundingFee = (outputs, inputs) => 11 + 43 * (outputs + 1) + 68 * inputs;

describe('walkUpload', () => {
    it('counts both fees of a part, and nothing that comes back', () => {
        const rest = { pieces: [piece(0, 2000, 165), piece(1, 2900)], later: [], costs: COSTS };
        const walked = walkUpload([coin(9000)], rest);
        expect(Object.fromEntries(walked.planned)).toEqual({ 0: 165 + 68 + 1200, 1: 165 + 1200 });
        expect(walked).toMatchObject({ cost: 2798, setAside: 4900, more: 165 + 68 });
        expect(walked.setAside + walked.more - walked.back).toBe(walked.cost);
    });

    it('counts a remainder that is too small to be paid back', () => {
        const rest = { pieces: [piece(0, 2000 + 165 + 499)], later: [], costs: COSTS };
        expect(walkUpload([], rest).cost).toBe(165 + 499 + 1200);
    });

    it('holds every later wave: its funding, its parts and the most the address is down by', () => {
        const rest = { pieces: [piece(0, 2000, 165)], later: [[piece(1, 2900), piece(2, 2900)]], costs: COSTS };
        const walked = walkUpload([coin(20_000)], rest);
        const fee = fundingFee(2, 1);
        expect(walked.fundings).toEqual([fee]);
        expect(walked.cost).toBe(3 * (165 + 1200) + 68 + fee);
        // The coins of the next wave leave the address before any of it comes back.
        expect(walked.more).toBe((165 + 68 + 1200) - 2000 + 5800 + fee);
    });

    it('names the part whose change a later one spends', () => {
        const rest = { pieces: [piece(4, 2000, 165), piece(7, 2000, 165)], later: [], costs: COSTS };
        const { picks } = walkUpload([coin(9000)], rest);
        expect(picks.get(7).coins).toEqual([{ value: 9000 - 233, confirmations: 0, from: 4 }]);
    });

    it('plans the very change the encoder pays when the floor of the fee hides an input', () => {
        // One input is sized 165 and two 233, so above a floor of 200 the second adds 33, not 68.
        const costs = { ...COSTS, feeFloor: 200 };
        const profile = { ...PROFILE, inputs: 2, fee: 233 };
        const rest = { pieces: [{ ...piece(4, 2000, 200), profile }], later: [], costs };
        const walked = walkUpload([coin(9000)], rest);
        expect(walked.picks.get(4).change).toBe(9000 - 233);
        expect(walked.more).toBe(233);
    });

    it('takes all of a part as used up while no pair of its size could be built', () => {
        const rest = { pieces: [{ ...piece(0, 2000, 165), profile: null }], later: [], costs: COSTS };
        expect(walkUpload([coin(9000)], rest).cost).toBe(2000 + 233);
    });

    it('never makes a pair cheaper than the floor of its fee', () => {
        const profile = { ...PROFILE, inputs: 3, fee: 100, exact: false };
        const rest = { pieces: [{ ...piece(0, 2900), profile }], later: [], costs: { ...COSTS, feeFloor: 100 } };
        expect(walkUpload([], rest).cost).toBe(100 + 1200);
    });
});

describe('missingForUpload', () => {
    it.each([
        ['one short part', [piece(0, 2000, 165)], []],
        ['a later wave', [piece(0, 2000, 165)], [[piece(1, 2900), piece(2, 2900)]]],
        ['two later waves', [piece(0, 2900)], [[piece(1, 2900)], [piece(2, 2900)]]],
    ])('names the smallest payment that is enough for %s', (_name, pieces, later) => {
        const rest = { pieces, later, costs: COSTS };
        const missing = missingForUpload([], rest);
        expect(walkUpload([coin(missing)], rest)).not.toBeNull();
        if (missing > COSTS.floor) expect(walkUpload([coin(missing - 1)], rest)).toBeNull();
    });
});

describe('pickFunding', () => {
    it('takes one more coin sooner than it leaves a remainder to the fee', () => {
        const coins = [coin(3000), coin(900)];
        const picked = pickFunding(coins, [2500], COSTS);
        expect(picked.coins).toEqual(coins);
        expect(picked.fee).toBe(fundingFee(1, 2));
        expect(picked.free).toEqual([{ value: 3900 - 2500 - fundingFee(1, 2), confirmations: 1 }]);
    });

    it('counts the whole remainder when there is no other coin', () => {
        expect(pickFunding([coin(3000)], [2500], COSTS).fee).toBe(fundingFee(1, 1) + COSTS.floor);
    });

    it('leaves coins out that cost more to spend than they hold', () => {
        expect(pickFunding([coin(2700), coin(60)], [2500], COSTS).coins).toEqual([coin(2700)]);
        expect(pickFunding([coin(60), coin(50)], [10], COSTS)).toBeNull();
    });

    it('prices its own inputs by what the encoder charges for them there', () => {
        const costs = { ...COSTS, funding: { input: 289, inputBytes: 289, overhead: 10 } };
        const fee = 10 + 43 * 2 + 289;
        expect(pickFunding([coin(9000), coin(280)], [2500], costs)).toEqual({
            coins: [coin(9000)], fee, free: [{ value: 9000 - 2500 - fee, confirmations: 1 }],
        });
        expect(pickFunding([coin(2500 + fee - 1)], [2500], costs)).toBeNull();
    });

    it('never names more coins than one transaction takes', () => {
        const many = Array.from({ length: 700 }, (_unused, vout) => coin(1000 + vout, vout));
        expect(largestFirst(many)).toHaveLength(500);
        expect(largestFirst(many)[0].value).toBe(1699);
    });
});

describe('planId', () => {
    const base = {
        record: { id: 'u1', chainId: 'bitcoin-mainnet', fileHash: 'cd'.repeat(32) },
        address: 'bc1qsource',
        rate: 1,
        wave: 0,
        pieces: [{ index: 0, coin: coin(900) }, { index: -1, coin: coin(800) }],
        more: 10,
        cost: 20,
    };

    it('is the same for the same plan', () => {
        expect(planId({ ...base, more: '10', cost: '20' })).toBe(planId(base));
    });

    it.each([
        ['upload', { record: { ...base.record, id: 'u2' } }],
        ['chain', { record: { ...base.record, chainId: 'litecoin-mainnet' } }],
        ['address', { address: 'bc1qother' }],
        ['rate', { rate: 2 }],
        ['wave', { wave: 1 }],
        ['parts', { pieces: base.pieces.slice(1) }],
        ['coins', { pieces: [{ index: 0, coin: coin(901) }, base.pieces[1]] }],
        ['amount', { more: 11 }],
        ['cost', { cost: 21 }],
    ])('changes with the %s', (_name, other) => {
        expect(planId({ ...base, ...other })).not.toBe(planId(base));
    });
});
