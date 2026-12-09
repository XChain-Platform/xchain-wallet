// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';
import { encryptWalletSeed } from '../../../packages/core/src/crypto/index.js';
import { exportBackupFile, importBackupFile } from '../../../packages/core/src/flows/backupFile.js';
import { buildLabelSyncPayload } from '../../../packages/core/src/flows/labelSync.js';
import { listContacts, saveContact, saveContacts } from '../../../packages/core/src/flows/contacts.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { contactsToCommands } from '../../../packages/core/src/shared/commandPalette/commandRegistry.js';
import {
    planContactImport,
    recordsForImport,
} from '../../../packages/core/src/shared/utils/contactImportPlan.js';
import { logConsole } from '../../../packages/core/src/shared/utils/logConsole.js';
import { contactsToVcard } from '../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';
import { contactsFromVcard } from '../../../packages/core/src/shared/utils/vcard/contactsVcard.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const MASTER_KEY = new Uint8Array(32).fill(29);
const RESTORE_KEY = new Uint8Array(32).fill(47);
const AT = '2026-12-01T12:00:00.000Z';
const WALLET_PASSWORD = 'source-wallet-password';
const DEVICE_PASSWORD = 'restored-device-password';
const KDF_PARAMS = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 2,
    memory: 8192,
    parallelism: 1,
};
const WALLET = {
    schemaVersion: 4,
    id: 'privacy-proof-wallet',
    name: 'Privacy proof wallet',
    createdAt: AT,
    origin: 'created',
    format: 'bip39',
    passphraseEnabled: false,
    encryptionAlgorithm: 'aes-256-gcm',
    encryptedSeed: 'c2VhbGVkLXNlZWQ=',
    encryptedPassphrase: null,
    kdfParams: KDF_PARAMS,
    importedKeys: [],
    multisigs: [],
    walletMode: 'full',
};

class RecordingMemoryBackend extends InMemoryBackend {
    savedBytes = [];

    async save(blob, options) {
        this.savedBytes.push(new Uint8Array(blob));
        return super.save(blob, options);
    }
}

function markedProfile() {
    const profile = {
        phones: [
            { label: 'mobile', value: '+1 555 0137 4401' },
            { label: 'work', value: '+44 20 7946 0842' },
        ],
        emails: [
            { label: 'home', value: 'plainsight-one@example.com' },
            { label: 'other', value: 'plainsight-two@example.org' },
        ],
        postalAddresses: [
            {
                label: 'shipping',
                recipient: 'RecipientQuartz71',
                street: 'StreetTopaz82',
                extended: 'ExtendedJasper93',
                locality: 'LocalityOnyx14',
                region: 'RegionGarnet25',
                postalCode: 'PostalOpal36',
                country: 'CountryBeryl47',
            },
            {
                label: 'billing',
                recipient: 'RecipientAgate58',
                street: 'StreetZircon69',
                extended: 'ExtendedAmber70',
                locality: 'LocalityCoral81',
                region: 'RegionPearl92',
                postalCode: 'PostalIvory03',
                country: 'CountryCobalt15',
            },
        ],
        website: 'https://plainsight-profile.example.net/',
        birthday: '1985-04-12',
    };
    const markers = [
        ...profile.phones.flatMap(({ label, value }) => [label, value]),
        ...profile.emails.flatMap(({ label, value }) => [label, value]),
        ...profile.postalAddresses.flatMap((address) => Object.values(address)),
        profile.website,
        profile.birthday,
    ];
    return { profile, markers };
}

function storageProbe() {
    const values = new Map();
    const writes = [];
    return {
        storage: {
            get length() { return values.size; },
            key(index) { return [...values.keys()][index] ?? null; },
            getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
            setItem(key, value) {
                const entry = [String(key), String(value)];
                values.set(...entry);
                writes.push(entry);
            },
            removeItem(key) { values.delete(String(key)); },
            clear() { values.clear(); },
        },
        snapshot: () => ({ current: [...values], writes }),
    };
}

