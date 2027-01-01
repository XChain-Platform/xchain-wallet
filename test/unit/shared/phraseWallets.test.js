// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The addresses an import checks must be the ones the imported wallet then
// holds, or the check would read a wallet nobody has.

import { describe, expect, it } from 'vitest';
import { importMnemonic } from '../../../packages/core/src/flows/importMnemonic.js';
import { unlockWallet } from '../../../packages/core/src/flows/unlockWallet.js';
import { findPhraseWallet, phraseAddresses } from '../../../packages/core/src/shared/utils/phraseWallets.js';
import { importPhraseFormats, importPhraseRefusal } from '../../../packages/core/src/shared/utils/importPhraseCheck.js';
import { handleAddressUsage } from '../../../packages/extension/src/background/addressUsage.js';
import { KDF, PASSWORD, chainRegistry, emptyVault, freewallet, standInSdks } from '../../helpers/freewalletWallet.js';

const CHAINS = ['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'];
const OLD = freewallet.vectors.find(({ name }) => name === 'oldWordList');
const NEW = freewallet.vectors.find(({ name }) => name === 'bip39');
const LONG = freewallet.vectors.find(({ name }) => name === 'bip39Words24');
// A made-up test phrase: words of both lists that pass both checksums, so it opens all three wallets.
const THREE_WAY = 'bomb real recall talent void use glide wet rebel morning trade shoulder';

describe('phraseAddresses', () => {
    it.each(freewallet.vectors)('gives the first ten addresses FreeWallet shows for $name', async (vector) => {
        const format = vector.phraseKind === 'BIP39' ? 'freewallet-bip39' : 'counterwallet-legacy';
        const listed = await phraseAddresses({ phrase: vector.phrase, format });
        const on = (chainId) => listed.filter((entry) => entry.chainId === chainId).map(({ address }) => address);

        expect(on('bitcoin-mainnet')).toEqual([...vector.bitcoin.p2pkh, ...vector.bitcoin.p2wpkh]);
        expect(on('dogecoin-mainnet')).toEqual(vector.dogecoin.p2pkh);
    });

    it.each([['bip39', NEW], ['freewallet-bip39', NEW], ['counterwallet-legacy', OLD]])(
        'gives addresses an imported %s wallet derives itself',
        async (format, { phrase }) => {
            const vault = await emptyVault();
            const sdkRegistry = standInSdks();
            const { wallet, addresses } = await importMnemonic({
                vault, chainRegistry, sdkRegistry, password: PASSWORD, kdfParams: KDF,
                mnemonic: phrase, format, activeChainIds: CHAINS,
            });
            const signer = await unlockWallet({ vault, walletId: wallet.id, password: PASSWORD, chainRegistry, sdkRegistry });
            const own = [];
            for (const chainId of CHAINS) {
                for (const addressType of chainRegistry.get(chainId).addressTypes.filter((type) => type !== 'p2tr')) {
                    const derived = await signer.getAddresses({
                        chainId, accountIndex: 0, change: 0, startIndex: 0, count: 10, addressType,
                    });
                    own.push(...derived.map(({ address }) => `${chainId} ${address}`));
                }
            }
            const checked = (await phraseAddresses({ phrase, format })).map(({ chainId, address }) => `${chainId} ${address}`);

            expect(own).toEqual(expect.arrayContaining(checked));
            expect(checked[0]).toBe(`bitcoin-mainnet ${addresses[0].address.address}`);
        },
    );
});

