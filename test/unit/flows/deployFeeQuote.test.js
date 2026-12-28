// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    applyNativeDustFloor,
    deployRefusalKind,
    selectDeployConstructorFee,
    sumDeployFeeQuotes,
} from '../../../packages/core/src/flows/deployFeeQuote.js';

const LEAST = {
    supported: true,
    valid: null,
    xchainFee: '1.01303',
    expectedNative: '0.01184830',
    requiredFeeNative: '0.01184830',
    requiredFeeSats: 1184830,
    requiredFeeSatsExact: '1184830',
    minAcceptable: '0.01125589',
    maxAcceptable: '0.01303313',
    toleranceMin: '0.95',
    toleranceMax: '1.10',
};

const WITH_CONSTRUCTOR = {
    ...LEAST,
    constructorFees: {
        least: { xchain: '1.01303', native: '0.01184830', nativeSatsExact: '1184830' },
        chosenLimit: {
            gasLimit: 100000,
            gasCost: 201303,
            xchain: '2.01303',
            native: '0.02354421',
            nativeSatsExact: '2354421',
        },
        allCases: { xchain: '3.01303', native: '0.03524012', nativeSatsExact: '3524012' },
    },
};

describe('deploy constructor fee selection', () => {
    const lanes = [
        ['bitcoin', 'XCHAIN'],
        ['bitcoin', 'bitcoin'],
        ['litecoin', 'litecoin'],
        ['dogecoin', 'dogecoin'],
    ];
    const heights = [
        ['before the lookahead', LEAST, '1.01303', '1184830'],
        ['twelve blocks before', WITH_CONSTRUCTOR, '2.01303', '2354421'],
        ['after activation', WITH_CONSTRUCTOR, '2.01303', '2354421'],
    ];

    it.each(lanes.flatMap(([chain, lane]) => heights.map((height) => [chain, lane, ...height])))
    ('uses the bounded amount on %s paid in %s %s', (_chain, _lane, _height, quote, xchain, sats) => {
        const selected = selectDeployConstructorFee(quote, { fundConstructor: true });
        expect(selected.xchainFee).toBe(xchain);
        expect(selected.requiredFeeSatsExact).toBe(sats);
        if (quote.constructorFees) {
            expect(selected.minAcceptable).toBe('0.02236700');
            expect(selected.maxAcceptable).toBe('0.02589863');
            expect(selected.constructorFeeSelected).toBe(true);
        }
    });

    it.each([
        ['no start-up export', WITH_CONSTRUCTOR, false],
        ['a platform answer without constructor fees', LEAST, true],
    ])('keeps the existing amount for %s', (_case, quote, fundConstructor) => {
        expect(selectDeployConstructorFee(quote, { fundConstructor })).toEqual(quote);
    });

    it('never selects the all-cases ceiling', () => {
        const selected = selectDeployConstructorFee(WITH_CONSTRUCTOR, { fundConstructor: true });
        expect(selected.xchainFee).not.toBe(WITH_CONSTRUCTOR.constructorFees.allCases.xchain);
        expect(BigInt(selected.requiredFeeSatsExact))
            .toBeLessThan(BigInt(WITH_CONSTRUCTOR.constructorFees.allCases.nativeSatsExact));
    });

    it('keeps the XCHAIN settlement separate from the coin conversion input', () => {
        const selected = selectDeployConstructorFee({
            ...WITH_CONSTRUCTOR,
            xchainFee: '3.38934',
            nativeFeeXchain: '1.22884',
            constructorFees: {
                ...WITH_CONSTRUCTOR.constructorFees,
                chosenLimit: {
                    ...WITH_CONSTRUCTOR.constructorFees.chosenLimit,
                    xchain: '4.38934',
                    native: '0.02354421',
                    nativeSatsExact: '2354421',
                },
            },
        }, { fundConstructor: true });

        expect(selected.xchainFee).toBe('4.38934');
        expect(selected.nativeFeeXchain).toBe('1.22884');
        expect(selected.requiredFeeNative).toBe('0.02354421');
        expect(selected.requiredFeeSatsExact).toBe('2354421');
    });
});

describe('multipart deploy fee total', () => {
    it.each([
        ['bitcoin paid in XCHAIN', '1.5', '0.00001500', '1500'],
        ['bitcoin paid in bitcoin', '1.5', '0.00001500', '1500'],
        ['litecoin', '1.5', '0.00001500', '1500'],
        ['dogecoin', '1.5', '0.00001500', '1500'],
    ])('sums every carrier and the final transaction for %s', (_lane, xchain, native, sats) => {
        const part = {
            ...LEAST,
            xchainFee: '0.25',
            expectedNative: '0.00000250',
            requiredFeeNative: '0.00000250',
            requiredFeeSats: 250,
            requiredFeeSatsExact: '250',
            minAcceptable: '0.00000237',
            maxAcceptable: '0.00000275',
        };
        const total = sumDeployFeeQuotes([part, part, part, part, part, part]);
        expect(total).toMatchObject({
            xchainFee: xchain,
            expectedNative: native,
            requiredFeeNative: native,
            requiredFeeSatsExact: sats,
            transactionCount: 6,
            multipartFee: true,
        });
    });

    it.each([
        ['bitcoin', 546],
        ['litecoin', 5460],
        ['dogecoin', 100000],
    ])('adds each %s native relay floor before totaling', (_coin, dust) => {
        const part = applyNativeDustFloor({
            ...LEAST,
            xchainFee: '0.25',
            requiredFeeSats: 250,
            requiredFeeSatsExact: '250',
            requiredFeeNative: '0.00000250',
            expectedNative: '0.00000250',
        }, dust);
        const total = sumDeployFeeQuotes([part, part, part]);
        expect(total.requiredFeeSatsExact).toBe(String(dust * 3));
        expect(total.requiredFeeNative).toBe((dust * 3 / 100000000).toFixed(8));
    });
});

describe('whole-contract quote refusal', () => {
    it.each([
        ['invalid: CODE_ENCODING (contract needs more than 250000 gas to load)', 'contract-refused'],
        ['invalid: CODE_ENCODING (exceeds max size)', 'contract-too-large'],
        ['invalid: insufficient funds (GAS)', null],
        ['invalid: BLOCK_LIMIT', null],
        ['invalid oracle price for LTC/USD', null],
        ['no current oracle price for XCHAIN/USD', null],
        ['fee quote busy', null],
    ])('reads "%s" as %s', (error, kind) => {
        expect(deployRefusalKind({ valid: false, error })).toBe(kind);
        expect(deployRefusalKind({ valid: null, error })).toBeNull();
    });

    it('has no total while one part has no price', () => {
        const part = { ...LEAST, xchainFee: '0.25' };
        expect(sumDeployFeeQuotes([part, null, part])).toBeNull();
        expect(sumDeployFeeQuotes([part, { ...part, requiredFeeSats: undefined, requiredFeeSatsExact: undefined }])).toBeNull();
        expect(sumDeployFeeQuotes([part, part])).toMatchObject({ limitXchainFee: '0.55', limitFeeSatsExact: '2606626' });
    });
});