function storeText(value) {
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value));
    try {
        return JSON.stringify(value, (_key, item) => (
            typeof item === 'function' ? '[function]' : item
        ));
    } catch {
        return String(value);
    }
}

function findMarkerStores(stores, markers) {
    return Object.entries(stores)
        .filter(([, value]) => markers.some((marker) => storeText(value).includes(marker)))
        .map(([name]) => name)
        .sort();
}

function assertNoMarkerStores(stores, markers) {
    const found = findMarkerStores(stores, markers);
    if (found.length > 0) throw new Error(`plaintext marker found in ${found.join(', ')}`);
}

function assertTrue(condition, message) {
    if (!condition) throw new Error(message);
}

function assertProfileEqual(actual, expected, stage) {
    const keys = ['phones', 'emails', 'postalAddresses', 'website', 'birthday'];
    const equal = keys.every((key) => JSON.stringify(actual?.[key]) === JSON.stringify(expected[key]));
    assertTrue(equal, `profile did not round trip through ${stage}`);
}

function consoleCalls(spies) {
    return Object.fromEntries(Object.entries(spies).map(([method, spy]) => [method, spy.mock.calls]));
}

async function backendText(backend) {
    const bytes = await backend.load();
    return [...backend.savedBytes, bytes]
        .filter(Boolean)
        .map((value) => new TextDecoder().decode(value))
        .join('\n');
}

