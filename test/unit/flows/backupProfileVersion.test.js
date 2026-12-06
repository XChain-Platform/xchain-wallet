// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';
import {
    decodeBackupEnvelope,
    encodeBackupEnvelope,
    parseBackupEnvelope,
    stringifyBackupEnvelope,
} from '../../../packages/core/src/crypto/index.js';
import {
    exportBackupFile,
    importBackupFile,
    verifyBackupFileForRestore,
} from '../../../packages/core/src/flows/backupFile.js';
import {
    CURRENT_VERSION,
    validateContact,
} from '../../../packages/core/src/schemas/contact.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const CREATED_AT = '2026-11-29T12:00:00.000Z';
const BACKUP_PASSWORD = 'profile-backup-password';
const OLDER_V1_BACKUP = path.join(
    process.cwd(),
    'test/fixtures/backup-older-v1/profile-backup-v1.json',
);
const KDF_PARAMS = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 2,
    memory: 8192,
    parallelism: 1,
};
const CONTACT = {
    schemaVersion: CURRENT_VERSION,
    id: 'contact-full-profile',
    name: 'Ada Lovelace',
    notes: 'Portable contact',
    entries: [{ chain: 'bitcoin', address: '1Ada', label: 'Wallet' }],
    avatarSeed: '1Ada',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    postalAddress: {
        label: 'home',
        street: '12 Analytical Engine Way',
        city: 'London',
        country: 'United Kingdom',
    },
    phones: [{ value: '+44 20 7946 0100', label: 'mobile' }],
};
const TRANSITIONAL_CONTACT = { ...CONTACT, schemaVersion: 2 };

function clone(value) {
    return value == null ? value : structuredClone(value);
}

function collection(initial = []) {
    const records = new Map(initial.map((record) => [record.id, clone(record)]));
    return {
        get: vi.fn(async (id) => clone(records.get(id) ?? null)),
        list: vi.fn(async () => [...records.values()].map(clone)),
        put: vi.fn(async (record) => { records.set(record.id, clone(record)); }),
        delete: vi.fn(async (id) => { records.delete(id); }),
    };
}

function vault({ wallet = null, contacts = [] } = {}) {
    return {
        wallets: collection(wallet ? [wallet] : []),
        accounts: collection(),
        addresses: collection(),
        contacts: collection(contacts),
        connectedSites: collection(),
        signers: collection(),
        pendingTxs: collection(),
        settings: {
            get: vi.fn(async () => null),
            put: vi.fn(async () => {}),
        },
    };
}

