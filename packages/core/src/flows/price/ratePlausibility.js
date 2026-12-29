// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Keep release-pinned bounds well below ordinary market rates. If a market
// crosses one, native fiat entry stays unavailable until the table is updated.
export const MIN_PLAUSIBLE_NATIVE_RATE = Object.freeze({
    bitcoin: Object.freeze({
        USD: 10000, EUR: 9000, GBP: 8000, JPY: 1500000, CNY: 70000, AUD: 15000,
        CAD: 14000, CHF: 9000, INR: 800000, BRL: 50000, MXN: 180000, ZAR: 180000,
        KRW: 13000000,
    }),
    litecoin: Object.freeze({
        USD: 10, EUR: 9, GBP: 8, JPY: 1500, CNY: 70, AUD: 15,
        CAD: 14, CHF: 9, INR: 800, BRL: 50, MXN: 180, ZAR: 180,
        KRW: 13000,
    }),
    dogecoin: Object.freeze({
        USD: 0.01, EUR: 0.009, GBP: 0.008, JPY: 1.5, CNY: 0.07, AUD: 0.015,
        CAD: 0.014, CHF: 0.009, INR: 0.8, BRL: 0.05, MXN: 0.18, ZAR: 0.18,
        KRW: 13,
    }),
});

/** Return the local lower bound for a native coin and fiat pair, or null. */
export function minPlausibleNativeRate(chainCoin, fiatCurrency) {
    const coin = String(chainCoin || '').toLowerCase();
    const currency = String(fiatCurrency || '').toUpperCase();
    const rate = MIN_PLAUSIBLE_NATIVE_RATE[coin]?.[currency];
    return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** True only when a native rate has a known pair and meets its local floor. */
export function isPlausibleNativeRate(chainCoin, fiatCurrency, rate) {
    const minimum = minPlausibleNativeRate(chainCoin, fiatCurrency);
    const amount = Number(rate);
    return minimum !== null && Number.isFinite(amount) && amount >= minimum;
}
