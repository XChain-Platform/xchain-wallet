// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The donation amounts table: every offered currency has a row, each row is the
// USD one at the rate table's ratio, and the page's checks use the row's bounds.

import { describe, expect, it } from 'vitest';
import {
    ADS_AMOUNTS,
    adsAmountsFor,
    areStoredAdsAmounts,
    isAdsPerTransaction,
    isAdsSendAt,
} from '../../../../packages/core/src/schemas/adsAmounts.js';
import { MIN_PLAUSIBLE_NATIVE_RATE } from '../../../../packages/core/src/flows/price/ratePlausibility.js';
import { SUPPORTED_DISPLAY_CURRENCIES } from '../../../../packages/core/src/shared/utils/displayCurrency.js';
import { PROTOCOL_FIAT_CODES } from '../../../../packages/core/src/shared/utils/fiatCurrencies.js';

const USD = ADS_AMOUNTS.USD;
const SAME_SIZE = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'CHF'];
const SMALL_UNIT = Object.keys(ADS_AMOUNTS).filter((code) => !SAME_SIZE.includes(code));
const inUsd = (amount, code) => Number(amount)
    / (MIN_PLAUSIBLE_NATIVE_RATE.bitcoin[code] / MIN_PLAUSIBLE_NATIVE_RATE.bitcoin.USD);

describe('the donation amounts table', () => {
    it('has a row for every currency the wallet offers', () => {
        for (const code of [...SUPPORTED_DISPLAY_CURRENCIES, ...PROTOCOL_FIAT_CODES]) {
            expect(Object.hasOwn(ADS_AMOUNTS, code), code).toBe(true);
        }
    });

    it('keeps the USD amounts, and gives them to every currency of about the same size', () => {
        expect(USD).toEqual({
            perTransaction: '0.05',
            sendAt: '5',
            perTransactionOptions: ['0', '0.01', '0.05', '0.1', '0.25'],
            sendAtOptions: ['5', '10', '25', '50', '100'],
            perTransactionMax: '10',
            sendAtMin: '1',
            sendAtMax: '10000',
        });
        for (const code of SAME_SIZE) expect(ADS_AMOUNTS[code], code).toEqual(USD);
    });

    it.each(SMALL_UNIT)('%s defaults are worth no more than the USD ones, and 100 of them send', (code) => {
        const row = ADS_AMOUNTS[code];
        expect(inUsd(row.perTransaction, code)).toBeLessThanOrEqual(0.05);
        expect(inUsd(row.perTransaction, code)).toBeGreaterThan(0.025);
        expect(inUsd(row.sendAt, code)).toBeLessThanOrEqual(5);
        expect(Number(row.sendAt) / Number(row.perTransaction)).toBeCloseTo(100, 9);
        expect(row.perTransactionOptions).toContain(row.perTransaction);
        expect(row.sendAtOptions).toContain(row.sendAt);
    });

    it.each(SMALL_UNIT)('no %s amount is worth more than 1.25 times its USD one', (code) => {
        const row = ADS_AMOUNTS[code];
        const pairs = [
            ...row.perTransactionOptions.map((v, i) => [v, USD.perTransactionOptions[i]]),
            ...row.sendAtOptions.map((v, i) => [v, USD.sendAtOptions[i]]),
            ...['perTransactionMax', 'sendAtMin', 'sendAtMax'].map((key) => [row[key], USD[key]]),
        ];
        expect(pairs).toHaveLength(13);
        for (const [amount, usd] of pairs) {
            expect(inUsd(amount, code), `${code} ${amount}`).toBeLessThanOrEqual(Number(usd) * 1.25);
            expect(inUsd(amount, code), `${code} ${amount}`).toBeGreaterThanOrEqual(Number(usd) * 0.5);
        }
    });

    it.each(Object.keys(ADS_AMOUNTS))('every %s preset is one the page accepts', (code) => {
        const row = adsAmountsFor(code.toLowerCase());
        for (const v of row.perTransactionOptions) expect(isAdsPerTransaction(v, code), v).toBe(true);
        for (const v of row.sendAtOptions) expect(isAdsSendAt(v, code), v).toBe(true);
    });

    it('reads a currency it does not list as USD', () => {
        expect(adsAmountsFor('ZZZ')).toBe(USD);
        expect(adsAmountsFor('constructor')).toBe(USD);
        expect(adsAmountsFor(undefined)).toBe(USD);
    });
});

describe('the amounts a page accepts', () => {
    it.each([
        ['USD', '10', '10.01', '1', '0.99', '10000', '10000.01'],
        ['JPY', '1500', '1501', '100', '99.99', '1500000', '1500001'],
        ['KRW', '10000', '10001', '1000', '999', '10000000', '10000001'],
        ['INR', '800', '800.01', '80', '79', '800000', '800001'],
    ])('bounds a typed %s amount', (code, top, over, min, under, max, above) => {
        expect(isAdsPerTransaction(top, code)).toBe(true);
        expect(isAdsPerTransaction(over, code)).toBe(false);
        expect(isAdsSendAt(min, code)).toBe(true);
        expect(isAdsSendAt(under, code)).toBe(false);
        expect(isAdsSendAt(max, code)).toBe(true);
        expect(isAdsSendAt(above, code)).toBe(false);
    });

    it('takes two decimals at most, and only plain amounts', () => {
        for (const bad of ['0.055', '1e3', '-1', '', ' 5', 5, null]) {
            expect(isAdsPerTransaction(bad, 'JPY'), String(bad)).toBe(false);
            expect(isAdsSendAt(bad, 'JPY'), String(bad)).toBe(false);
        }
    });

    it('keeps a stored amount that is inside the USD bounds', () => {
        expect(areStoredAdsAmounts({ perTransaction: '0.1', sendAt: '10', currency: 'JPY' })).toBe(true);
        expect(areStoredAdsAmounts({ perTransaction: '11', sendAt: '10', currency: 'USD' })).toBe(false);
        expect(areStoredAdsAmounts({ perTransaction: '1501', sendAt: '10', currency: 'JPY' })).toBe(false);
        expect(areStoredAdsAmounts({ perTransaction: '0.1', sendAt: '0.5', currency: 'JPY' })).toBe(false);
    });
});
