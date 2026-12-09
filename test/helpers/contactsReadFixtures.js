// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { vi } from 'vitest';
import { deriveMasterKeyAsync } from '../../packages/core/src/crypto/index.js';
import { InMemoryBackend, Vault } from '../../packages/core/src/storage/index.js';
import { countCalls } from './readCounter.js';

const KDF = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 1,
    memory: 8192,
    parallelism: 1,
};
const AT = '2026-10-13T18:00:00.000Z';

let masterKey;

export function profileContacts(count, { prefix = 'c' } = {}) {
    return Array.from({ length: count }, (_, index) => {
        const address = `bc1q${prefix}${index}`;
        return {
            schemaVersion: 1,
            id: `${prefix}-${index}`,
            name: `${prefix} Contact ${index}`,
            notes: '',
            avatarSeed: address,
            entries: [{ chain: 'bitcoin', address, label: '' }],
            createdAt: AT,
            updatedAt: AT,
            phones: [{ label: 'mobile', value: `+1 555 010 ${String(index).padStart(4, '0')}` }],
            emails: [{ label: 'work', value: `${prefix}${index}@example.com` }],
            postalAddresses: [{
                label: 'home',
                street: `${index} ${prefix} Street`,
                locality: 'Test City',
                region: 'CA',
                postalCode: String(90000 + index),
                countryCode: 'US',
            }],
        };
    });
}

export async function openCountedContactsVault(stored = []) {
    masterKey ??= await deriveMasterKeyAsync('contacts-read-count-device', KDF);
    const backend = new InMemoryBackend();
    const vault = new Vault({ backend, masterKey });
    await vault.open();
    await vault.contacts.putMany(stored);

    const contacts = vault.contacts;
    const counter = countCalls(contacts);
    let list;
    let putMany;
    try {
        vault.contacts = counter.api;
        if (vault.contacts !== counter.api) throw new Error('contacts collection is not assignable');
    } catch {
        list = vi.spyOn(contacts, 'list');
        putMany = vi.spyOn(contacts, 'putMany');
    }
    const save = vi.spyOn(backend, 'save');

    return {
        vault,
        counts: () => ({
            list: list ? list.mock.calls.length : (counter.counts.list ?? 0),
            putMany: putMany ? putMany.mock.calls.length : (counter.counts.putMany ?? 0),
            save: save.mock.calls.length,
        }),
    };
}
