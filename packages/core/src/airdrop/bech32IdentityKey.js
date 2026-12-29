// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Human-readable prefixes of every bech32 address family the wallet pays.
const BECH32_PREFIX = /^(?:bc1|tb1|bcrt1|ltc1|tltc1|rltc1)/i;

/**
 * The key two spellings of one address share. Bech32 is case-insensitive
 * when the whole address uses one case, so a single-case bech32 address
 * folds to lowercase; mixed case and base58 come back unchanged.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function bech32IdentityKey(value) {
    const s = String(value ?? '');
    const singleCase = s === s.toLowerCase() || s === s.toUpperCase();
    return singleCase && BECH32_PREFIX.test(s) ? s.toLowerCase() : s;
}
