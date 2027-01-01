// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// `wallet.addresses.usage`: whether each address was ever used, for the import
// screens. Pre-host on purpose: a phrase that opens two wallets is told apart
// before any vault exists. Only addresses come in, never the phrase.

import { BALANCES_BATCH_MAX_ADDRESSES } from '@xchain-wallet/core/flows/balances.js';
import { readAddressUsage } from '@xchain-wallet/core/flows/walletAddressDiscovery.js';

/** Most addresses one call checks per network: two explorer batches. */
export const ADDRESS_USAGE_MAX_PER_CHAIN = 2 * BALANCES_BATCH_MAX_ADDRESSES;

/** One explorer read may take this long before its addresses count as unread. */
export const ADDRESS_USAGE_TIMEOUT_MS = 8_000;

/**
 * @param {{ items?: Array<{ chainId: string, address: string }> }} request
 * @param {{ sdkRegistry?: any, timeoutMs?: number }} deps
 * @returns {Promise<Array<{ chainId: string, address: string, used: boolean | null }>>}
 *   the items in request order; `used` is null when the explorer gave no
 *   answer, which is never the same as unused
 */
export async function handleAddressUsage(request, { sdkRegistry, timeoutMs = ADDRESS_USAGE_TIMEOUT_MS } = {}) {
    const items = request?.items;
    if (!Array.isArray(items)) throw new Error('wallet.addresses.usage: items must be an array');
    /** @type {Map<string, Set<string>>} */
    const byChain = new Map();
    for (const item of items) {
        const { chainId, address } = item ?? {};
        if (typeof chainId !== 'string' || !chainId || typeof address !== 'string' || !address) {
            throw new Error('wallet.addresses.usage: every item needs a chainId and an address');
        }
        if (!byChain.has(chainId)) byChain.set(chainId, new Set());
        byChain.get(chainId).add(address);
    }
    for (const [chainId, addresses] of byChain) {
        if (addresses.size > ADDRESS_USAGE_MAX_PER_CHAIN) {
            throw new Error(`wallet.addresses.usage: at most ${ADDRESS_USAGE_MAX_PER_CHAIN} addresses per network (${chainId} has ${addresses.size})`);
        }
    }

    const answers = new Map();
    const reads = [];
    for (const [chainId, addressSet] of byChain) {
        const addresses = [...addressSet];
        for (let at = 0; at < addresses.length; at += BALANCES_BATCH_MAX_ADDRESSES) {
            const batch = addresses.slice(at, at + BALANCES_BATCH_MAX_ADDRESSES);
            reads.push(readBatch({ sdkRegistry, chainId, batch, timeoutMs }).then((used) => {
                batch.forEach((address, index) => answers.set(`${chainId}|${address}`, used[index]));
            }));
        }
    }
    await Promise.all(reads);
    return items.map(({ chainId, address }) => ({
        chainId, address, used: answers.get(`${chainId}|${address}`) ?? null,
    }));
}

/** Used or unused for each address of one batch, or null for all of them. */
async function readBatch({ sdkRegistry, chainId, batch, timeoutMs }) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('address usage read timed out')), timeoutMs);
    });
    try {
        const read = Promise.resolve().then(() => readAddressUsage(sdkRegistry?.get?.(chainId), batch));
        return await Promise.race([read, timeout]);
    } catch {
        return batch.map(() => null);
    } finally {
        clearTimeout(timer);
    }
}
