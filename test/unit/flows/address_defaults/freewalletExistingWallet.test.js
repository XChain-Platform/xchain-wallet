// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// A FreeWallet wallet and a backup file written by a release whose address
// numbers were shared by all types open here with nothing changed.

import { beforeEach, describe, expect, it } from 'vitest';
import { importBackupFile } from '../../../../packages/core/src/flows/backupFile.js';
import { _resetBatchSupportMemo } from '../../../../packages/core/src/flows/balances.js';
import { discoverWalletAddresses } from '../../../../packages/core/src/flows/walletAddressDiscovery.js';
import { receiveAddress } from '../../../../packages/core/src/flows/receiveAddress.js';
import { revealMnemonic } from '../../../../packages/core/src/flows/revealMnemonic.js';
import { unlockWallet } from '../../../../packages/core/src/flows/unlockWallet.js';
import {
    BACKUP_PASSWORD, PASSWORD, chainRegistry, emptyVault, proveCanSign, standInSdks, vaultFrom103,
    vectorsOfKind, wallet103,
} from '../../../helpers/freewalletWallet.js';

const [OLD_PHRASE] = vectorsOfKind('old word list');
const [OLD_WALLET] = wallet103.records.wallets;
const OLD_ADDRESSES = wallet103.records.addresses;
const inOrder = (records) => [...records].sort((a, b) => a.id.localeCompare(b.id));

function openSigner(vault, sdkRegistry) {
    return unlockWallet({ vault, walletId: OLD_WALLET.id, password: PASSWORD, chainRegistry, sdkRegistry });
}

beforeEach(() => _resetBatchSupportMemo());

describe('a FreeWallet wallet from a release that shared the numbers', () => {
    it('keeps every address, label and path, and still signs with each one', async () => {
        const vault = await vaultFrom103();
        const signer = await openSigner(vault, standInSdks());

        expect(inOrder(await vault.addresses.list())).toEqual(inOrder(OLD_ADDRESSES));
        for (const record of OLD_ADDRESSES) {
            const chainId = `${record.chain}-mainnet`;
            expect(await proveCanSign({ signer, record, chainId }), record.label).toEqual({
                address: record.address, spends: true, message: true,
            });
        }
    });

    it('fills the FreeWallet addresses it skipped, and leaves the held ones alone', async () => {
        const vault = await vaultFrom103();
        const sdkRegistry = standInSdks();
        const signer = await openSigner(vault, sdkRegistry);
        const next = (addressType) => receiveAddress({
            vault, walletId: OLD_WALLET.id, signer, chainRegistry, sdkRegistry, chainId: 'bitcoin-mainnet', addressType,
        });

        const segwit = [(await next('p2wpkh')).address, (await next('p2wpkh')).address];
        const normal = [(await next('p2pkh')).address, (await next('p2pkh')).address];

        expect(segwit).toEqual([OLD_PHRASE.bitcoin.p2wpkh[0], OLD_PHRASE.bitcoin.p2wpkh[2]]);
        expect(normal).toEqual([OLD_PHRASE.bitcoin.p2pkh[1], OLD_PHRASE.bitcoin.p2pkh[3]]);
        const kept = (await vault.addresses.list()).filter(({ id }) => OLD_ADDRESSES.some((old) => old.id === id));
        expect(inOrder(kept)).toEqual(inOrder(OLD_ADDRESSES));
        const labels = (await vault.addresses.list()).filter(({ chain }) => chain === 'bitcoin').map(({ label }) => label);
        expect(new Set(labels).size).toBe(labels.length);
    });

    it('restores its older backup file with the same phrase and addresses', async () => {
        const vault = await emptyVault();
        await importBackupFile({
            vault, fileContent: JSON.stringify(wallet103.backup), password: BACKUP_PASSWORD, walletPassword: PASSWORD,
            devicePassword: PASSWORD, mode: 'fresh',
        });

        const [wallet] = await vault.wallets.list();
        expect(wallet).toMatchObject({ name: 'Old FreeWallet', format: 'counterwallet-legacy' });
        const seen = ({ chain, addressType, derivationPath, address, label }) => (
            [chain, addressType, derivationPath, address, label].join(' '));
        expect((await vault.addresses.list()).map(seen).sort()).toEqual(OLD_ADDRESSES.map(seen).sort());
        const { mnemonic } = await revealMnemonic({ vault, walletId: wallet.id, password: PASSWORD });
        expect(mnemonic).toBe(OLD_PHRASE.phrase);
    });

    it.each([
        ['bitcoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['litecoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['dogecoin-mainnet', ['p2pkh']],
    ])('finds used %s addresses of every type with one gap of 20 for all types', async (chainId, types) => {
        const vault = await vaultFrom103();
        const signer = await openSigner(vault, standInSdks());
        const at = async (addressType, startIndex) => (await signer.getAddresses({
            chainId, accountIndex: 0, change: 0, startIndex, count: 1, addressType,
        }))[0].address;
        // Each used address sits 20 numbers after the one before, on another type.
        const reachable = [];
        for (const [step, addressType] of [...types, ...types].entries()) {
            reachable.push(await at(addressType, 20 * (step + 1)));
        }
        const beyond = await at(types[0], 20 * (reachable.length + 1) + 1);
        const used = new Set([...reachable, beyond]);
        const sdkRegistry = standInSdks({ used: (address) => used.has(address) });

        const result = await discoverWalletAddresses({ vault, walletId: OLD_WALLET.id, signer, chainRegistry, sdkRegistry });

        expect(result.chains.every(({ status }) => status === 'complete')).toBe(true);
        const stored = (await vault.addresses.list()).map(({ address }) => address);
        expect(stored).toEqual(expect.arrayContaining(reachable));
        expect(stored).not.toContain(beyond);
    });
});
