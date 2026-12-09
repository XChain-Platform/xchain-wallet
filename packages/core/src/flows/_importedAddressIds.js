// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
/**
 * Imported-WIF addresses carry `accountId: null` by design (§11.3.3): they
 * are scoped to the WALLET, through that wallet's `importedKeys` array, not
 * to any one account. Every site that selects "this wallet's addresses" by
 * walking the account link therefore drops them, which has now produced the
 * same defect five times (D-54, D-63, D-65 x2, D-66) in five different
 * files. This resolver is the one place that knows the rule.
 *
 * Scope note: the set is WALLET-wide even when the caller asked about a
 * single account. An imported key belongs to no account, so narrowing it by
 * accountId excludes it from every account-scoped query - which is exactly
 * how the first attempt at D-63 failed while its unit tests passed.
 *
 * Fails OPEN here (an unreadable wallet record yields an empty set) because
 * every caller uses it to WIDEN a selection: the worst case is the
 * pre-existing behaviour of not listing an imported address. Callers that
 * use it to authorize an action (activeAddress.js) must fail closed
 * themselves.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} walletId
 * @returns {Promise<Set<string>>} address ids of this wallet's imported keys
 */
export async function importedAddressIdsFor(vault, walletId) {
    if (!vault?.wallets || typeof walletId !== 'string' || walletId.length === 0) {
        return new Set();
    }
    try {
        return await importedAddressIdsForStrict(vault, walletId);
    } catch {
        return new Set();
    }
}

/**
 * Resolve imported address ids without hiding an unreadable wallet record.
 * Callers that must not act on a partial inventory use this variant.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} walletId
 * @returns {Promise<Set<string>>} address ids of this wallet's imported keys
 */
export async function importedAddressIdsForStrict(vault, walletId) {
    if (typeof vault?.wallets?.get !== 'function') {
        throw new Error('importedAddressIdsForStrict: wallet collection is unreadable');
    }
    if (typeof walletId !== 'string' || walletId.length === 0) return new Set();
    return importedAddressIdsOfWallet(await vault.wallets.get(walletId));
}

/**
 * The same rule applied to a wallet record the caller already holds, so a
 * caller that needs the record and the ids from ONE snapshot does not read
 * the wallet twice and risk the two reads disagreeing.
 *
 * @param {{ importedKeys?: unknown } | null | undefined} wallet
 * @returns {Set<string>} address ids of this wallet's imported keys
 */
export function importedAddressIdsOfWallet(wallet) {
    const keys = Array.isArray(wallet?.importedKeys) ? wallet.importedKeys : [];
    return new Set(
        keys
            .map((k) => k?.addressId)
            .filter((id) => typeof id === 'string' && id.length > 0),
    );
}

/**
 * Apply the account-first ownership rule to a stored address. An imported-key
 * link counts only when the address has no account link.
 *
 * @param {{ id?: unknown, accountId?: unknown } | null | undefined} address
 * @param {Set<string>} accountIds
 * @param {Set<string>} importedAddressIds
 */
export function addressBelongsToWallet(address, accountIds, importedAddressIds) {
    return address?.accountId != null
        ? accountIds.has(address.accountId)
        : importedAddressIds.has(address?.id);
}
