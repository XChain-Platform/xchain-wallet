// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { measureXchainFeeShortfall } from './preflightFee.js';

describe('measureXchainFeeShortfall', () => {
    it('uses the valid fee quote when the shortfall verdict has no staged fee row', () => {
        const measured = measureXchainFeeShortfall(
            { valid: true, status: 'valid', xchainFee: '1.00000000' },
            {
                valid: false,
                status: 'invalid: insufficient funds (FEE)',
                xchainFee: null,
                feeTokenBalance: '0.00000000',
                feeAffordable: null,
            },
        );

        expect(measured).toEqual({ required: 1, balance: 0, shortfall: 1 });
    });

    it.each([null, '0', '-1', 'not-a-number'])(
        'refuses a missing or non-positive quoted fee %j',
        (xchainFee) => {
            expect(() => measureXchainFeeShortfall(
                { valid: true, status: 'valid', xchainFee },
                {
                    valid: false,
                    status: 'invalid: insufficient funds (FEE)',
                    feeTokenBalance: '0',
                },
            )).toThrow('positive XCHAIN fee');
        },
    );

    it('refuses a verdict caused by anything other than the fee shortfall', () => {
        expect(() => measureXchainFeeShortfall(
            { valid: true, status: 'valid', xchainFee: '1' },
            { valid: false, status: 'invalid: TICK (taken)', feeTokenBalance: '0' },
        )).toThrow('insufficient funds (FEE)');
    });

    it('refuses a balance that covers the quoted fee', () => {
        expect(() => measureXchainFeeShortfall(
            { valid: true, status: 'valid', xchainFee: '1' },
            {
                valid: false,
                status: 'invalid: insufficient funds (FEE)',
                feeTokenBalance: '1',
            },
        )).toThrow('does not exceed');
    });
});
