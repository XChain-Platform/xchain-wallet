// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';
import { encryptWalletSeed } from '../../../packages/core/src/crypto/walletBlob.js';
import { makeFreshKdfParams } from '../../../packages/core/src/crypto/kdf.js';
import { exportBackupFile, importBackupFile } from '../../../packages/core/src/flows/backupFile.js';
import { listContacts, saveContact } from '../../../packages/core/src/flows/contacts.js';
import { createWallet } from '../../../packages/core/src/schemas/wallet.js';
import { InMemoryBackend, Vault, emptyDocument, encodeDocument } from '../../../packages/core/src/storage/index.js';
import { planContactImport } from '../../../packages/core/src/shared/utils/contactImportPlan.js';
import { contactsFromVcard } from '../../../packages/core/src/shared/utils/vcard/contactsVcard.js';
import { contactsToVcard } from '../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS * 3 });

const VAULT_KEY = new Uint8Array(32).fill(44);
const WALLET_PASSWORD = 'profile-wallet-password';
const BACKUP_PASSWORD = 'profile-backup-password';
const AT = '2026-12-01T12:00:00.000Z';

const fastKdf = () => makeFreshKdfParams({ iterations: 1, memory: 8 * 1024 });

function collection(initial = []) {
    const records = new Map(initial.map((record) => [record.id, structuredClone(record)]));
    return {
        get: async (id) => structuredClone(records.get(id) ?? null),
        put: async (record) => { records.set(record.id, structuredClone(record)); },
        list: async () => [...records.values()].map((record) => structuredClone(record)),
        delete: async (id) => { records.delete(id); },
    };
}

function freshRestoreVault() {
    let settings = null;
    return {
        wallets: collection(),
        accounts: collection(),
        addresses: collection(),
        contacts: collection(),
        connectedSites: collection(),
        signers: collection(),
        pendingTxs: collection(),
        settings: {
            get: async () => structuredClone(settings),
            put: async (record) => { settings = structuredClone(record); },
        },
    };
}

async function walletRecord() {
    const sealed = await encryptWalletSeed({
        password: WALLET_PASSWORD,
        seed: new TextEncoder().encode('contact profile roundtrip seed'),
        kdfParams: fastKdf(),
    });
    return {
        ...createWallet({
            name: 'Contact profile wallet',
            origin: 'created',
            format: 'bip39',
            passphraseEnabled: false,
            encryptedSeed: sealed.encryptedSeed,
            kdfParams: sealed.kdfParams,
        }),
        id: 'wallet-contact-profile',
    };
}

const PROFILE = {
    name: 'Ada Lovelace',
    notes: '',
    entries: [{
        chain: 'bitcoin',
        address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
        label: 'Savings',
    }],
    postalAddresses: [
        {
            label: 'home',
            recipient: 'Ada Lovelace',
            street: '12 St James Square',
            extended: 'Second floor',
            locality: 'London',
            region: 'England',
            postalCode: 'SW1Y 4LB',
            country: 'United Kingdom',
            countryCode: 'GB',
        },
        {
            label: 'shipping',
            recipient: 'Ada Lovelace',
            street: '1 Engine Way',
            locality: 'Oxford',
            postalCode: 'OX1 1AA',
            country: 'United Kingdom',
            countryCode: 'GB',
        },
    ],
    phones: [{ label: 'mobile', value: '+44 7700 900123' }],
    emails: [{ label: 'home', value: 'ada@example.test' }],
};

describe('integration/flows contact profile done line', () => {
    it('survives lock, encrypted backup restore, and a duplicate vCard import plan', async () => {
        const backend = new InMemoryBackend();
        const source = new Vault({ backend, masterKey: VAULT_KEY });
        await source.open();
        const wallet = await walletRecord();
        await source.wallets.put(wallet);

        const saved = await saveContact({ vault: source, input: PROFILE });
        source.close();

        const reopened = new Vault({ backend, masterKey: VAULT_KEY });
        await reopened.open({ requireExisting: true });
        expect(await listContacts({ vault: reopened })).toEqual([saved]);

        const exported = await exportBackupFile({
            vault: reopened,
            walletId: wallet.id,
            password: BACKUP_PASSWORD,
            kdfParams: fastKdf(),
        });
        const restoredVault = freshRestoreVault();
        await importBackupFile({
            vault: restoredVault,
            fileContent: exported.fileContent,
            password: BACKUP_PASSWORD,
            walletPassword: WALLET_PASSWORD,
            devicePassword: WALLET_PASSWORD,
            mode: 'fresh',
        });

        const restored = saved;
        const restoredContacts = await restoredVault.contacts.list();
        expect(restoredContacts).toEqual([restored]);

        const parsed = contactsFromVcard(contactsToVcard([restored]));
        expect(parsed.refused).toEqual([]);
        const plan = planContactImport(restoredContacts, parsed.candidates);
        expect(plan).toHaveLength(1);
        expect(plan[0].status.toLowerCase()).toBe('duplicate');
    });

    it('lists a pre-profile backend record without adding profile keys', async () => {
        const raw = {
            schemaVersion: 1,
            id: 'contact-before-profiles',
            name: 'Grace Hopper',
            notes: 'Compiler pioneer',
            entries: [{ chain: 'bitcoin', address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', label: 'Main' }],
            avatarSeed: 'grace',
            createdAt: AT,
            updatedAt: AT,
        };
        const document = { ...emptyDocument(), contacts: [raw] };
        const backend = new InMemoryBackend(await encodeDocument(VAULT_KEY, document));
        const vault = new Vault({ backend, masterKey: VAULT_KEY });

        await vault.open({ requireExisting: true });

        expect(await listContacts({ vault })).toEqual([raw]);
    });
});