describe('full profile backup version compatibility', () => {
    it('keeps profile contacts and encrypted backups readable as version 1', async () => {
        expect(CONTACT.schemaVersion).toBe(1);
        expect(validateContact(CONTACT)).toEqual({ ok: true, errors: [] });

        const olderV1File = await readFile(OLDER_V1_BACKUP, 'utf8');
        const olderV1Payload = await decodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            envelope: parseBackupEnvelope(olderV1File),
        });
        expect(validateContact(olderV1Payload.contacts[0])).toEqual({ ok: true, errors: [] });
        expect(validateContact({ ...olderV1Payload.contacts[0], schemaVersion: 2 }).ok).toBe(false);

        const wallet = {
            schemaVersion: 4,
            id: 'wallet-profile-backup',
            name: 'Profile backup',
            createdAt: CREATED_AT,
            origin: 'created',
            format: 'bip39',
            passphraseEnabled: false,
            encryptionAlgorithm: 'aes-256-gcm',
            encryptedSeed: '',
            encryptedPassphrase: null,
            kdfParams: KDF_PARAMS,
            importedKeys: [],
            activeAddressByChainId: {},
            multisigs: [],
            walletMode: 'full',
        };
        const exported = await exportBackupFile({
            vault: vault({ wallet, contacts: [TRANSITIONAL_CONTACT] }),
            walletId: wallet.id,
            password: BACKUP_PASSWORD,
            kdfParams: KDF_PARAMS,
        });
        const payload = await decodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            envelope: parseBackupEnvelope(exported.fileContent),
        });

        expect(exported.fileContent).not.toContain(CONTACT.phones[0].value);
        expect(payload.payloadVersion).toBe(1);
        expect(payload.contacts).toEqual([CONTACT]);

        const malformedProfileFile = stringifyBackupEnvelope(await encodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            payload: {
                ...payload,
                contacts: [{
                    ...payload.contacts[0],
                    phones: [{ value: 'not a phone', label: 'mobile' }],
                }],
            },
            walletName: payload.wallet.name,
            kdfParams: KDF_PARAMS,
        }));
        const repairedTarget = vault();
        await importBackupFile({
            vault: repairedTarget,
            fileContent: malformedProfileFile,
            password: BACKUP_PASSWORD,
        });
        const { phones: _phones, ...contactWithoutPhones } = CONTACT;
        expect(await repairedTarget.contacts.list()).toEqual([contactWithoutPhones]);

        const versionTwoFile = stringifyBackupEnvelope(await encodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            payload: { ...payload, payloadVersion: 2, contacts: [TRANSITIONAL_CONTACT] },
            walletName: payload.wallet.name,
            kdfParams: KDF_PARAMS,
        }));
        await expect(verifyBackupFileForRestore({
            fileContent: versionTwoFile,
            password: BACKUP_PASSWORD,
        })).resolves.toMatchObject({ verified: true });
        const betaTarget = vault();
        const betaRestored = await importBackupFile({
            vault: betaTarget,
            fileContent: versionTwoFile,
            password: BACKUP_PASSWORD,
        });
        expect(betaRestored.payload.payloadVersion).toBe(1);
        expect(await betaTarget.contacts.list()).toEqual([CONTACT]);

        const { schemaVersion: _walletSchemaVersion, ...walletWithoutSchemaVersion } = payload.wallet;
        const versionTwoWithoutWalletSchemaFile = stringifyBackupEnvelope(await encodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            payload: {
                ...payload,
                payloadVersion: 2,
                wallet: walletWithoutSchemaVersion,
            },
            walletName: payload.wallet.name,
            kdfParams: KDF_PARAMS,
        }));
        await expect(verifyBackupFileForRestore({
            fileContent: versionTwoWithoutWalletSchemaFile,
            password: BACKUP_PASSWORD,
        })).rejects.toThrow('wallet has no schemaVersion');
        await expect(importBackupFile({
            vault: vault(),
            fileContent: versionTwoWithoutWalletSchemaFile,
            password: BACKUP_PASSWORD,
        })).rejects.toThrow('wallet has no schemaVersion');

        const target = vault();
        const restored = await importBackupFile({
            vault: target,
            fileContent: exported.fileContent,
            password: BACKUP_PASSWORD,
        });

        expect(restored.payload.payloadVersion).toBe(1);
        expect(await target.contacts.list()).toEqual([CONTACT]);

        await expect(verifyBackupFileForRestore({
            fileContent: olderV1File,
            password: BACKUP_PASSWORD,
        })).resolves.toMatchObject({ verified: true });
        const olderTarget = vault();
        const olderRestored = await importBackupFile({
            vault: olderTarget,
            fileContent: olderV1File,
            password: BACKUP_PASSWORD,
        });

        expect(olderRestored.payload.payloadVersion).toBe(1);
        expect(await olderTarget.contacts.list()).toEqual([CONTACT]);

        // The older build cannot run here without git history, so pin today's export to the
        // envelope and payload fields that build wrote, which is what it reads back.
        const exportedEnvelope = parseBackupEnvelope(exported.fileContent);
        const olderEnvelope = parseBackupEnvelope(olderV1File);
        expect(Object.keys(exportedEnvelope).sort()).toEqual(Object.keys(olderEnvelope).sort());
        expect(exportedEnvelope.formatVersion).toBe(olderEnvelope.formatVersion);
        const exportedPayload = await decodeBackupEnvelope({
            password: BACKUP_PASSWORD,
            envelope: exportedEnvelope,
        });
        expect(Object.keys(exportedPayload).sort()).toEqual(Object.keys(olderV1Payload).sort());
        expect(exportedPayload.payloadVersion).toBe(olderV1Payload.payloadVersion);
    });
});
