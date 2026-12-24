// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Integration: §19.4 / Cluster H FOLLOWUP 3 add-mode encrypted backup
// restore. Drives the full encode → import (mode='add') round-trip
// against an in-memory vault, asserts the wallet lands as a new
// record alongside an existing wallet without colliding on ids.

import { describe, it, expect, beforeEach, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';

// Every case here pays a real Argon2id derivation at the production floor.
vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });
import {
    exportBackupFile,
    importBackupFile,
} from '../../../packages/core/src/flows/backupFile.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { deriveMasterKey, encrypt, bytesToBase64 } from '../../../packages/core/src/crypto/index.js';
import { DuplicateWalletError } from '../../../packages/core/src/flows/_persistHdWallet.js';

const KDF_PARAMS = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 3,
    memory: 65536,
    parallelism: 1,
};

function memCollection(initial = []) {
    const m = new Map(initial.map((r) => [r.id, JSON.parse(JSON.stringify(r))]));
    return {
        get: async (id) => (m.has(id) ? JSON.parse(JSON.stringify(m.get(id))) : null),
        put: async (rec) => { m.set(rec.id, JSON.parse(JSON.stringify(rec))); },
        list: async () => Array.from(m.values()).map((r) => JSON.parse(JSON.stringify(r))),
        delete: async (id) => { m.delete(id); },
        _map: m,
    };
}

function memSettings(initial = null) {
    let v = initial ? JSON.parse(JSON.stringify(initial)) : null;
    return {
        get: async () => (v ? JSON.parse(JSON.stringify(v)) : null),
        put: async (next) => { v = JSON.parse(JSON.stringify(next)); },
    };
}

function makeVault({ wallets = [], accounts = [], addresses = [], contacts = [], connectedSites = [], signers = [], pendingTxs = [], settings = null } = {}) {
    return {
        wallets: memCollection(wallets),
        accounts: memCollection(accounts),
        addresses: memCollection(addresses),
        contacts: memCollection(contacts),
        connectedSites: memCollection(connectedSites),
        signers: memCollection(signers),
        pendingTxs: memCollection(pendingTxs),
        settings: memSettings(settings),
    };
}

function sampleWallet(id) {
    return {
        id,
        schemaVersion: 1,
        name: `Wallet ${id}`,
        kind: 'mnemonic',
        encryptedSeed: { iv: 'AAAA', tag: 'BBBB', ct: 'CCCC' },
        kdf: KDF_PARAMS,
        importedKeys: [{ addressId: `addr-imp-${id}` }],
    };
}
// Complete records: a restore validates every record before its first write.
function sampleAccount(id, walletId) {
    return {
        id, walletId, schemaVersion: 2, name: `Account ${id}`, index: 0,
        activeAddressByChainId: {}, createdAt: '2026-01-01T00:00:00.000Z',
    };
}
function sampleAddress(id, accountId) {
    return {
        id, schemaVersion: 4, accountId, chain: 'bitcoin', network: 'mainnet', address: `bc1q${id}`,
        source: 'hd', derivationPath: "m/84'/0'/0'/0/0", addressType: 'p2wpkh',
        publicKey: 'ab'.repeat(33), label: '', pinned: false, hidden: false,
        signerId: null, role: 'receive', createdAt: '2026-01-01T00:00:00.000Z',
    };
}

