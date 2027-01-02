// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Balances and token ownership show one address per chain, the active one,
// never a total or a joined list of every address.

/**
 * Read the active address of each chain. Rejects when the read fails, so a
 * caller shows its loading or error state instead of every address.
 *
 * @param {{ getActiveAddresses?: Function } | null | undefined} messaging
 * @param {string} walletId
 * @param {string | null} [accountId]
 * @returns {Promise<Record<string, { id?: string, address: string }>>}
 */
export async function readActiveAddresses(messaging, walletId, accountId) {
    if (typeof messaging?.getActiveAddresses !== 'function') return {};
    return (await messaging.getActiveAddresses(walletId, accountId || undefined)) || {};
}

/**
 * The one address each chain shows: its active address, or its first listed
 * address on a chain that has none (one holding only watched addresses).
 *
 * @param {Record<string, Array<{ address?: string }>> | null | undefined} recordsByChain  address records or balance entries
 * @param {Record<string, { id?: string, address: string }> | null | undefined} activeByChain
 * @returns {Record<string, { id?: string, address: string }>}
 */
export function shownAddresses(recordsByChain, activeByChain) {
    const shown = { ...(activeByChain || {}) };
    for (const [chainId, records] of Object.entries(recordsByChain || {})) {
        if (shown[chainId]?.address || !Array.isArray(records)) continue;
        const first = records.find((record) => typeof record?.address === 'string' && record.address);
        if (first) shown[chainId] = { address: first.address };
    }
    return shown;
}
