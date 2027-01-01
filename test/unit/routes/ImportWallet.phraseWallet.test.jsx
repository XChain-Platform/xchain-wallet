// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// A recovery phrase from FreeWallet or Dogewallet on the import screen. BIP39
// words open other addresses there than in a standard wallet, so the screen
// reads which addresses were used and asks when that does not settle it.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import freewallet from '../../fixtures/freewallet/addresses.json';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';

const PASSWORD = 'correct-horse-battery';
const STANDARD_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
// The first SegWit and normal Bitcoin addresses every standard wallet opens for those words.
const STANDARD_SEGWIT = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
const STANDARD_NORMAL = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA';
const [oldWordList, bip39, bip39Words24] = ['oldWordList', 'bip39', 'bip39Words24']
    .map((name) => freewallet.vectors.find((vector) => vector.name === name));
const QUESTION = 'Which wallet?';

afterEach(() => {
    cleanup();
    localStorage.clear();
});

function usageOf(...usedAddresses) {
    return vi.fn(async ({ items }) => items.map((item) => ({ ...item, used: usedAddresses.includes(item.address) })));
}

function submit(phrase, { variant, addressUsage, mode = 'fresh', passphrase } = {}) {
    const importMnemonic = vi.fn().mockResolvedValue({ walletId: 'wallet-1' });
    const onBack = vi.fn();
    render(
        <MessagingProvider
            shell="web"
            messaging={{ importMnemonic, addImportedWallet: importMnemonic, ...(addressUsage ? { addressUsage } : {}) }}
        >
            <ImportWallet variant={variant} mode={mode} onBack={onBack} onImported={() => {}} />
        </MessagingProvider>,
    );
    fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: phrase } });
    if (passphrase) {
        fireEvent.click(screen.getByRole('switch', { name: 'This wallet uses an extra passphrase' }));
        fireEvent.change(screen.getByLabelText('Extra passphrase'), { target: { value: passphrase } });
    }
    if (mode === 'add') {
        fireEvent.change(document.getElementById('import-password'), { target: { value: PASSWORD } });
    } else {
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
        fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: PASSWORD } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    return { importMnemonic, onBack };
}

const importedAs = (importMnemonic, phrase, format) => waitFor(() => (
    expect(importMnemonic.mock.calls).toEqual([[expect.objectContaining({ mnemonic: phrase, format })]])));

describe('a phrase whose used addresses name its wallet', () => {
    it.each([
        ['12-word', 'bitcoin', 'p2pkh', 0, bip39],
        ['12-word', 'bitcoin', 'p2wpkh', 9, bip39],
        ['12-word', 'dogecoin', 'p2pkh', 9, bip39],
        ['24-word', 'bitcoin', 'p2pkh', 2, bip39Words24],
    ])('imports a %s FreeWallet phrase used on %s %s without a question', async (_name, coin, type, index, vector) => {
        const { importMnemonic } = submit(vector.phrase, {
            variant: 'freewallet', addressUsage: usageOf(vector[coin][type][index]),
        });

        await importedAs(importMnemonic, vector.phrase, 'freewallet-bip39');
        expect(screen.queryByRole('heading', { name: QUESTION })).toBeNull();
    });

    it.each([['SegWit', STANDARD_SEGWIT], ['normal', STANDARD_NORMAL]])(
        'imports a standard phrase used on its %s address exactly as before',
        async (_name, address) => {
            const { importMnemonic } = submit(STANDARD_PHRASE, { addressUsage: usageOf(address) });

            await importedAs(importMnemonic, STANDARD_PHRASE, 'bip39');
            expect(screen.queryByRole('heading', { name: QUESTION })).toBeNull();
        },
    );

    it.each([
        ['the standard type for a FreeWallet phrase', {}, bip39.phrase, bip39.dogecoin.p2pkh[3], 'freewallet-bip39', /^FreeWallet or Dogewallet/],
        ['the FreeWallet type for a standard phrase', { variant: 'freewallet' }, STANDARD_PHRASE, STANDARD_SEGWIT, 'bip39', /^XChain Wallet, PartyWallet/],
    ])('says so and lets the person switch after choosing %s', async (_name, opts, phrase, used, format, option) => {
        const { importMnemonic } = submit(phrase, { ...opts, addressUsage: usageOf(used) });

        expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy();
        expect(importMnemonic).not.toHaveBeenCalled();
        expect(screen.getByText(/One wallet below has been used before/)).toBeTruthy();
        const rows = screen.getAllByRole('listitem');
        expect(rows).toHaveLength(2);
        expect(rows[0]).toHaveTextContent(`Used before: ${used.startsWith('D') ? 'DOGE' : 'BTC'} ${used.slice(0, 6)}…${used.slice(-6)}`);
        expect(rows[1]).toHaveTextContent('No use found:');
        fireEvent.click(screen.getByRole('button', { name: option }));
        await importedAs(importMnemonic, phrase, format);
    });
});