describe('contact profile plaintext proof', () => {
    let local;
    let session;
    let consoleSpies;
    let mirroredLogs;

    beforeEach(() => {
        local = storageProbe();
        session = storageProbe();
        mirroredLogs = [];
        vi.stubGlobal('localStorage', local.storage);
        vi.stubGlobal('sessionStorage', session.storage);
        logConsole.detachMirror();
        logConsole.detach();
        logConsole.clear();
        const consoleMethods = Object.getOwnPropertyNames(console)
            .filter((method) => method !== 'Console'
                && !method.startsWith('_')
                && typeof console[method] === 'function');
        consoleSpies = Object.fromEntries(consoleMethods
            .map((method) => [method, vi.spyOn(console, method).mockImplementation(() => {})]));
        logConsole.attach();
        logConsole.attachMirror({
            debounceMs: 0,
            sourceAllow: () => true,
            save: async (entries) => { mirroredLogs.push(structuredClone(entries)); },
        });
    });

    afterEach(() => {
        logConsole.detachMirror();
        logConsole.detach();
        logConsole.clear();
        Object.values(consoleSpies).forEach((spy) => spy.mockRestore());
        vi.unstubAllGlobals();
    });

    it('keeps every full-profile marker out of every reachable plaintext store', async () => {
        const { profile, markers } = markedProfile();
        assertTrue(new Set(markers).size === markers.length, 'profile markers must be unique');
        assertTrue(markers.every((marker) => marker.length >= 4), 'profile markers must be at least four characters');

        const sourceBackend = new RecordingMemoryBackend();
        let sourceVault = new Vault({ backend: sourceBackend, masterKey: MASTER_KEY });
        await sourceVault.open();
        const sealed = await encryptWalletSeed({
            password: WALLET_PASSWORD,
            seed: new Uint8Array([91, 82, 73, 64, 55, 46, 37, 28]),
            kdfParams: KDF_PARAMS,
        });
        await sourceVault.wallets.put({ ...WALLET, encryptedSeed: sealed.encryptedSeed });
        const saved = await saveContact({
            vault: sourceVault,
            input: {
                name: 'Plain Contact',
                notes: 'Base details intentionally sync',
                entries: [{
                    chain: 'bitcoin',
                    address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
                    label: 'Primary',
                }],
                ...profile,
            },
        });
        assertProfileEqual(saved, profile, 'save');

        const listed = await listContacts({ vault: sourceVault });
        assertTrue(listed.length === 1, 'saved contact was not listed');
        const edited = await saveContact({
            vault: sourceVault,
            record: { ...listed[0], name: 'Plain Contact Edited' },
        });
        assertProfileEqual(edited, profile, 'edit');

        await sourceVault.close();
        sourceVault = new Vault({ backend: sourceBackend, masterKey: MASTER_KEY });
        await sourceVault.open();
        const reopened = await listContacts({ vault: sourceVault });
        assertTrue(reopened.length === 1, 'contact was not available after reopen');
        assertProfileEqual(reopened[0], profile, 'vault reopen');

        const seed = new Uint8Array([11, 22, 33, 44, 55, 66, 77, 88]);
        const labelSync = await buildLabelSyncPayload({
            vault: sourceVault,
            walletId: WALLET.id,
            seed,
        });
        seed.fill(0);

        const backup = await exportBackupFile({
            vault: sourceVault,
            walletId: WALLET.id,
            password: 'backup-password',
            kdfParams: KDF_PARAMS,
        });

        const restoreBackend = new RecordingMemoryBackend();
        const restoreVault = new Vault({ backend: restoreBackend, masterKey: RESTORE_KEY });
        await restoreVault.open();
        const restoredBackup = await importBackupFile({
            vault: restoreVault,
            fileContent: backup.fileContent,
            password: 'backup-password',
            walletPassword: WALLET_PASSWORD,
            devicePassword: DEVICE_PASSWORD,
        });
        const restored = restoredBackup.payload.contacts;
        assertTrue(
            restoredBackup.writes.contacts === 1 && restored.length === 1,
            'backup did not restore the contact',
        );
        assertProfileEqual(restored[0], profile, 'encrypted backup');

        const vcard = contactsToVcard(restored);
        const parsed = contactsFromVcard(vcard);
        assertTrue(parsed.refused.length === 0 && parsed.candidates.length === 1, 'vCard did not parse');
        assertProfileEqual(parsed.candidates[0], profile, 'vCard serialization and parsing');
        const plan = planContactImport([], parsed.candidates);
        assertTrue(plan.length === 1, 'vCard did not produce an import plan');
        assertProfileEqual(plan[0].candidate, profile, 'vCard import planning');
        plan[0].include = true;
        const prepared = recordsForImport(plan, {
            now: AT,
            makeId: () => 'unused-import-id',
        });
        assertTrue(prepared.records.length === 1, 'vCard import did not prepare a record');
        assertProfileEqual(prepared.records[0], profile, 'vCard import preparation');
        const forced = await saveContacts({
            vault: sourceVault,
            ...prepared,
            expectedUpdatedAt: ['2000-01-01T00:00:00.000Z'],
        });
        assertTrue(
            forced.saved.length === 0 && forced.failures.length === 1,
            'vCard import failure was not isolated',
        );

        const commands = contactsToCommands(restored, { navigate() {} });
        assertTrue(commands.length === 1, 'contact command was not built');
        await sourceVault.close();
        await restoreVault.close();
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));

        assertNoMarkerStores({
            'source backend stored bytes': await backendText(sourceBackend),
            'restore backend stored bytes': await backendText(restoreBackend),
            localStorage: local.snapshot(),
            sessionStorage: session.snapshot(),
            'log console': { entries: logConsole.entries(), mirroredLogs },
            'console calls': consoleCalls(consoleSpies),
            'backup file text': backup.fileContent,
            'label sync body': labelSync.body,
            'contact commands': commands,
        }, markers);
    });

    it('keeps Android policy text consistent with encrypted contacts', () => {
        const androidMain = resolve(process.cwd(), 'packages/mobile/android/app/src/main');
        const xmlDirectory = resolve(androidMain, 'res/xml');
        const files = [
            resolve(androidMain, 'AndroidManifest.xml'),
            ...readdirSync(xmlDirectory)
                .filter((name) => name.endsWith('.xml'))
                .map((name) => resolve(xmlDirectory, name)),
        ];
        const forbidden = [
            /contacts?\s+(?:are|is)\s+(?:not\s+encrypted|unencrypted|plaintext)/i,
            /(?:not\s+encrypted|unencrypted|plaintext)\s+contacts?/i,
        ];
        for (const file of files) {
            const text = readFileSync(file, 'utf8');
            assertTrue(!forbidden.some((pattern) => pattern.test(text)), `unencrypted contacts claim found in ${file}`);
        }
    });
});
