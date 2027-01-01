// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// A wallet made from a FreeWallet or Dogewallet BIP39 phrase, through every
// flow that turns the stored phrase back into keys.

import { beforeEach, describe, expect, it } from 'vitest';
import { wifImportPreview } from '../../../../packages/core/src/shared/utils/wifImportPreview.js';
import { exportBackupFile, importBackupFile } from '../../../../packages/core/src/flows/backupFile.js';
import { _resetBatchSupportMemo } from '../../../../packages/core/src/flows/balances.js';
import { createAccount } from '../../../../packages/core/src/flows/createAccount.js';
import { discoverUsedAddresses } from '../../../../packages/core/src/flows/discoverUsedAddresses.js';
import { discoverWalletAddresses } from '../../../../packages/core/src/flows/walletAddressDiscovery.js';
import { dryRunRestore } from '../../../../packages/core/src/flows/dryRunRestore.js';
import { exportPrivateKey } from '../../../../packages/core/src/flows/exportPrivateKey.js';
import { detectMnemonicFormat, importMnemonic } from '../../../../packages/core/src/flows/importMnemonic.js';
import { collectPairingKeys } from '../../../../packages/core/src/flows/pairPartner.js';
import { receiveAddress } from '../../../../packages/core/src/flows/receiveAddress.js';
import { revealMnemonic } from '../../../../packages/core/src/flows/revealMnemonic.js';
import { unlockWallet } from '../../../../packages/core/src/flows/unlockWallet.js';
import { deriveChangeAddress } from '../../../../packages/core/src/flows/changeAddress.js';
import {
    BACKUP_PASSWORD, KDF, PASSWORD, chainRegistry, emptyVault, proveCanSign, standInSdks, vectorsOfKind,
} from '../../../helpers/freewalletWallet.js';

const FORMAT = 'freewallet-bip39';
const CHAINS = ['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'];
const PHRASES = vectorsOfKind('BIP39');
const sdkRegistry = standInSdks();

async function openWallet(vector, { format = FORMAT, ...extra } = {}) {
    const vault = await emptyVault();
    const imported = await importMnemonic({
        vault, chainRegistry, sdkRegistry, password: PASSWORD, kdfParams: KDF,
        mnemonic: vector.phrase, format, activeChainIds: CHAINS, ...extra,
    });
    const walletId = imported.wallet.id;
    const signer = await unlockWallet({ vault, walletId, password: PASSWORD, chainRegistry, sdkRegistry });
    return { vault, walletId, signer, imported, base: { vault, walletId, signer, chainRegistry, sdkRegistry } };
}

beforeEach(() => _resetBatchSupportMemo());