describe('integration/flows/backup-add-mode', () => {
    let sourceVault;
    let exported;
    const password = 'secret-pw';

    beforeEach(async () => {
        sourceVault = makeVault({
            wallets: [sampleWallet('src')],
            accounts: [sampleAccount('acc-src', 'src')],
            addresses: [
                sampleAddress('addr-derived-1', 'acc-src'),
                {
                    ...sampleAddress('addr-imp-src', null),
                    accountId: null,
                    source: 'imported-wif',
                    derivationPath: null,
                },
            ],
        });
        const r = await exportBackupFile({
            vault: sourceVault,
            walletId: 'src',
            password,
            kdfParams: KDF_PARAMS,
        });
        exported = r.fileContent;
    });

    it('add mode lands a fresh wallet alongside an existing wallet without id collisions', async () => {
        // Target vault already has a wallet (different id, no overlap).
        const targetVault = makeVault({
            wallets: [sampleWallet('keep')],
            accounts: [sampleAccount('acc-keep', 'keep')],
            addresses: [sampleAddress('addr-keep', 'acc-keep')],
        });
        const r = await importBackupFile({
            vault: targetVault,
            fileContent: exported,
            password,
            mode: 'add',
        });
        // New wallet id != source 'src' (re-minted on the way in).
        expect(r.walletId).not.toBe('src');
        expect(r.walletId).toMatch(/^[0-9a-f-]{36}$/);
        // Both wallets coexist.
        const wallets = await targetVault.wallets.list();
        expect(wallets.map((w) => w.id).sort()).toEqual([r.walletId, 'keep'].sort());
        // Restored wallet has its own fresh accounts; 'acc-keep' wasn't touched.
        const accounts = await targetVault.accounts.list();
        const restoredAccountIds = accounts
            .filter((a) => a.walletId === r.walletId)
            .map((a) => a.id);
        expect(restoredAccountIds).toHaveLength(1);
        expect(restoredAccountIds[0]).not.toBe('acc-src');
        // Original 'acc-keep' survives intact.
        const keep = accounts.find((a) => a.id === 'acc-keep');
        expect(keep).toBeTruthy();
        expect(keep.walletId).toBe('keep');
    });

    it('add mode refuses the same HD wallet backup twice without changing the vault', async () => {
        const targetVault = makeVault();
        const first = await importBackupFile({
            vault: targetVault, fileContent: exported, password, mode: 'add',
        });
        await expect(importBackupFile({
            vault: targetVault, fileContent: exported, password, mode: 'add',
        })).rejects.toMatchObject({ name: 'DuplicateWalletError' });
        expect(await targetVault.wallets.list()).toHaveLength(1);
        expect(await targetVault.accounts.list()).toHaveLength(1);
        expect(await targetVault.addresses.list()).toHaveLength(2);
        expect((await targetVault.wallets.list())[0].id).toBe(first.walletId);
    });

    it('serializes concurrent add-mode restores of the same HD wallet', async () => {
        const targetVault = makeVault();
        const settled = await Promise.allSettled([1, 2].map(() => importBackupFile({
            vault: targetVault, fileContent: exported, password, mode: 'add',
        })));
        expect(settled.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1);
        const rejected = settled.find((entry) => entry.status === 'rejected');
        expect(rejected?.reason).toBeInstanceOf(DuplicateWalletError);
        expect(await targetVault.wallets.list()).toHaveLength(1);
    });

    it('remaps active-address overrides and drops stale address ids', async () => {
        const account = await sourceVault.accounts.get('acc-src');
        account.activeAddressByChainId = {
            'bitcoin-mainnet': 'addr-derived-1',
            'litecoin-mainnet': 'addr-imp-src',
            'dogecoin-mainnet': 'missing-address',
        };
        await sourceVault.accounts.put(account);
        const next = await exportBackupFile({
            vault: sourceVault, walletId: 'src', password, kdfParams: KDF_PARAMS,
        });
        const targetVault = makeVault();
        const restored = await importBackupFile({
            vault: targetVault, fileContent: next.fileContent, password, mode: 'add',
        });
        const [restoredAccount] = (await targetVault.accounts.list())
            .filter((row) => row.walletId === restored.walletId);
        const restoredAddresses = await targetVault.addresses.list();
        const byAddress = new Map(restoredAddresses.map((row) => [row.address, row.id]));

        expect(restoredAccount.activeAddressByChainId).toEqual({
            'bitcoin-mainnet': byAddress.get('bc1qaddr-derived-1'),
            'litecoin-mainnet': byAddress.get('bc1qaddr-imp-src'),
        });
    });

    it('remaps a key-only wallet override onto the re-minted imported key', async () => {
        const imported = (id) => ({
            ...sampleAddress(id, null), accountId: null, source: 'imported-wif', derivationPath: null,
        });
        // Real seals, so the restore also runs the re-key that rewrites the record.
        const mk = deriveMasterKey('old-device-pw', KDF_PARAMS);
        const seal = async () => bytesToBase64(await encrypt(mk, new TextEncoder().encode('wif')));
        const importedKeys = [
            { addressId: 'key-one', encryptedWif: await seal(), importedAt: '2026-01-01T00:00:00.000Z' },
            { addressId: 'key-two', encryptedWif: await seal(), importedAt: '2026-01-01T00:00:00.000Z' },
        ];
        mk.fill(0);
        const soloVault = makeVault({
            wallets: [{
                ...sampleWallet('solo'),
                format: 'wif-only',
                encryptedSeed: null,
                kdfParams: KDF_PARAMS,
                importedKeys,
                activeAddressByChainId: { 'bitcoin-mainnet': 'key-two', 'litecoin-mainnet': 'gone' },
            }],
            addresses: [imported('key-one'), imported('key-two')],
        });
        const backup = await exportBackupFile({
            vault: soloVault, walletId: 'solo', password, kdfParams: KDF_PARAMS,
        });
        const targetVault = makeVault();
        const restored = await importBackupFile({
            vault: targetVault,
            fileContent: backup.fileContent,
            password,
            walletPassword: 'old-device-pw',
            devicePassword: 'new-device-pw',
            mode: 'add',
        });
        const wallet = await targetVault.wallets.get(restored.walletId);
        const byAddress = new Map((await targetVault.addresses.list()).map((row) => [row.address, row.id]));

        expect(restored.rekeyed).toBe(true);
        expect(byAddress.get('bc1qkey-two')).not.toBe('key-two');
        expect(wallet.activeAddressByChainId).toEqual({ 'bitcoin-mainnet': byAddress.get('bc1qkey-two') });
        expect(wallet.importedKeys[1].addressId).toBe(byAddress.get('bc1qkey-two'));
    });

    it('fresh mode keeps the original wallet id (default behavior unchanged)', async () => {
        const targetVault = makeVault();
        const r = await importBackupFile({
            vault: targetVault, fileContent: exported, password,
        });
        expect(r.walletId).toBe('src');
    });

    // Every case above builds vaults with `settings: null`, which no
    // real wallet ever is: the settings singleton is created at
    // onboarding. With one present, add-mode restore used to fail 100%
    // of the time on the default onConflict='error' - the singleton
    // always "collides" - so "restore alongside your existing wallets"
    // could not be done at all.
    /** Export from a source vault that carries settings, as a real one does. */
    async function exportWithSettings() {
        const v = makeVault({
            wallets: [sampleWallet('src')],
            accounts: [sampleAccount('acc-src', 'src')],
            // The wallet names an imported key, so its address rides along,
            // as it does in a real export.
            addresses: [
                sampleAddress('addr-derived-1', 'acc-src'),
                {
                    ...sampleAddress('addr-imp-src', null),
                    accountId: null,
                    source: 'imported-wif',
                    derivationPath: null,
                },
            ],
            settings: { ...createDefaultSettings(), activeNetwork: 'mainnet' },
        });
        const r = await exportBackupFile({
            vault: v, walletId: 'src', password, kdfParams: KDF_PARAMS,
        });
        return r.fileContent;
    }

    it('add mode restores into a vault that already has settings', async () => {
        const withSettings = await exportWithSettings();
        const targetVault = makeVault({
            wallets: [sampleWallet('keep')],
            settings: { schemaVersion: 1, activeNetwork: 'regtest' },
        });
        const r = await importBackupFile({
            vault: targetVault, fileContent: withSettings, password, mode: 'add',
        });
        expect(r.walletId).not.toBe('src');
        expect(r.skipped.settings).toBe(true);
        expect(r.writes.settings).toBe(false);
        const wallets = await targetVault.wallets.list();
        expect(wallets).toHaveLength(2);
        // The vault keeps the network the user is actually on.
        expect((await targetVault.settings.get()).activeNetwork).toBe('regtest');
    });

    it('add mode keeps the target vault settings even under onConflict=overwrite', async () => {
        // 'overwrite' resolves collisions for the wallet being restored;
        // it must not hand a joining wallet the vault-wide config the
        // user is currently running under.
        const withSettings = await exportWithSettings();
        const targetVault = makeVault({
            settings: { schemaVersion: 1, activeNetwork: 'regtest' },
        });
        await importBackupFile({
            vault: targetVault,
            fileContent: withSettings,
            password,
            mode: 'add',
            onConflict: 'overwrite',
        });
        expect((await targetVault.settings.get()).activeNetwork).toBe('regtest');
    });

    it('fresh mode still reports a settings collision', async () => {
        const withSettings = await exportWithSettings();
        const targetVault = makeVault({
            settings: { schemaVersion: 1, activeNetwork: 'regtest' },
        });
        await expect(importBackupFile({
            vault: targetVault, fileContent: withSettings, password,
        })).rejects.toThrow(/settings/);
    });

    it('rejects an unknown mode value', async () => {
        const targetVault = makeVault();
        await expect(importBackupFile({
            vault: targetVault, fileContent: exported, password, mode: 'whatever',
        })).rejects.toThrow(/mode must be 'fresh' or 'add'/);
    });
});
