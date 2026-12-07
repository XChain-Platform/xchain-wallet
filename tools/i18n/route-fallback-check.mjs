// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const BRANDS = new Set(['XChain', 'XChain Wallet', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Counterparty']);
const COPY_TICKERS = new Set(['BUY', 'SELL', 'MAX', 'NEW']);

function normalize(text) {
    return text.replace(/\s+/g, ' ').trim();
}

export function isAllowedText(text) {
    const normalized = normalize(text);
    return !/[A-Za-z]/.test(normalized)
        || (/^[A-Z0-9]+$/.test(normalized) && !COPY_TICKERS.has(normalized))
        || /^[A-Za-z0-9]{25,}$/.test(normalized)
        || BRANDS.has(normalized);
}

export function findEnglishFallbacks({ texts, english, translated }) {
    const translatedValues = new Set(Object.values(translated).map(normalize));
    const englishKeys = new Map();

    for (const [key, value] of Object.entries(english)) {
        if (typeof value !== 'string' || value.includes('{')) continue;
        const normalized = normalize(value);
        if (!englishKeys.has(normalized)) englishKeys.set(normalized, []);
        englishKeys.get(normalized).push(key);
    }

    const seen = new Set();
    const fallbacks = [];
    for (const value of texts) {
        const text = normalize(value);
        if (!text || seen.has(text)) continue;
        seen.add(text);
        const keys = englishKeys.get(text);
        if (keys && !translatedValues.has(text) && !isAllowedText(text)) {
            fallbacks.push({ text, keys: keys.toSorted() });
        }
    }
    return fallbacks;
}
