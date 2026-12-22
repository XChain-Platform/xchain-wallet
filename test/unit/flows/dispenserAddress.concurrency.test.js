// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, it, expect } from 'vitest';
import { dispenserAddress } from '../../../packages/core/src/flows/dispenserAddress.js';
import { receiveAddress } from '../../../packages/core/src/flows/receiveAddress.js';

function memCollection(initial = []) {
    const records = new Map(initial.map((record) => [record.id, structuredClone(record)]));
    return {
        get: async (id) => (records.has(id) ? structuredClone(records.get(id)) : null),
        put: async (record) => { records.set(record.id, structuredClone(record)); },
        list: async () => Array.from(records.values(), (record) => structuredClone(record)),
        findBy: async (field, value) => Array.from(records.values())
            .filter((record) => record[field] === value)
            .map((record) => structuredClone(record)),
    };
}

function makeVault() {
    return {
        accounts: memCollection([{
            schemaVersion: 1,
            id: 'acct-a',
            walletId: 'w1',
            name: 'A',
            index: 0,
            createdAt: '2026-01-01T00:00:00.000Z',
        }]),
        addresses: memCollection(),
    };
}

const descriptor = {
    coin: 'bitcoin',
    networkKind: 'regtest',
    defaultAddressType: 'p2wpkh',
    addressTypes: ['p2wpkh', 'p2pkh'],
};

function makeSigner() {
    return {
        id: 'software-test',
        kind: 'software',
        async getAddresses({ accountIndex, change, startIndex }) {
            return [{
                index: startIndex,
                address: `addr_${accountIndex}_${change}_${startIndex}`,
                publicKey: `pub_${accountIndex}_${change}_${startIndex}`,
                path: `m/84'/0'/${accountIndex}'/${change}/${startIndex}`,
            }];
        },
        lock() {},
    };
}

function base(vault, overrides = {}) {
    return {
        vault,
        walletId: 'w1',
        signer: makeSigner(),
        chainRegistry: { get: () => descriptor },
        sdkRegistry: { get: () => ({}) },
        chainId: 'bitcoin',
        accountId: 'acct-a',
        ...overrides,
    };
}

describe('dispenserAddress concurrent calls', () => {
    it('gives two simultaneous dispenser calls different external indexes', async () => {
        const vault = makeVault();
        const [first, second] = await Promise.all([
            dispenserAddress(base(vault)),
            dispenserAddress(base(vault)),
        ]);
        expect(first.address).not.toBe(second.address);
        const stored = await vault.addresses.list();
        expect(new Set(stored.map((record) => record.address)).size).toBe(2);
    });

    it('serializes a receive allocation with a dispenser allocation', async () => {
        const vault = makeVault();
        const [receive, dispenser] = await Promise.all([
            receiveAddress(base(vault)),
            dispenserAddress(base(vault)),
        ]);
        expect(receive.address).not.toBe(dispenser.address);
        const stored = await vault.addresses.list();
        expect(new Set(stored.map((record) => record.address)).size).toBe(2);
    });

    it('lets a later dispenser allocation run after a failure', async () => {
        const vault = makeVault();
        await expect(dispenserAddress(base(vault, { accountId: 'missing' })))
            .rejects.toThrow();
        await expect(dispenserAddress(base(vault)))
            .resolves.toMatchObject({ derivationPath: "m/84'/0'/0'/0/0" });
    });
});
