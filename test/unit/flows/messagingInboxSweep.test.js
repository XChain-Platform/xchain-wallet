// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Unit: getMessagingInboxSweep. Asserts the per-account sweep merges and
// de-dupes messages across addresses, tolerates a per-address transport
// failure, and aborts on an auth-class error.

import { describe, it, expect } from 'vitest';
import { getMessagingInboxSweep } from '../../../packages/core/src/flows/messagingInbox.js';
import { encodeWif } from '../../../packages/core/src/crypto/wif.js';

// Address records keyed by id. All HD on one chain for simplicity, in an
// account of wallet w1, the wallet every sweep below runs for.
const ADDRS = {
    a1: { address: 'ADDR_ONE', chain: 'bitcoin', network: 'regtest', derivationPath: "m/84'/0'/0'/0/0", source: 'hd', accountId: 'acct-1' },
    a2: { address: 'ADDR_TWO', chain: 'bitcoin', network: 'regtest', derivationPath: "m/84'/0'/0'/2/0", source: 'hd', accountId: 'acct-1' },
};

// The session signer may only export keys for wallet w1's own addresses.
function walletVault(records) {
    return {
        addresses: { get: async (id) => records[id] || null },
        accounts: { get: async (id) => (id === 'acct-1' ? { id, walletId: 'w1' } : null) },
        wallets: { get: async (id) => (id === 'w1' ? { id, importedKeys: [] } : null) },
    };
}

function makeDeps(messagesByAddress, { throwFor } = {}) {
    const vault = walletVault(ADDRS);
    const chainRegistry = { chainIdFor: () => 'bitcoin' };
    const sdkRegistry = {
        get: () => ({
            getMessagesForAddress: async (address) => {
                if (throwFor && throwFor[address]) throw throwFor[address];
                return messagesByAddress[address] || [];
            },
        }),
    };
    const signer = {
        id: 'w1',
        exportWifForPath: () => 'WIF',
        exportWifForAddressId: () => 'WIF',
    };
    return { vault, chainRegistry, sdkRegistry, signer };
}

describe('getMessagingInboxSweep', () => {
    it('merges and de-dupes messages across the account address union', async () => {
        const { vault, chainRegistry, sdkRegistry, signer } = makeDeps({
            ADDR_ONE: [{ txid: 't1', timestamp: 10 }, { txid: 't2', timestamp: 20 }],
            ADDR_TWO: [{ txid: 't2', timestamp: 20 }, { txid: 't3', timestamp: 5 }],
        });
        const res = await getMessagingInboxSweep({
            vault, walletId: 'w1', chainRegistry, sdkRegistry, signer,
            addressIds: ['a1', 'a2'],
        });
        // t2 appears under both addresses; de-duped to one. Sorted newest-first.
        expect(res.messages.map((m) => m.txid)).toEqual(['t2', 't1', 't3']);
        expect(res.addresses).toEqual(['ADDR_ONE', 'ADDR_TWO']);
        expect(res.errors).toEqual([]);
    });

    it('tolerates a per-address transport failure and records it', async () => {
        const boom = new Error('explorer 503');
        const { vault, chainRegistry, sdkRegistry, signer } = makeDeps(
            { ADDR_ONE: [{ txid: 't1', timestamp: 10 }] },
            { throwFor: { ADDR_TWO: boom } },
        );
        const res = await getMessagingInboxSweep({
            vault, walletId: 'w1', chainRegistry, sdkRegistry, signer,
            addressIds: ['a1', 'a2'],
        });
        expect(res.messages.map((m) => m.txid)).toEqual(['t1']);
        expect(res.addresses).toEqual(['ADDR_ONE']);
        expect(res.errors).toHaveLength(1);
        expect(res.errors[0].addressId).toBe('a2');
    });

    it('aborts the whole sweep on an auth-class error', async () => {
        const authErr = new Error('wrong password');
        authErr.name = 'WrongPasswordError';
        const { vault, chainRegistry, sdkRegistry, signer } = makeDeps(
            {},
            { throwFor: { ADDR_ONE: authErr } },
        );
        await expect(getMessagingInboxSweep({
            vault, walletId: 'w1', chainRegistry, sdkRegistry, signer,
            addressIds: ['a1', 'a2'],
        })).rejects.toThrow(/wrong password/);
    });

    it('prefers the home-chain row when a txid collides across chains (MSG-2)', async () => {
        // Two addresses on different chains, so the sweep's cross-chain scan
        // set is ['dogecoin', 'bitcoin'] (address-list order puts dogecoin
        // first). A hostile dogecoin indexer returns a row with the same txid
        // as a genuine bitcoin message. Home-chain priority must make the
        // bitcoin row win for the bitcoin-homed address despite dogecoin
        // appearing earlier in the scan list.
        const addrs = {
            d1: { address: 'ADDR_DOGE', chain: 'dogecoin', network: 'regtest', derivationPath: "m/84'/3'/0'/0/0", source: 'hd', accountId: 'acct-1' },
            b1: { address: 'ADDR_BTC', chain: 'bitcoin', network: 'regtest', derivationPath: "m/84'/0'/0'/0/0", source: 'hd', accountId: 'acct-1' },
        };
        const vault = walletVault(addrs);
        const chainRegistry = {
            chainIdFor: (chain) => chain,
            get: () => ({ wifVersionByte: 0xef }),
        };
        const sdkRegistry = {
            get: (chainId) => ({
                getMessagesForAddress: async (address) => {
                    if (address === 'ADDR_BTC' && chainId === 'bitcoin') {
                        return [{ txid: 'collide', text: 'genuine', timestamp: 10 }];
                    }
                    if (address === 'ADDR_BTC' && chainId === 'dogecoin') {
                        return [{ txid: 'collide', text: 'forged', timestamp: 10 }];
                    }
                    return [];
                },
            }),
        };
        const signer = {
            id: 'w1',
            exportWifForPath: () => encodeWif(new Uint8Array(32).fill(7), 0xef),
            exportWifForAddressId: () => encodeWif(new Uint8Array(32).fill(7), 0xef),
        };
        const res = await getMessagingInboxSweep({
            vault, walletId: 'w1', chainRegistry, sdkRegistry, signer,
            addressIds: ['d1', 'b1'],
        });
        expect(res.messages).toHaveLength(1);
        expect(res.messages[0].text).toBe('genuine');
        expect(res.messages[0].chainId).toBe('bitcoin');
    });

    it('requires a non-empty addressIds array', async () => {
        const { vault, chainRegistry, sdkRegistry, signer } = makeDeps({});
        await expect(getMessagingInboxSweep({
            vault, walletId: 'w1', chainRegistry, sdkRegistry, signer, addressIds: [],
        })).rejects.toThrow(/non-empty array/);
    });
});
