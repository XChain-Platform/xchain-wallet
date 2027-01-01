// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// A FreeWallet wallet counts each address type on its own from 0. The expected
// addresses come from FreeWallet's and Dogewallet's own code, never from ours.

import { describe, expect, it } from 'vitest';
import { importMnemonic } from '../../../../packages/core/src/flows/importMnemonic.js';
import { receiveAddress } from '../../../../packages/core/src/flows/receiveAddress.js';
import { dispenserAddress } from '../../../../packages/core/src/flows/dispenserAddress.js';
import { unlockWallet } from '../../../../packages/core/src/flows/unlockWallet.js';
import {
    KDF, PASSWORD, chainRegistry, emptyVault, proveCanSign, standInSdks, vectorsOfKind,
} from '../../../helpers/freewalletWallet.js';

const PHRASES = [
    ...vectorsOfKind('old word list').map((vector) => ({ ...vector, format: 'counterwallet-legacy' })),
    ...vectorsOfKind('BIP39').map((vector) => ({ ...vector, format: 'freewallet-bip39' })),
];
const TEN = Array.from({ length: 10 }, (_, index) => index);

async function freewalletWallet({ phrase, format }, chainIds, sdkRegistry = standInSdks()) {
    const vault = await emptyVault();
    const { wallet } = await importMnemonic({
        vault, chainRegistry, sdkRegistry, password: PASSWORD, kdfParams: KDF,
        mnemonic: phrase, format, activeChainIds: chainIds,
    });
    const signer = await unlockWallet({ vault, walletId: wallet.id, password: PASSWORD, chainRegistry, sdkRegistry });
    const base = { vault, walletId: wallet.id, signer, chainRegistry, sdkRegistry };
    return {
        vault,
        signer,
        first: (await vault.addresses.list())[0],
        next: (chainId, addressType, extra) => receiveAddress({ ...base, chainId, addressType, ...extra }),
        dispenser: (chainId, addressType) => dispenserAddress({ ...base, chainId, addressType }),
    };
}

describe.each(PHRASES)('FreeWallet addresses for the $name phrase', (vector) => {
    it('shows the same ten normal and ten SegWit Bitcoin addresses, in the same order', async () => {
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet']);
        const normal = [wallet.first.address];
        const segwit = [];
        for (const index of TEN) {
            segwit.push((await wallet.next('bitcoin-mainnet', 'p2wpkh')).address);
            if (index > 0) normal.push((await wallet.next('bitcoin-mainnet', 'p2pkh')).address);
        }

        expect(normal).toEqual(vector.bitcoin.p2pkh);
        expect(segwit).toEqual(vector.bitcoin.p2wpkh);
    });

    it('keeps that order when all normal addresses are made first', async () => {
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet']);
        for (const _ of TEN.slice(1)) await wallet.next('bitcoin-mainnet', 'p2pkh');
        const segwit = [];
        for (const _ of TEN) segwit.push((await wallet.next('bitcoin-mainnet', 'p2wpkh')).address);

        expect(segwit).toEqual(vector.bitcoin.p2wpkh);
    });

    it('shows the same ten Dogecoin addresses, in the same order', async () => {
        const wallet = await freewalletWallet(vector, ['dogecoin-mainnet']);
        const normal = [wallet.first.address];
        for (const _ of TEN.slice(1)) normal.push((await wallet.next('dogecoin-mainnet', 'p2pkh')).address);

        expect(normal).toEqual(vector.dogecoin.p2pkh);
    });

    it('gives the first SegWit address when the used-address check cannot be read', async () => {
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet'], standInSdks({
            history: async () => { throw new Error('offline'); },
        }));

        expect((await wallet.next('bitcoin-mainnet', 'p2wpkh')).address).toBe(vector.bitcoin.p2wpkh[0]);
        expect((await wallet.next('bitcoin-mainnet', 'p2pkh')).address).toBe(vector.bitcoin.p2pkh[1]);
    });

    it('makes the SegWit address of a number the normal type already holds', async () => {
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet']);
        const record = await wallet.next('bitcoin-mainnet', 'p2wpkh', { derivationIndex: 0 });

        expect(record.address).toBe(vector.bitcoin.p2wpkh[0]);
    });

    it('counts dispenser addresses with the receive addresses of their own type', async () => {
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet']);

        expect((await wallet.dispenser('bitcoin-mainnet', 'p2wpkh')).address).toBe(vector.bitcoin.p2wpkh[0]);
        expect((await wallet.dispenser('bitcoin-mainnet', 'p2pkh')).address).toBe(vector.bitcoin.p2pkh[1]);
        expect((await wallet.next('bitcoin-mainnet', 'p2wpkh')).address).toBe(vector.bitcoin.p2wpkh[1]);
    });

    it('never gives a used address again as a new one', async () => {
        const usedAddresses = new Set([vector.bitcoin.p2wpkh[0], vector.bitcoin.p2pkh[1]]);
        const wallet = await freewalletWallet(vector, ['bitcoin-mainnet'], standInSdks({
            history: async (address) => (usedAddresses.has(address) ? [{ tx_hash: 'used' }] : []),
        }));

        expect((await wallet.next('bitcoin-mainnet', 'p2wpkh')).address).toBe(vector.bitcoin.p2wpkh[1]);
        expect((await wallet.dispenser('bitcoin-mainnet', 'p2pkh')).address).toBe(vector.bitcoin.p2pkh[2]);
    });
});

describe.each(PHRASES)('FreeWallet keys for the $name phrase', (vector) => {
    it.each([
        ['bitcoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['litecoin-mainnet', ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']],
        ['dogecoin-mainnet', ['p2pkh']],
    ])('spends from and signs with every %s address type at several numbers', async (chainId, types) => {
        const wallet = await freewalletWallet(vector, [chainId]);
        for (const addressType of types) {
            for (const derivationIndex of [0, 1, 9]) {
                const record = addressType === wallet.first.addressType && derivationIndex === 0
                    ? wallet.first
                    : await wallet.next(chainId, addressType, { derivationIndex });
                const proof = await proveCanSign({ signer: wallet.signer, record, chainId });
                expect(proof, `${addressType} ${derivationIndex}`).toEqual({
                    address: record.address, spends: true, message: true,
                });
            }
        }
    });
});
