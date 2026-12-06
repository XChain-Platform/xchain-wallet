// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Internal: the default label of a newly added address, "<TICKER> Address #N".
//
// N counts across the whole wallet on one chain (coin and network), whatever
// the address type, account or source. Numbering by derivation index gave a
// wallet holding bc1, 3... and 1... addresses three "BTC Address #1" rows,
// because each type has its own index space. The next N is one above the
// highest N already used by a label of exactly that shape; custom labels and
// other tickers never move the count, and stored labels are never rewritten.

import { importedAddressIdsOfWallet } from './_importedAddressIds.js';

const ADDRESS_WORD = ' Address #';

/**
 * The N of a label that is exactly "<ticker> Address #N", or null.
 *
 * @param {string} ticker
 * @param {unknown} label
 * @returns {number | null}
 */
function defaultAddressNumber(ticker, label) {
    if (typeof label !== 'string') return null;
    const prefix = `${ticker}${ADDRESS_WORD}`;
    if (!label.startsWith(prefix)) return null;
    const digits = label.slice(prefix.length);
    if (!/^[1-9]\d*$/.test(digits)) return null;
    const n = Number(digits);
    return Number.isSafeInteger(n) ? n : null;
}

/**
 * Highest N among labels that are exactly "<ticker> Address #N"; 0 when none.
 *
 * @param {string} ticker
 * @param {Iterable<unknown>} labels
 * @returns {number}
 */
export function highestDefaultAddressNumber(ticker, labels) {
    let highest = 0;
    for (const label of labels ?? []) {
        const n = defaultAddressNumber(ticker, label);
        if (n !== null && n > highest) highest = n;
    }
    return highest;
}

/**
 * @param {string} ticker
 * @param {number} n
 * @returns {string}
 */
export function defaultAddressLabelNumbered(ticker, n) {
    return `${ticker}${ADDRESS_WORD}${n}`;
}

/**
 * The label for the next address added on a chain: one above the highest
 * "<ticker> Address #N" in `existingLabels`, or #1 when there is none.
 *
 * @param {string} ticker
 * @param {Iterable<unknown>} existingLabels
 * @returns {string}
 */
export function nextDefaultAddressLabel(ticker, existingLabels) {
    return defaultAddressLabelNumbered(ticker, highestDefaultAddressNumber(ticker, existingLabels) + 1);
}

/**
 * Labels of one wallet's addresses on one chain, from an address list the
 * caller already read. The wallet's addresses are those on one of its
 * accounts plus its imported keys, which carry no account.
 *
 * @param {Array<{ id: string, accountId?: string | null, chain: string, network: string, label?: string }>} addresses
 * @param {{ accountIds: Iterable<string>, wallet?: { importedKeys?: unknown } | null, coin: string, network: string }} scope
 * @returns {string[]}
 */
export function walletChainAddressLabels(addresses, { accountIds, wallet, coin, network }) {
    const accounts = new Set(accountIds);
    const imported = importedAddressIdsOfWallet(wallet);
    const labels = [];
    for (const a of addresses ?? []) {
        if (a?.chain !== coin || a.network !== network) continue;
        const owned = a.accountId ? accounts.has(a.accountId) : imported.has(a.id);
        if (owned) labels.push(a.label);
    }
    return labels;
}
