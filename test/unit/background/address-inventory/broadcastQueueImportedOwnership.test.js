// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';

const CHAIN = 'bitcoin-regtest';
const WALLET = 'wallet-1';
const SOURCE = 'bcrt1qsource';

function queueHost() {
    const vault = {
        wallets: {
            get: async () => ({ id: WALLET, importedKeys: [{ addressId: 'smuggled' }] }),
        },
        accounts: { findBy: async () => [{ id: 'own-account', walletId: WALLET }] },
        addresses: { list: async () => [{
            id: 'smuggled',
            accountId: 'foreign-account',
            chain: 'bitcoin',
            network: 'regtest',
            address: SOURCE,
        }] },
        pendingTxs: {
            findBy: async (_field, status) => (status === 'queued' ? [{
                id: 'queued-1',
                chain: 'bitcoin',
                network: 'regtest',
                fromAddress: SOURCE,
                action: 'SEND',
                actionSummary: 'Send token',
                status: 'queued',
                txHex: '00',
                createdAt: '2026-01-01T00:00:00.000Z',
            }] : []),
        },
        settings: { get: async () => ({}) },
    };
    return createBackgroundHost({
        vault,
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }),
            list: () => [],
            chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => ({}), for: () => ({}) },
        broadcastQueueStorage: {
            load: async () => ({}), save: async () => {}, clear: async () => {},
        },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

describe('broadcast queue imported-address ownership', () => {
    it('does not restore a queued row from a foreign-account address', async () => {
        const response = await queueHost().handle({
            type: 'broadcast.queue.list',
            request: { walletId: WALLET },
        });

        expect(response.ok).toBe(true);
        expect(response.result).toEqual([]);
    });
});
