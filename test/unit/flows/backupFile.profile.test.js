// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

const capture = vi.hoisted(() => ({ payload: null }));

vi.mock('../../../packages/core/src/crypto/index.js', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        encodeBackupEnvelope: vi.fn(async (input) => {
            capture.payload = structuredClone(input.payload);
            return {
                magic: 'XCHAIN-WALLET-BACKUP',
                formatVersion: 1,
                createdAt: '2026-11-30T12:00:00.000Z',
                walletName: input.walletName,
                encryption: { algorithm: 'aes-256-gcm', kdf: input.kdfParams, iv: 'aXY=', tag: 'dGFn' },
                payload: 'Y2lwaGVydGV4dA==',
            };
        }),
        decodeBackupEnvelope: vi.fn(async () => structuredClone(capture.payload)),
    };
});

import { exportBackupFile, importBackupFile } from '../../../packages/core/src/flows/backupFile.js';

const AT = '2026-11-30T12:00:00.000Z';
const KDF = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 3,
    memory: 65536,
    parallelism: 1,
};

function collection(initial = []) {
    const records = new Map(initial.map((record) => [record.id, structuredClone(record)]));
    return {
        get: vi.fn(async (id) => structuredClone(records.get(id) ?? null)),
        list: vi.fn(async () => [...records.values()].map((record) => structuredClone(record))),
        put: vi.fn(async (record) => { records.set(record.id, structuredClone(record)); }),
        delete: vi.fn(async (id) => { records.delete(id); }),
    };
}

function vault(contacts = [], withWallet = false) {
    const wallet = {
        schemaVersion: 3,
        id: 'wallet-profile',
        name: 'Profile backup',
        createdAt: AT,
        origin: 'created',
        format: 'bip39',
        passphraseEnabled: false,
        encryptionAlgorithm: 'aes-256-gcm',
        encryptedSeed: '',
        encryptedPassphrase: null,
        kdfParams: KDF,
        importedKeys: [],
        multisigs: [],
    };
    return {
        wallet,
        store: {
            wallets: collection(withWallet ? [wallet] : []),
            accounts: collection(),
            addresses: collection(),
            contacts: collection(contacts),
            connectedSites: collection(),
            signers: collection(),
            pendingTxs: collection(),
            settings: { get: vi.fn(async () => null), put: vi.fn(async () => {}) },
        },
    };
}

function fullProfileContact(overrides = {}) {
    return {
        schemaVersion: 2,
        id: 'contact-profile',
        name: 'Ada Lovelace',
        notes: 'Analytical Engine',
        entries: [{ chain: 'bitcoin', address: 'bc1qada', label: 'Ada' }],
        avatarSeed: 'ada',
        createdAt: AT,
        updatedAt: AT,
        look: { colour: '#123456', shape: 'rounded' },
        postalAddresses: [{
            label: 'home', recipient: 'Ada Lovelace', street: '1 Engine Way',
            locality: 'London', postalCode: 'N1 1AA', country: 'United Kingdom', countryCode: 'GB',
        }],
        phones: [{ label: 'work', value: '+44 20 7946 0958' }],
        emails: [{ label: 'work', value: 'ada@example.test' }],
        website: 'https://example.test/ada',
        birthday: '1915-12-10',
        ...overrides,
    };
}

async function exportContact(contact) {
    const source = vault([contact], true);
    return exportBackupFile({
        vault: source.store,
        walletId: source.wallet.id,
        password: 'backup-password',
        kdfParams: KDF,
    });
}

async function restoreContact(fileContent, contacts = []) {
    const target = vault(contacts);
    const result = await importBackupFile({
        vault: target.store,
        fileContent,
        password: 'backup-password',
        onConflict: 'preserve',
    });
    return { target: target.store, result };
}

beforeEach(() => {
    capture.payload = null;
});

describe('backup contact profiles', () => {
    it('exports and restores a full profile without losing fields', async () => {
        const contact = fullProfileContact();
        const exported = await exportContact(contact);
        const { target } = await restoreContact(exported.fileContent);

        expect(await target.contacts.get(contact.id)).toEqual({
            ...contact,
            schemaVersion: 1,
        });
    });

    it('drops only a malformed profile kind and restores the contact', async () => {
        const contact = fullProfileContact();
        const exported = await exportContact(contact);
        capture.payload.contacts[0].phones = [{ label: 'work', value: 'not a phone' }];
        const { phones: _phones, ...withoutPhones } = contact;
        const { target } = await restoreContact(exported.fileContent);

        expect(await target.contacts.get(contact.id)).toEqual({
            ...withoutPhones,
            schemaVersion: 1,
        });
    });

    it('fills missing profile and look fields in preserve mode without overwriting', async () => {
        const incoming = fullProfileContact({ emails: undefined, birthday: undefined });
        const exported = await exportContact(incoming);
        const existing = {
            schemaVersion: 1,
            id: incoming.id,
            name: 'Local Ada',
            notes: '',
            entries: incoming.entries,
            avatarSeed: 'local-ada',
            createdAt: AT,
            updatedAt: AT,
            website: 'https://local.example.test',
        };
        const { target, result } = await restoreContact(exported.fileContent, [existing]);

        expect(await target.contacts.get(incoming.id)).toEqual({
            ...existing,
            schemaVersion: 1,
            look: incoming.look,
            postalAddresses: incoming.postalAddresses,
            phones: incoming.phones,
        });
        expect(result.writes.contacts).toBe(1);
        expect(result.skipped.contacts).toBe(0);

        const repeated = await importBackupFile({
            vault: target,
            fileContent: exported.fileContent,
            password: 'backup-password',
            onConflict: 'preserve',
        });
        expect(repeated.writes.contacts).toBe(0);
        expect(repeated.skipped.contacts).toBe(1);
    });
});
