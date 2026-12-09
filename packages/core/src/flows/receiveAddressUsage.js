// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isBatchUnsupportedError } from './balances.js';
import { WALLET_HISTORY_BATCH_MAX } from './walletValueReads.js';
import {
    readAddressHistory,
    readWalletHistoryBatch,
} from '../shared/utils/addressHistoryStore.js';

const RECEIVE_ADDRESS_USAGE_LIMIT = 100;

function historyRows(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.rows)) return response.rows;
    return null;
}

function uniqueAddresses(addresses) {
    const unique = new Map();
    for (const address of addresses || []) {
        if (typeof address !== 'string' || address.length === 0) continue;
        const key = address.toLowerCase();
        if (!unique.has(key)) unique.set(key, address);
    }
    return [...unique.values()];
}

async function legacyUsage(messaging, walletId, chainId, addresses) {
    if (typeof messaging?.getAddressHistory !== 'function') return {};
    const results = await Promise.allSettled(addresses.map(async (address) => {
        const response = await readAddressHistory({ walletId, messaging, chainId, address });
        const rows = historyRows(response);
        if (rows === null) throw new Error('Address history is unreadable.');
        return [address, rows.length > 0];
    }));
    const usage = {};
    for (const result of results) {
        if (result.status === 'fulfilled') {
            const [address, used] = result.value;
            usage[address] = used;
        }
    }
    return usage;
}

async function batchUsage(messaging, walletId, chainId, addresses) {
    const usage = {};
    const remaining = new Map(addresses.map((address) => [address.toLowerCase(), address]));

    while (remaining.size > 0) {
        let answer;
        try {
            answer = await readWalletHistoryBatch({
                walletId,
                messaging,
                chainId,
                request: {
                    addresses: [...remaining.values()],
                    limit: RECEIVE_ADDRESS_USAGE_LIMIT,
                },
            });
            if (!answer || !Array.isArray(answer.actions)) {
                throw new Error('Batch address history is unreadable.');
            }
        } catch (error) {
            if (isBatchUnsupportedError(error)) {
                Object.assign(usage, await legacyUsage(messaging, walletId, chainId, [...remaining.values()]));
                return usage;
            }
            throw error;
        }

        if (answer.actions.length === 0) {
            for (const address of remaining.values()) usage[address] = false;
            return usage;
        }

        let matched = 0;
        for (const action of answer.actions) {
            if (!Array.isArray(action?.addresses)) continue;
            for (const address of action.addresses) {
                const key = String(address || '').toLowerCase();
                const requested = remaining.get(key);
                if (!requested) continue;
                usage[requested] = true;
                remaining.delete(key);
                matched += 1;
            }
        }
        if (matched === 0) {
            throw new Error('Batch address history did not name a requested address.');
        }
        if (!answer.next_cursor) {
            for (const address of remaining.values()) usage[address] = false;
            return usage;
        }
    }
    return usage;
}

/**
 * Resolve whether each address has confirmed activity. A complete merged page
 * proves unmatched addresses unused. For a capped page, remove the addresses
 * proven used and probe the remainder again.
 *
 * @param {{ messaging: any, walletId: string, chainId: string, addresses: string[] }} args
 * @returns {Promise<Record<string, boolean>>}
 */
export async function receiveAddressUsage({ messaging, walletId, chainId, addresses }) {
    const unique = uniqueAddresses(addresses);
    if (!chainId || unique.length === 0) return {};

    const chunks = [];
    for (let offset = 0; offset < unique.length; offset += WALLET_HISTORY_BATCH_MAX) {
        chunks.push(unique.slice(offset, offset + WALLET_HISTORY_BATCH_MAX));
    }
    const results = await Promise.allSettled(chunks.map((chunk) => (
        typeof messaging?.getWalletHistoryBatch === 'function'
            ? batchUsage(messaging, walletId, chainId, chunk)
            : legacyUsage(messaging, walletId, chainId, chunk)
    )));
    return Object.assign(
        {},
        ...results
            .filter((result) => result.status === 'fulfilled')
            .map((result) => result.value),
    );
}
