// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The automatic donation amounts for each currency a queue can be kept in:
// the default per transaction and send-at total, the page's presets, and the
// bounds a typed amount must sit inside.
//
// USD is the reference, and a currency worth about as much uses its numbers.
// A small-unit currency uses the USD amount times its ratio in
// MIN_PLAUSIBLE_NATIVE_RATE (flows/price/ratePlausibility.js), rounded to a
// number a person would pick. Two rules hold for every such row: a default is
// never worth more than the USD default and no other amount is worth more than
// 1.3 times its USD one; and the default send-at is 100 default transactions,
// which is what the page's help says. The ratios are orders of magnitude, so a
// row needs new numbers only when its currency moves by a multiple.

/**
 * @typedef {Object} AdsAmounts
 * @property {string} perTransaction                    default added by every send
 * @property {string} sendAt                            default queue total that sends it
 * @property {readonly string[]} perTransactionOptions  presets; '0' is None
 * @property {readonly string[]} sendAtOptions
 * @property {string} perTransactionMax                 a larger tip is a typo
 * @property {string} sendAtMin
 * @property {string} sendAtMax                         above this the queue would never pay
 */

/** @returns {Readonly<AdsAmounts>} */
function amounts(perTransactionOptions, sendAtOptions, bounds, perTransaction) {
    const [perTransactionMax, sendAtMin, sendAtMax] = bounds;
    return Object.freeze({
        perTransaction,
        sendAt: sendAtOptions[0],
        perTransactionOptions: Object.freeze(perTransactionOptions),
        sendAtOptions: Object.freeze(sendAtOptions),
        perTransactionMax,
        sendAtMin,
        sendAtMax,
    });
}

const DOLLAR_SIZED = amounts(
    ['0', '0.01', '0.05', '0.1', '0.25'], ['5', '10', '25', '50', '100'], ['10', '1', '10000'], '0.05',
);
const PESO_SIZED = amounts(
    ['0', '0.2', '0.5', '2', '5'], ['50', '200', '500', '1000', '2000'], ['200', '20', '200000'], '0.5',
);

/** @type {Readonly<Record<string, Readonly<AdsAmounts>>>} */
export const ADS_AMOUNTS = Object.freeze({
    USD: DOLLAR_SIZED,
    EUR: DOLLAR_SIZED,
    GBP: DOLLAR_SIZED,
    AUD: DOLLAR_SIZED,
    CAD: DOLLAR_SIZED,
    CHF: DOLLAR_SIZED,
    BRL: amounts(
        ['0', '0.05', '0.25', '0.5', '1'], ['25', '50', '100', '250', '500'], ['50', '5', '50000'], '0.25',
    ),
    CNY: amounts(
        ['0', '0.05', '0.3', '0.7', '2'], ['30', '70', '200', '350', '700'], ['70', '5', '70000'], '0.3',
    ),
    MXN: PESO_SIZED,
    ZAR: PESO_SIZED,
    INR: amounts(
        ['0', '1', '4', '10', '20'], ['400', '800', '2000', '4000', '8000'], ['800', '80', '800000'], '4',
    ),
    JPY: amounts(
        ['0', '1', '5', '15', '40'], ['500', '1500', '4000', '7500', '15000'], ['1500', '100', '1500000'], '5',
    ),
    KRW: amounts(
        ['0', '10', '50', '100', '300'], ['5000', '10000', '30000', '50000', '100000'],
        ['10000', '1000', '10000000'], '50',
    ),
});

/**
 * The donation amounts for a currency. A code the table does not list reads
 * as USD.
 *
 * @param {string} [currency]
 * @returns {Readonly<AdsAmounts>}
 */
export function adsAmountsFor(currency = 'USD') {
    const code = String(currency).toUpperCase();
    return Object.hasOwn(ADS_AMOUNTS, code) ? ADS_AMOUNTS[code] : ADS_AMOUNTS.USD;
}

const FIAT_INPUT_RE = /^\d+(\.\d{1,2})?$/;

// Exact compare of two amounts with at most two decimals. The schema keeps its
// own so it imports nothing from the UI helpers.
function toCents(amount) {
    const [whole, frac = ''] = amount.split('.');
    return BigInt(whole + frac.padEnd(2, '0'));
}

function isAmountWithin(v, min, max) {
    return typeof v === 'string' && FIAT_INPUT_RE.test(v)
        && toCents(v) >= toCents(min) && toCents(v) <= toCents(max);
}

/** A per-transaction amount the page accepts: 0 (off) up to the currency's cap, two decimals at most. */
export function isAdsPerTransaction(v, currency = 'USD') {
    return isAmountWithin(v, '0', adsAmountsFor(currency).perTransactionMax);
}

/** A send-at threshold the page accepts: inside the currency's bounds, two decimals at most. */
export function isAdsSendAt(v, currency = 'USD') {
    const { sendAtMin, sendAtMax } = adsAmountsFor(currency);
    return isAmountWithin(v, sendAtMin, sendAtMax);
}

/**
 * True when a stored block's amounts can be kept. A record may hold an amount
 * inside the USD bounds in any currency, and refusing it would refuse every
 * later settings write, so those stay valid next to the currency's own.
 *
 * @param {{ perTransaction: unknown, sendAt: unknown, currency?: string }} ads
 */
export function areStoredAdsAmounts({ perTransaction, sendAt, currency }) {
    return (isAdsPerTransaction(perTransaction, currency) || isAdsPerTransaction(perTransaction))
        && (isAdsSendAt(sendAt, currency) || isAdsSendAt(sendAt));
}