describe('a phrase whose used addresses do not name its wallet', () => {
    it.each([
        ['no use found', usageOf(), /We found no use on the first addresses of any of them/],
        ['both used and one network silent', vi.fn(async ({ items }) => items.map((item) => ({
            ...item, used: item.chainId === 'litecoin-mainnet' ? null : true,
        }))), /More than one wallet below/],
        ['no answer', vi.fn(async () => { throw new Error('offline'); }), /couldn't check which ones/],
        ['a half answer', vi.fn(async ({ items }) => items.map((item, i) => ({ ...item, used: i % 2 ? false : null }))), /couldn't check which ones/],
    ])('asks with %s, in every import mode', async (_name, addressUsage, finding) => {
        for (const mode of ['fresh', 'add']) {
            const { importMnemonic } = submit(bip39.phrase, { addressUsage, mode });
            expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy();
            expect(screen.getByText(finding)).toBeTruthy();
            expect(importMnemonic).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole('button', { name: /^FreeWallet or Dogewallet/ }));
            await importedAs(importMnemonic, bip39.phrase, 'freewallet-bip39');
            cleanup();
        }
    });

    it.each([
        ['no answer', async () => { throw new Error('offline'); }],
        ['a half answer', async ({ items }) => items.map((item, i) => ({ ...item, used: i % 2 ? false : null }))],
    ])('asks about a 24-word phrase with %s too', async (_name, addressUsage) => {
        for (const mode of ['fresh', 'add']) {
            const { importMnemonic } = submit(bip39Words24.phrase, { addressUsage, mode });
            expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy();
            expect(screen.getByText(/couldn't check which ones/)).toBeTruthy();
            expect(importMnemonic).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole('button', { name: /^XChain Wallet, PartyWallet/ }));
            await importedAs(importMnemonic, bip39Words24.phrase, 'bip39');
            cleanup();
        }
    });

    it('never says a wallet whose later addresses were not checked is unused', async () => {
        submit(bip39.phrase, { addressUsage: usageOf() });
        await screen.findByRole('heading', { name: QUESTION });

        for (const row of screen.getAllByRole('listitem')) expect(row).toHaveTextContent('No use found:');
        expect(document.body).not.toHaveTextContent(/not used yet|has been used yet/i);
    });

    it('asks in the FreeWallet type when the shell has no used-address check', async () => {
        const { importMnemonic } = submit(bip39.phrase, { variant: 'freewallet' });

        expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy();
        expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('FreeWallet or Dogewallet');
        expect(importMnemonic).not.toHaveBeenCalled();
    });

    it('goes back to the filled form, not out of the import', async () => {
        const { importMnemonic, onBack } = submit(bip39.phrase, { addressUsage: usageOf() });
        await screen.findByRole('heading', { name: QUESTION });
        fireEvent.click(screen.getByRole('button', { name: 'Back to the recovery phrase' }));

        expect(screen.getByLabelText('Recovery phrase')).toHaveValue(bip39.phrase);
        expect(onBack).not.toHaveBeenCalled();
        expect(importMnemonic).not.toHaveBeenCalled();
    });
});

describe('a phrase only one wallet can own', () => {
    it('imports an old word list phrase with no used-address check', async () => {
        const addressUsage = usageOf();
        const { importMnemonic } = submit(oldWordList.phrase, { variant: 'freewallet', addressUsage });

        await importedAs(importMnemonic, oldWordList.phrase, 'counterwallet-legacy');
        expect(addressUsage).not.toHaveBeenCalled();
    });

    it('imports a 24-word standard phrase without a question when every address was checked and none was used', async () => {
        const { importMnemonic } = submit(bip39Words24.phrase, { addressUsage: usageOf() });

        await importedAs(importMnemonic, bip39Words24.phrase, 'bip39');
    });

    it('takes a phrase with an extra passphrase as a standard one', async () => {
        const addressUsage = usageOf();
        const { importMnemonic } = submit(bip39.phrase, { addressUsage, passphrase: 'extra' });

        await importedAs(importMnemonic, bip39.phrase, 'bip39');
        expect(addressUsage).not.toHaveBeenCalled();
    });
});

it('sends nothing to the explorer before Import is pressed', async () => {
    const addressUsage = usageOf(STANDARD_SEGWIT);
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic: vi.fn(), addressUsage }}>
            <ImportWallet onBack={() => {}} onImported={() => {}} />
        </MessagingProvider>,
    );
    fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: STANDARD_PHRASE } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findAllByText('Password must be at least 8 characters.')).not.toHaveLength(0);
    expect(addressUsage).not.toHaveBeenCalled();
});

it('sends the used-address check addresses only, never a word of the phrase', async () => {
    const addressUsage = usageOf(bip39.bitcoin.p2pkh[0]);
    const { importMnemonic } = submit(bip39.phrase, { variant: 'freewallet', addressUsage });
    await importedAs(importMnemonic, bip39.phrase, 'freewallet-bip39');

    expect(addressUsage).toHaveBeenCalledTimes(1);
    const [{ items, ...rest }] = addressUsage.mock.calls[0];
    expect(rest).toEqual({});
    expect(items.every((item) => Object.keys(item).join() === 'chainId,address')).toBe(true);
    const sentOn = (wanted) => items.filter(({ chainId }) => chainId === wanted).map(({ address }) => address);
    expect(sentOn('bitcoin-mainnet')).toEqual([...bip39.bitcoin.p2pkh, ...bip39.bitcoin.p2wpkh]);
    expect(sentOn('dogecoin-mainnet')).toEqual(bip39.dogecoin.p2pkh);
    expect(sentOn('litecoin-mainnet')).toHaveLength(20);
    expect(items).toHaveLength(50);
});
