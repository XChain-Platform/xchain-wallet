// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The network fee of a publish in several parts, against the fees of the same
// parts built and signed with the encoder: one funding coin per part.

import { describe, expect, it } from 'vitest';
import { publishNetworkFee } from '../../../packages/core/src/flows/publishNetworkFee.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const PAYLOADS = [7881, 7881, 7881, 5489, 82];
const SEGWIT = 'bc1qwalletaddress000000000000000000000000001';
const SIGNED = [
    // chain, protocol fee in coin, rate, unit, fee the signed transactions paid
    ['bitcoin-mainnet', false, 1, 'sat/vB', 44387],
    ['bitcoin-mainnet', true, 1, 'sat/vB', 46314],
    ['bitcoin-mainnet', false, 6, 'sat/vB', 266322],
    ['bitcoin-mainnet', true, 6, 'sat/vB', 267342],
    ['bitcoin-mainnet', true, 12, 'sat/vB', 534684],
    ['litecoin-mainnet', false, 1, 'lit/vB', 44387],
    ['litecoin-mainnet', true, 1, 'lit/vB', 44514],
    ['litecoin-mainnet', true, 2, 'lit/vB', 89028],
    ['litecoin-mainnet', true, 10, 'lit/vB', 463140],
    ['dogecoin-mainnet', false, 0.001, 'DOGE/kB', 4494200],
    ['dogecoin-mainnet', true, 0.001, 'DOGE/kB', 4506900],
    ['dogecoin-mainnet', true, 0.01, 'DOGE/kB', 45069000],
    ['dogecoin-mainnet', true, 0.02, 'DOGE/kB', 93370000],
    ['dogecoin-mainnet', true, 0.05, 'DOGE/kB', 225560000],
];
const FROM = { 'bitcoin-mainnet': SEGWIT, 'litecoin-mainnet': 'ltc1qwalletaddress', 'dogecoin-mainnet': 'DFeesjvoMoVqd9UDuwDSAxzHMF5xZFgeG9' };
const estimate = (chainId, over = {}) => publishNetworkFee({
    payloadBytes: PAYLOADS, paidInCoin: true, from: FROM[chainId],
    descriptor: defaultRegistry().get(chainId), feeEstimate: { unit: 'sat/vB', rateValue: 6 }, ...over,
});

describe('publishNetworkFee', () => {
    it.each(SIGNED)('%s, in coin %s, at %s %s is never below the signed fee', (chainId, paidInCoin, rateValue, unit, paid) => {
        const { sats, coinAmount } = estimate(chainId, { paidInCoin, feeEstimate: { unit, rateValue } });
        expect(sats).toBeGreaterThanOrEqual(paid);
        expect(sats).toBeLessThan(paid * 1.1);
        expect(Number(coinAmount)).toBeCloseTo(sats / 1e8, 8);
    });

    // One part small enough for a single carrier output, which the encoder does not pad.
    it.each([
        ['bitcoin-mainnet', false, 1, 'sat/vB', 494], ['bitcoin-mainnet', true, 1, 'sat/vB', 485],
        ['litecoin-mainnet', false, 1, 'lit/vB', 494], ['litecoin-mainnet', true, 2, 'lit/vB', 970],
        ['dogecoin-mainnet', false, 0.001, 'DOGE/kB', 60500], ['dogecoin-mainnet', true, 0.01, 'DOGE/kB', 596000],
    ])('%s, in coin %s, at %s %s prices a small part by its size, not by the dust limit', (chainId, paidInCoin, rateValue, unit, paid) => {
        const { sats } = estimate(chainId, { payloadBytes: [82], paidInCoin, feeEstimate: { unit, rateValue } });
        // The estimate allows for four more coins on the funding transaction than the signed one spent.
        const perByte = unit === 'DOGE/kB' ? rateValue * 1e5 : rateValue;
        const spareInputs = 4 * (chainId.startsWith('dogecoin') ? 180 : 69) * perByte;
        expect(sats).toBeGreaterThanOrEqual(paid);
        expect(sats - spareInputs).toBeLessThanOrEqual(paid * 1.02);
    });

    it('adds the parts up, so fewer parts cost less', () => {
        const each = PAYLOADS.map((bytes) => estimate('bitcoin-mainnet', { payloadBytes: [bytes] }).sats);
        expect(estimate('bitcoin-mainnet').sats).toBe(each.reduce((a, b) => a + b, 0));
        expect(each[0]).toBeGreaterThan(each[4] * 10);
    });

    it.each([
        ['no sizes', { payloadBytes: undefined }], ['an empty list', { payloadBytes: [] }],
        ['one unknown size', { payloadBytes: [7881, null] }], ['a zero size', { payloadBytes: [0] }],
        ['no rate', { feeEstimate: null }], ['a zero rate', { feeEstimate: { unit: 'sat/vB', rateValue: 0 } }],
        ['no network', { descriptor: null }],
    ])('says nothing with %s', (_name, over) => {
        expect(estimate('bitcoin-mainnet', over)).toBeNull();
    });
});