describe('findPhraseWallet', () => {
    const usage = (answer) => async ({ items }) => items.map((item) => ({ ...item, used: answer(item) }));

    it('never asks for a phrase only one wallet can own', async () => {
        expect(importPhraseFormats(OLD.phrase)).toEqual(['counterwallet-legacy']);
        expect(await findPhraseWallet({ phrase: OLD.phrase, freeWalletType: true })).toEqual({ format: 'counterwallet-legacy' });
    });

    it('asks a long standard phrase only when its FreeWallet addresses were used', async () => {
        const find = (used) => findPhraseWallet({
            phrase: LONG.phrase, freeWalletType: false, addressUsage: usage(({ address }) => (used === address)),
        });
        expect(await find('none')).toEqual({ format: 'bip39' });
        expect((await find(LONG.bitcoin.p2pkh[5])).wallets.map(({ format, used }) => [format, used])).toEqual([
            ['freewallet-bip39', true], ['bip39', false],
        ]);
    });

    it.each([
        ['12-word', NEW.phrase],
        ['24-word', LONG.phrase],
    ])('asks about a %s phrase when any part of the check has no answer', async (_name, phrase) => {
        const first = (await phraseAddresses({ phrase, format: 'bip39' }))[0].address;
        const freeWallet = new Set((await phraseAddresses({ phrase, format: 'freewallet-bip39' })).map(({ address }) => address));
        const checks = {
            'no explorer': async () => { throw new Error('offline'); },
            'an unreadable reply': async () => [null],
            'one network silent': usage(({ chainId }) => (chainId === 'litecoin-mainnet' ? null : false)),
            'one address silent': usage(({ address }) => (address === first ? null : false)),
            'only the FreeWallet addresses silent': usage(({ address }) => (freeWallet.has(address) ? null : false)),
            'the chosen wallet used, one network silent': usage(({ address, chainId }) => (
                address === first ? true : chainId === 'dogecoin-mainnet' ? null : false)),
        };
        for (const [name, addressUsage] of Object.entries(checks)) {
            const found = await findPhraseWallet({ phrase, freeWalletType: false, addressUsage });
            expect(found.format, name).toBeUndefined();
            expect(found.wallets.map(({ format }) => format).sort(), name).toEqual(['bip39', 'freewallet-bip39']);
        }
    });

    it('sends the other wallet\'s addresses only when the chosen type does not settle it', async () => {
        const held = Object.fromEntries(await Promise.all(['bip39', 'freewallet-bip39'].map(async (format) => (
            [format, await phraseAddresses({ phrase: NEW.phrase, format })]))));
        const sent = async (freeWalletType, answer) => {
            const calls = [];
            await findPhraseWallet({
                phrase: NEW.phrase, freeWalletType, addressUsage: async (request) => {
                    calls.push(request.items);
                    return usage(answer)(request);
                },
            });
            return calls;
        };
        const used = (format) => ({ address }) => held[format].some((entry) => entry.address === address);

        expect(await sent(false, used('bip39'))).toEqual([held.bip39]);
        expect(await sent(true, used('freewallet-bip39'))).toEqual([held['freewallet-bip39']]);
        expect(await sent(false, () => false)).toEqual([held.bip39, held['freewallet-bip39']]);
        expect(await sent(false, () => null)).toEqual([held.bip39]);
        expect(await sent(false, ({ chainId }) => (chainId === 'litecoin-mainnet' ? null : false))).toEqual([
            held.bip39, held['freewallet-bip39'].filter(({ chainId }) => chainId !== 'litecoin-mainnet'),
        ]);
    });

    it.each([true, false])('checks a phrase that fits all three wallets (FreeWallet type: %s)', async (freeWalletType) => {
        expect(importPhraseFormats(THREE_WAY)).toHaveLength(3);
        const old = (await phraseAddresses({ phrase: THREE_WAY, format: 'counterwallet-legacy' }))[0].address;
        const find = (used) => findPhraseWallet({
            phrase: THREE_WAY,
            freeWalletType,
            addressUsage: (request) => handleAddressUsage(request, { sdkRegistry: standInSdks({ used }) }),
        });

        expect((await find(() => false)).wallets.map(({ used }) => used)).toEqual([false, false, false]);
        const found = await find((address) => address === old);
        if (freeWalletType) expect(found).toEqual({ format: 'counterwallet-legacy' });
        else expect(found.wallets.map(({ format, used }) => [format, used])[0]).toEqual(['counterwallet-legacy', true]);
    });

    it('reads a missing answer as unknown, never as unused', async () => {
        for (const addressUsage of [undefined, async () => null, async () => [], usage(() => null)]) {
            const { wallets } = await findPhraseWallet({ phrase: NEW.phrase, freeWalletType: true, addressUsage });
            expect(wallets.map(({ used }) => used)).toEqual([null, null]);
        }
    });
});

describe('importPhraseRefusal', () => {
    it.each([
        ['standard', false, NEW.phrase.replace('yellow', 'yelow'), 'Word 12 ("yelow") isn\'t in the BIP39 word list. Check its spelling.'],
        ['FreeWallet', true, NEW.phrase.replace('yellow', 'yelow'), 'Word 12 ("yelow") isn\'t in the BIP39 word list. Check its spelling.'],
        ['FreeWallet', true, OLD.phrase.replace('color', 'colur'), 'Word 12 ("colur") isn\'t in the Counterwallet/FreeWallet word list. Check its spelling.'],
        ['FreeWallet', true, NEW.phrase.replace('yellow', 'legal'), "Every word is in the BIP39 list, but the checksum doesn't match. Check the word order and spelling."],
    ])('names the %s type\'s problem', (_name, freeWalletType, phrase, message) => {
        expect(importPhraseRefusal(phrase, freeWalletType)).toBe(message);
    });
});
