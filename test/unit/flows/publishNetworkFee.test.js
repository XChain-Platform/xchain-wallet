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
    ['bitcoin-mainnet', false, 1, 'sat/vB', 45025],
    ['bitcoin-mainnet', false, 6, 'sat/vB', 266322],
    ['bitcoin-mainnet', true, 6, 'sat/vB', 267342],
    ['bitcoin-mainnet', true, 12, 'sat/vB', 534684],
    ['litecoin-mainnet', true, 1, 'lit/vB', 74319],
    ['litecoin-mainnet', true, 2, 'lit/vB', 115878],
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
