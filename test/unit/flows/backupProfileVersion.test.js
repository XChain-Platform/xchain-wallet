// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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
const OLDER_V1_BUILD = '9517393eb091f7f34044068da3a18a44a39d0688';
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

let olderBuildRoot;
let olderValidateContact;
let olderImportBackupFile;

beforeAll(async () => {
    const tempParent = path.join(process.cwd(), 'tmp');
    mkdirSync(tempParent, { recursive: true });
    olderBuildRoot = await mkdtemp(path.join(tempParent, 'older-v1-build-'));
    const archive = execFileSync('git', [
        'archive', '--format=tar', OLDER_V1_BUILD,
        'packages/core/package.json',
        'packages/core/src',
        'packages/signers-ledger/package.json',
        'packages/signers-ledger/src',
        'packages/signers-trezor/package.json',
        'packages/signers-trezor/src',
    ], { maxBuffer: 50 * 1024 * 1024 });
    const extracted = spawnSync('tar', ['-xf', '-', '-C', olderBuildRoot], { input: archive });
    if (extracted.status !== 0) {
        throw new Error(extracted.stderr.toString());
    }
    const contactModule = await import(pathToFileURL(path.join(
        olderBuildRoot, 'packages/core/src/schemas/contact.js',
    )).href);
    const backupModule = await import(pathToFileURL(path.join(
        olderBuildRoot, 'packages/core/src/flows/backupFile.js',
    )).href);
    olderValidateContact = contactModule.validateContact;
    olderImportBackupFile = backupModule.importBackupFile;
}, ARGON2ID_TEST_TIMEOUT_MS);

afterAll(async () => {
    if (olderBuildRoot) await rm(olderBuildRoot, { recursive: true, force: true });
}, ARGON2ID_TEST_TIMEOUT_MS);

describe('full profile backup version compatibility', () => {
    it('keeps profile contacts and encrypted backups readable as version 1', async () => {
        expect(CONTACT.schemaVersion).toBe(1);
        expect(validateContact(CONTACT)).toEqual({ ok: true, errors: [] });
        expect(olderValidateContact(CONTACT)).toEqual({ ok: true, errors: [] });
        expect(olderValidateContact({ ...CONTACT, schemaVersion: 2 }).ok).toBe(false);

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
        await expect(olderImportBackupFile({
            vault: vault(),
            fileContent: versionTwoFile,
            password: BACKUP_PASSWORD,
        })).rejects.toThrow('unsupported payloadVersion 2');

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

        const olderTarget = vault();
        const olderRestored = await olderImportBackupFile({
            vault: olderTarget,
            fileContent: exported.fileContent,
            password: BACKUP_PASSWORD,
        });

        expect(olderRestored.payload.payloadVersion).toBe(1);
        expect(await olderTarget.contacts.list()).toEqual([CONTACT]);
    });
});