describe.each(PHRASES)('a FreeWallet BIP39 wallet from the $name phrase', (vector) => {
    it('starts on the first normal address FreeWallet shows, and shows the typed words', async () => {
        const { vault, walletId, imported } = await openWallet(vector);

        expect(imported.wallet).toMatchObject({ format: FORMAT, origin: 'imported-freewallet', passphraseEnabled: false });
        const first = Object.fromEntries(imported.addresses.map(({ chainId, address }) => [chainId, address.address]));
        expect(first['bitcoin-mainnet']).toBe(vector.bitcoin.p2pkh[0]);
        expect(first['dogecoin-mainnet']).toBe(vector.dogecoin.p2pkh[0]);
        const shown = await revealMnemonic({ vault, walletId, password: PASSWORD });
        expect(shown).toMatchObject({ mnemonic: vector.phrase, format: FORMAT });
    });

    it('restores a new backup file to the same words, addresses and signing keys', async () => {
        const { vault, walletId, base } = await openWallet(vector);
        for (const addressType of ['p2wpkh', 'p2wpkh', 'p2pkh']) {
            await receiveAddress({ ...base, chainId: 'bitcoin-mainnet', addressType });
        }
        const { fileContent } = await exportBackupFile({
            vault, walletId, password: BACKUP_PASSWORD, walletPassword: PASSWORD, kdfParams: KDF,
        });

        const restored = await emptyVault();
        const { walletId: restoredId } = await importBackupFile({
            vault: restored, fileContent, password: BACKUP_PASSWORD, walletPassword: PASSWORD,
            devicePassword: PASSWORD, mode: 'fresh',
        });

        const seen = ({ chain, addressType, derivationPath, address, label }) => (
            [chain, addressType, derivationPath, address, label].join(' '));
        const before = (await vault.addresses.list()).map(seen).sort();
        const records = await restored.addresses.list();
        expect(records.map(seen).sort()).toEqual(before);
        expect((await restored.wallets.get(restoredId)).format).toBe(FORMAT);
        const shown = await revealMnemonic({ vault: restored, walletId: restoredId, password: PASSWORD });
        expect(shown.mnemonic).toBe(vector.phrase);
        const signer = await unlockWallet({
            vault: restored, walletId: restoredId, password: PASSWORD, chainRegistry, sdkRegistry,
        });
        for (const record of records) {
            expect(await proveCanSign({ signer, record, chainId: `${record.chain}-mainnet` })).toEqual({
                address: record.address, spends: true, message: true,
            });
        }
    });

    it('passes the backup test with its own phrase and refuses another one', async () => {
        const { vault, walletId } = await openWallet(vector);
        const check = (mnemonic) => dryRunRestore({
            vault, walletId, mnemonic, chainRegistry, sdkRegistry, activeChainIds: CHAINS, gapLimit: 3,
        });

        expect((await check(vector.phrase)).overallMatch).toBe(true);
        const other = PHRASES.find(({ name }) => name !== vector.name);
        expect((await check(other.phrase)).overallMatch).toBe(false);
        await expect(check('abandon abandon abandon')).rejects.toMatchObject({ format: FORMAT });
    });

    it('shows one private key for both addresses of a number, and that key gives both back', async () => {
        const { vault, walletId, base } = await openWallet(vector);
        const segwit = await receiveAddress({ ...base, chainId: 'bitcoin-mainnet', addressType: 'p2wpkh' });
        const normal = (await vault.addresses.list()).find(({ address }) => address === vector.bitcoin.p2pkh[0]);
        const keys = [];
        for (const record of [normal, segwit]) {
            const { wif } = await exportPrivateKey({
                vault, walletId, password: PASSWORD, chainRegistry, sdkRegistry, addressId: record.id,
            });
            keys.push(wif);
            expect(wifImportPreview({
                wif, descriptor: chainRegistry.get('bitcoin-mainnet'), addressType: record.addressType,
            })).toBe(record.address);
        }
        expect(keys[0]).toBe(keys[1]);
    });

    it.each([
        ['bitcoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['litecoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['dogecoin-mainnet', ['p2pkh']],
    ])('finds used %s addresses of every type with one gap of 20 for all types', async (chainId, types) => {
        const { vault, walletId, signer, base } = await openWallet(vector);
        const at = async (addressType, startIndex) => (await signer.getAddresses({
            chainId, accountIndex: 0, change: 0, startIndex, count: 1, addressType,
        }))[0].address;
        const reachable = [];
        for (const [step, addressType] of [...types, ...types].entries()) {
            reachable.push(await at(addressType, 20 * (step + 1)));
        }
        const beyond = await at(types[0], 20 * (reachable.length + 1) + 1);
        const used = new Set([...reachable, beyond]);

        await discoverWalletAddresses({ ...base, walletId, sdkRegistry: standInSdks({ used: (address) => used.has(address) }) });

        const stored = (await vault.addresses.list()).map(({ address }) => address);
        expect(stored).toEqual(expect.arrayContaining(reachable));
        expect(stored).not.toContain(beyond);
    });

    it('searches from the phrase alone on the same addresses', async () => {
        const result = await discoverUsedAddresses({
            mnemonic: vector.phrase, format: FORMAT, chainRegistry, sdkRegistry,
            chainIds: ['bitcoin-mainnet'], addressTypes: 'all', gapLimit: 10, isUsedProbe: async () => ({ used: false }),
        });
        const listed = (type) => result.perChain.find(({ addressType }) => addressType === type)
            .addresses.map(({ address }) => address);

        expect(listed('p2pkh')).toEqual(vector.bitcoin.p2pkh);
        expect(listed('p2wpkh')).toEqual(vector.bitcoin.p2wpkh);
    });

    it('pairs two devices that hold the phrase, and never with the standard wallet of the same words', async () => {
        const one = await openWallet(vector);
        const two = await openWallet(vector);
        const standard = await openWallet(vector, { format: 'bip39' });
        const keysOf = async ({ signer }, format) => (await collectPairingKeys({
            signer, chainRegistry, chainIds: CHAINS, format,
        })).map(({ keyId }) => keyId);

        const keys = await keysOf(one, FORMAT);
        expect(await keysOf(two, FORMAT)).toEqual(keys);
        const other = await keysOf(standard, 'bip39');
        expect(other.filter((keyId) => keys.includes(keyId))).toEqual([]);
    });

    it('returns change to an address it can spend from', async () => {
        const { vault, base, signer } = await openWallet(vector);
        const source = (await vault.addresses.list()).find(({ chain }) => chain === 'bitcoin');
        const change = await deriveChangeAddress({
            ...base, sourceAddress: source.address, chainId: 'bitcoin-mainnet',
        });

        expect(change.derivationPath).toBe("m/0'/1/0");
        expect(await proveCanSign({ signer, record: change, chainId: 'bitcoin-mainnet' })).toEqual({
            address: change.address, spends: true, message: true,
        });
    });
});

describe('FreeWallet BIP39 limits', () => {
    const [vector] = PHRASES;

    it('is never chosen by reading the words alone', () => {
        expect(detectMnemonicFormat(vector.phrase)).toBe('bip39');
    });

    it('refuses an extra passphrase and a phrase with a typo', async () => {
        await expect(openWallet(vector, { bip39Passphrase: 'extra' })).rejects.toThrow('do not support a BIP39 passphrase');
        await expect(openWallet({ phrase: vector.phrase.replace('yellow', 'legal') }))
            .rejects.toMatchObject({ name: 'InvalidMnemonicError', format: FORMAT });
    });

    it('holds one software account, as FreeWallet does', async () => {
        const { vault, walletId, signer } = await openWallet(vector);
        await expect(createAccount({
            vault, walletId, signer, chainRegistry, sdkRegistry, activeChainIds: ['bitcoin-mainnet'], name: 'Second',
        })).rejects.toMatchObject({ name: 'LegacySingleAccountError' });
    });

    it('opens beside the standard wallet of the same words, with other addresses', async () => {
        const { vault, imported } = await openWallet(vector, { format: 'bip39' });
        const second = await importMnemonic({
            vault, chainRegistry, sdkRegistry, password: PASSWORD, kdfParams: KDF,
            mnemonic: vector.phrase, format: FORMAT, activeChainIds: CHAINS, name: 'FreeWallet',
        });

        expect(imported.wallet.format).toBe('bip39');
        expect(second.addresses[0].address.address).toBe(vector.bitcoin.p2pkh[0]);
        expect(await vault.wallets.list()).toHaveLength(2);
    });
});
