// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// `wallet.addresses.usage`: the import screens' used-address check. A missing
// answer must read as unknown, never as unused.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    ADDRESS_USAGE_MAX_PER_CHAIN,
    handleAddressUsage,
} from '../../../packages/extension/src/background/addressUsage.js';
import { dispatchPreHost, PRE_HOST_MESSAGE_TYPES } from '../../../packages/extension/src/background/sessionMeta.js';
import { _resetBatchSupportMemo } from '../../../packages/core/src/flows/balances.js';

const BTC = 'bitcoin-mainnet';
const DOGE = 'dogecoin-mainnet';

function explorer(usedAddresses = []) {
    const used = new Set(usedAddresses);
    return {
        getBalancesBatch: vi.fn(async (addresses) => Object.fromEntries(addresses.map((address) => [address, {
            balances: { data: [], total: 0 },
            address: {
                balances: { confirmed: '0', pending: '0', received: used.has(address) ? '0.5' : '0' },
                tracker_available: true,
            },
        }]))),
    };
}
const registry = (sdks) => ({ get: (chainId) => sdks[chainId] });
const itemsFor = (chainId, count) => Array.from({ length: count }, (_, i) => ({ chainId, address: `${chainId}-${i}` }));

beforeEach(() => _resetBatchSupportMemo());

describe('wallet.addresses.usage', () => {
    it('answers before a vault exists and opens no session', async () => {
        const beforeSessionStart = vi.fn();
        expect(PRE_HOST_MESSAGE_TYPES.has('wallet.addresses.usage')).toBe(true);
        const rows = await dispatchPreHost('wallet.addresses.usage', {
            items: [{ chainId: BTC, address: 'a' }, { chainId: DOGE, address: 'b' }, { chainId: BTC, address: 'c' }],
        }, { sdkRegistry: registry({ [BTC]: explorer(['c']), [DOGE]: explorer(['b']) }), beforeSessionStart, storageBackend: {}, sessionBackend: {}, metaBackend: {} });

        expect(rows).toEqual([
            { chainId: BTC, address: 'a', used: false },
            { chainId: DOGE, address: 'b', used: true },
            { chainId: BTC, address: 'c', used: true },
        ]);
        expect(beforeSessionStart).not.toHaveBeenCalled();
    });

    it('reads one batch per 20 addresses, whatever the count', async () => {
        const reads = [];
        for (const count of [1, 20, ADDRESS_USAGE_MAX_PER_CHAIN]) {
            const sdk = explorer();
            await handleAddressUsage({ items: itemsFor(BTC, count) }, { sdkRegistry: registry({ [BTC]: sdk }) });
            reads.push(sdk.getBalancesBatch.mock.calls.length);
        }
        expect(reads).toEqual([1, 1, 2]);
    });

    it('says unknown for a network it cannot read, and still answers the others', async () => {
        const down = { getBalancesBatch: vi.fn(async () => { throw new Error('explorer down'); }) };
        const silent = { getBalancesBatch: () => new Promise(() => {}) };
        const rows = await handleAddressUsage({
            items: [
                { chainId: BTC, address: 'a' }, { chainId: 'litecoin-mainnet', address: 'b' },
                { chainId: DOGE, address: 'c' }, { chainId: 'unknown-chain', address: 'd' },
            ],
        }, { sdkRegistry: registry({ [BTC]: explorer(['a']), 'litecoin-mainnet': down, [DOGE]: silent }), timeoutMs: 20 });

        expect(rows.map(({ used }) => used)).toEqual([true, null, null, null]);
    });

    it('refuses a malformed or oversized request', async () => {
        await expect(handleAddressUsage({}, {})).rejects.toThrow('items must be an array');
        await expect(handleAddressUsage({ items: [{ chainId: BTC }] }, {})).rejects.toThrow('needs a chainId and an address');
        await expect(handleAddressUsage({ items: itemsFor(BTC, ADDRESS_USAGE_MAX_PER_CHAIN + 1) }, {}))
            .rejects.toThrow('at most 40 addresses per network');
    });
});
