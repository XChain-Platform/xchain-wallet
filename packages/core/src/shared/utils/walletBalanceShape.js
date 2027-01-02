// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// One reader for the shape `messaging.getWalletBalances` actually returns.
//
// That call resolves to `Record<chainId, AddressBalancesEntry[]>`, where each
// entry is `{ address, balances: { native, tokens: [{ tick, quantity, ... }] } }`
// and every `quantity` is raw atomic units. It is NOT a flat row array and
// carries no `rows` / `data` envelope, which is what ManageToken assumed
// (D-75): its parse matched nothing, so "You hold" read 0 for every token,
// including one whose entire supply sat on the wallet's own address.
//
// Deduped by ADDRESS, not by record: two Address records can name one address
// (a WIF imported twice, or a WIF the wallet already derives), and each carries
// that address's full chain balance, so summing per record reports money the
// wallet does not have. Same rule buildBalanceRows enforces after D-67.

/**
 * Sum one tick's holdings across every address the wallet has on one chain.
 *
 * @param {Record<string, Array<any>> | null | undefined} byChain  getWalletBalances' result
 * @param {string} chainId
 * @param {string} tick                                  compared case-insensitively
 * @param {{ address?: string | null }} [opts]           restrict to a single address
 * @returns {string}                                     raw atomic units; '0' when none
 */
export function sumTickOnChain(byChain, chainId, tick, opts = {}) {
    const wanted = String(tick || '').trim().toUpperCase();
    if (!byChain || typeof byChain !== 'object' || !chainId || !wanted) return '0';

    const entries = Array.isArray(byChain[chainId]) ? byChain[chainId] : [];
    const only = opts.address || null;
    const seenAddresses = new Set();
    let total = 0n;

    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        if (only && entry.address !== only) continue;
        if (seenAddresses.has(entry.address)) continue;
        seenAddresses.add(entry.address);

        const balances = entry.balances;
        if (!balances || typeof balances !== 'object') continue;

        const native = balances.native;
        if (native && String(native.tick || '').toUpperCase() === wanted) {
            total += safeBigInt(native.quantity);
        }

        const tokens = Array.isArray(balances.tokens) ? balances.tokens : [];
        for (const t of tokens) {
            if (!t || String(t.tick || '').toUpperCase() !== wanted) continue;
            total += safeBigInt(t.quantity);
        }
    }

    return total.toString();
}

/**
 * The coin of one address from getAddressBalances, in base units, or null when
 * the answer does not say.
 *
 * @param {{ native?: { tick?: string, quantity?: string | number } } | null | undefined} balances
 * @param {string} [ticker]  when given, the coin the answer must name
 * @returns {bigint | null}
 */
export function nativeBaseUnits(balances, ticker = '') {
    const native = balances?.native;
    if (!native || (ticker && String(native.tick || '').toUpperCase() !== ticker)) return null;
    const quantity = String(native.quantity ?? '').trim();
    return /^\d+$/.test(quantity) ? BigInt(quantity) : null;
}

/**
 * True when the balance read failed for any address the sum above covers, so
 * its total misses that address's holdings and must not be shown as the
 * balance. getWalletBalances reports a failed address as an entry carrying an
 * `error` instead of rejecting the whole read, and an address whose coin or
 * token half alone could not be read as an `unavailable` list with the
 * missing half left empty.
 *
 * @param {Record<string, Array<any>> | null | undefined} byChain  getWalletBalances' result
 * @param {string} chainId
 * @param {{ address?: string | null, half?: 'native' | 'tokens' | null }} [opts]
 *        `address` restricts to a single address; `half` names the half the
 *        total depends on, and any unreadable half counts when it is omitted
 * @returns {boolean}
 */
export function chainReadFailed(byChain, chainId, opts = {}) {
    if (!byChain || typeof byChain !== 'object' || !chainId) return false;
    const entries = Array.isArray(byChain[chainId]) ? byChain[chainId] : [];
    const only = opts.address || null;
    const half = opts.half || null;
    return entries.some((entry) => Boolean(entry && typeof entry === 'object'
        && (!only || entry.address === only)
        && (entry.error || halfUnavailable(entry.balances, half))));
}

/**
 * One address's amount of one tick, keeping "holds none" apart from "could not
 * read". `match` is the row `balancesFromSdk` produced for the tick, if any.
 * An entry that failed, carries no balances or names an unreadable half, and a
 * row whose quantity could not be scaled, are unknown; an address with no
 * entry at all is not a failed read and holds none.
 *
 * @param {any} entry                                     the address's entry, if any
 * @param {{ amount?: unknown, unknown?: boolean } | null | undefined} match
 * @returns {string | null}   decimal amount, '0' for none, null when unknown
 */
export function tickAmountOf(entry, match) {
    if (match) return match.unknown ? null : String(match.amount);
    if (!entry || typeof entry !== 'object') return '0';
    if (entry.error || !entry.balances || typeof entry.balances !== 'object') return null;
    return halfUnavailable(entry.balances, null) ? null : '0';
}

/**
 * @param {any} balances  one entry's `balances`
 * @param {string | null} half
 * @returns {boolean}
 */
function halfUnavailable(balances, half) {
    const list = balances && typeof balances === 'object' ? balances.unavailable : null;
    if (!Array.isArray(list)) return false;
    return half ? list.includes(half) : list.length > 0;
}

/** @param {any} v */
function safeBigInt(v) {
    if (v === null || v === undefined) return 0n;
    try {
        return BigInt(String(v).trim().split('.')[0] || '0');
    } catch {
        return 0n;
    }
}
