// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Accept a Large Send source only when it is one of the wallet's account
// addresses or a private key imported into this wallet.

import { secp256k1 } from '@noble/curves/secp256k1';
import { describe, expect, it, vi } from 'vitest';
import { createJobStore } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import {
    handleLargeMultiSendStart,
    largeMultiSendSigningSource,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createAddress } from '../../../../packages/core/src/schemas/address.js';

const WALLET = 'wallet-1';
const PUBLIC_KEY = `02${'11'.repeat(32)}`;
const REFUSED = /source address record is required/;

const CHAINS = [
    ['bitcoin-mainnet', 'bitcoin', '1ImportedBitcoinSource'],
    ['dogecoin-mainnet', 'dogecoin', 'DImportedDogecoinSource'],
];

function importedAddress(chain, address) {
    return createAddress({
        accountId: null,
        chain,
        network: 'mainnet',
        source: 'imported-wif',
        addressType: 'p2pkh',
        derivationPath: null,
        address,
        publicKey: PUBLIC_KEY,
        signerId: WALLET,
    });
}

function vaultWith({ addresses, accounts = [], wallets = [] }) {
    const pending = new Map();
    const read = (rows) => ({
        get: vi.fn(async (id) => rows.find((row) => row.id === id) ?? null),
        list: vi.fn(async () => rows),
        findBy: vi.fn(async (field, value) => rows.filter((row) => row[field] === value)),
    });
    return {
        addresses: read(addresses),
        accounts: read(accounts),
        wallets: read(wallets),
        settings: { get: async () => ({}) },
        pendingTxs: {
            get: async (id) => structuredClone(pending.get(id) ?? null),
            list: async () => [...pending.values()].map((row) => structuredClone(row)),
            put: async (row) => { pending.set(row.id, structuredClone(row)); },
        },
    };
}

function holding(address) {
    return vaultWith({
        addresses: [address],
        wallets: [{ id: WALLET, importedKeys: [{ addressId: address.id }] }],
    });
}

async function storeJob(vault, chain, from) {
    await createJobStore({ vault, walletId: WALLET }).create({
        jobId: 'job-1',
        chain,
        from,
        carrier: 'data',
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: 'SEND|1|TOKEN|to|1' }],
    });
}

describe.each(CHAINS)('Large Send from a private key imported on %s', (chainId, chain, address) => {
    it('accepts the key as the start source, named by its address id with no path', async () => {
        const record = importedAddress(chain, address);
        await expect(largeMultiSendSigningSource('start', { walletId: WALLET, from: address }, {
            vault: holding(record),
        })).resolves.toEqual({
            address,
            publicKey: PUBLIC_KEY,
            addressId: record.id,
            derivationPath: null,
            addressType: 'p2pkh',
        });
    });

    // Cover private keys whose public point has an odd and an even y.
    it.each([1, 2, 3, 4, 5, 6])('names uncompressed key %i by its compressed public key', async (scalar) => {
        const key = new Uint8Array(32);
        key[31] = scalar;
        const publicKey = Buffer.from(secp256k1.getPublicKey(key, false)).toString('hex');
        const source = await largeMultiSendSigningSource('start', { walletId: WALLET, from: address }, {
            vault: holding({ ...importedAddress(chain, address), publicKey }),
        });
        expect(source.publicKey).toBe(Buffer.from(secp256k1.getPublicKey(key, true)).toString('hex'));
    });

    it('accepts the key as the resume source', async () => {
        const record = importedAddress(chain, address);
        const vault = holding(record);
        await storeJob(vault, chainId, address);
        await expect(largeMultiSendSigningSource('resume', { walletId: WALLET, jobId: 'job-1' }, { vault }))
            .resolves.toMatchObject({ address, addressId: record.id });
    });

    it('stores the job and reaches the funding build on start', async () => {
        const vault = holding(importedAddress(chain, address));
        const sdk = {
            encoder: {
                getFeeTiers: async () => ({ high: { rate: 1 } }),
                createTx: async () => { throw new Error('reached the funding build'); },
            },
            wallet: {},
            getTransaction: async () => null,
            getAction: async () => null,
        };
        await expect(handleLargeMultiSendStart({
            walletId: WALLET,
            chainId,
            from: address,
            rows: [{ address: 'recipient', tick: 'XCHAIN', amount: '1' }],
            feeRate: 1,
        }, {
            vault,
            chainRegistry: defaultRegistry(),
            sdkRegistry: { get: () => sdk },
            signer: { kind: 'software', signPsbt: vi.fn() },
        })).rejects.toThrow('reached the funding build');
        await expect(createJobStore({ vault, walletId: WALLET }).list()).resolves.toHaveLength(1);
    });

    const other = { id: 'wallet-2', importedKeys: [] };
    const refusals = {
        'an address no wallet record names': () => vaultWith({
            addresses: [], wallets: [{ id: WALLET, importedKeys: [] }],
        }),
        'a key imported into another wallet': () => {
            const record = importedAddress(chain, address);
            return vaultWith({
                addresses: [record],
                wallets: [
                    { id: WALLET, importedKeys: [] },
                    { ...other, importedKeys: [{ addressId: record.id }] },
                ],
            });
        },
        'a watch-only address with no account': () => vaultWith({
            addresses: [{ ...importedAddress(chain, address), source: 'watch-only' }],
            wallets: [{ id: WALLET, importedKeys: [] }],
        }),
        'an account address of another wallet, even one listed as imported here': () => {
            const record = { ...importedAddress(chain, address), source: 'hd', accountId: 'account-2' };
            return vaultWith({
                addresses: [record],
                accounts: [{ id: 'account-2', walletId: other.id }],
                wallets: [{ id: WALLET, importedKeys: [{ addressId: record.id }] }, other],
            });
        },
        'an imported key while the wallet record cannot be read': () => {
            const vault = holding(importedAddress(chain, address));
            vault.wallets.get.mockRejectedValue(new Error('unreadable'));
            return vault;
        },
    };

    it.each(Object.keys(refusals))('refuses %s at start and at resume', async (name) => {
        const vault = refusals[name]();
        await storeJob(vault, chainId, address);
        await expect(largeMultiSendSigningSource('start', { walletId: WALLET, from: address }, { vault }))
            .rejects.toThrow(REFUSED);
        await expect(largeMultiSendSigningSource('resume', { walletId: WALLET, jobId: 'job-1' }, { vault }))
            .rejects.toThrow(REFUSED);
    });
});
