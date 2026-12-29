// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';

import {
    fundingAmountForCoin,
    fundingAmountForNativeFeeQuote,
    NATIVE_FEE_FUNDING_HEADROOM,
    NATIVE_FEE_NETWORK_ALLOWANCE_SATS,
    RBTC_FUNDING_BUDGET,
    resetFundingBudget,
} from './fundingAmount.js';

describe('fundingAmountForCoin', () => {
    beforeEach(() => resetFundingBudget());

    it('preserves a Bitcoin amount within the measured run budget', () => {
        expect(fundingAmountForCoin(12.3, 'RBTC')).toBe(12.3);
    });

    it('preserves smaller Bitcoin amounts and accumulates them', () => {
        expect(fundingAmountForCoin(0.12345678, 'RBTC')).toBe(0.12345678);
        expect(fundingAmountForCoin(1, 'RBTC')).toBe(1);
    });

    it('refuses the request that would cross the run budget', () => {
        expect(fundingAmountForCoin(RBTC_FUNDING_BUDGET - 1, 'RBTC'))
            .toBe(RBTC_FUNDING_BUDGET - 1);
        expect(() => fundingAmountForCoin(2, 'RBTC'))
            .toThrow(`after ${RBTC_FUNDING_BUDGET - 1} BTC of ${RBTC_FUNDING_BUDGET} BTC reserved`);
    });

    it('does not charge other regtest chains against the Bitcoin budget', () => {
        expect(fundingAmountForCoin(1000, 'RDOGE')).toBe(1000);
        expect(fundingAmountForCoin(RBTC_FUNDING_BUDGET, 'RBTC')).toBe(RBTC_FUNDING_BUDGET);
    });

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, '1'])(
        'rejects invalid amount %j before reaching the miner',
        (amount) => {
            expect(() => fundingAmountForCoin(amount, 'RBTC'))
                .toThrow('funding amount must be a positive finite number');
        },
    );
});

describe('fundingAmountForNativeFeeQuote', () => {
    it('covers the reported ISSUE fee, network fee, and headroom where the old fixed funding is short', () => {
        const quote = { valid: true, requiredFeeSats: 204_582 };
        const reportedNetworkFeeSats = 1_206;
        const oldFixedFundingSats = 20_000;
        const otherFixedFundingSats = 100_000;

        expect(oldFixedFundingSats)
            .toBeLessThan(quote.requiredFeeSats + reportedNetworkFeeSats);
        expect(otherFixedFundingSats)
            .toBeLessThan(quote.requiredFeeSats + reportedNetworkFeeSats);

        const sizedSats = Math.round(fundingAmountForNativeFeeQuote(quote) * 1e8);
        const expected = Math.ceil(
            (quote.requiredFeeSats + NATIVE_FEE_NETWORK_ALLOWANCE_SATS)
            * (1 + NATIVE_FEE_FUNDING_HEADROOM),
        );
        expect(sizedSats).toBe(expected);
        expect(sizedSats).toBeGreaterThan(quote.requiredFeeSats + reportedNetworkFeeSats);
    });

    it('refuses a valid response that did not quote a native protocol fee', () => {
        expect(() => fundingAmountForNativeFeeQuote({ valid: true, requiredFeeSats: null }))
            .toThrow('native protocol fee was not quoted');
    });
});
