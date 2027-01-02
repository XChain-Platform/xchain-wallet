// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The pairing lane's phrase step offers the Import screen's own wallet-type
// choice, so a FreeWallet / Dogewallet / PartyWallet phrase pairs on its legacy key paths
// and the refusal that names the Wallet type points at a control on screen.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import freewallet from '../../fixtures/freewallet/addresses.json';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PairPartnerWallet } from '../../../packages/core/src/shared/routes/PairPartnerWallet.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';

const BIP39_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const LONG_PHRASE = freewallet.vectors.find(({ name }) => name === 'bip39Words24').phrase;
const LEGACY_PHRASE = 'explode gaze wolf admit nice charm except three any guitar into color';
const PASSWORD = 'correct-horse-battery';

afterEach(() => {
    cleanup();
    globalThis.localStorage?.clear?.();
});

function renderPair(extra = {}) {
    const messaging = {
        ...extra,
        addImportedWallet: vi.fn(async () => ({ wallet: { id: 'wallet-1' } })),
        pairingPayloadRequest: vi.fn(async () => ({ encoded: 'code', payload: null })),
    };
    const { unmount } = render(
        <MessagingProvider shell="web" messaging={messaging}>
            <PairPartnerWallet />
        </MessagingProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sign on another phone/ }));
    return { ...messaging, unmount };
}

function chooseLegacy() {
    fireEvent.click(screen.getByRole('button', { name: /Wallet type:/ }));
    fireEvent.click(screen.getByRole('option', { name: /^FreeWallet \/ Dogewallet \/ PartyWallet/ }));
}

async function submitPhrase(phrase) {
    fireEvent.change(
        screen.getByLabelText(/Shared recovery phrase/i, { selector: 'textarea' }),
        { target: { value: phrase } },
    );
    fireEvent.change(
        screen.getByLabelText(/^Wallet password$/i, { selector: 'input' }),
        { target: { value: PASSWORD } },
    );
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    });
}

function optionTexts() {
    fireEvent.click(screen.getByRole('button', { name: /Wallet type:/ }));
    const texts = screen.getAllByRole('option').map((option) => option.textContent);
    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    return texts;
}

describe('PairPartnerWallet wallet type', () => {
    it('offers the same wallet-type choice, in the same order, as the Import screen', () => {
        render(
            <MessagingProvider shell="web" messaging={{ importMnemonic: vi.fn() }}>
                <ImportWallet mode="fresh" onBack={() => {}} onImported={() => {}} />
            </MessagingProvider>,
        );
        const importOptions = optionTexts();
        const importTrigger = screen.getByRole('button', { name: /Wallet type:/ }).getAttribute('aria-label');
        cleanup();

        renderPair();
        const pairTrigger = screen.getByRole('button', { name: /Wallet type:/ });
        expect(pairTrigger.getAttribute('aria-label')).toBe(importTrigger);
        expect(optionTexts()).toEqual(importOptions);
    });

    it('points a FreeWallet phrase in BIP39 mode at a Wallet type control on this screen', async () => {
        const messaging = renderPair();
        await submitPhrase(LEGACY_PHRASE);

        expect((await screen.findAllByText(/Choose FreeWallet \/ Dogewallet \/ PartyWallet as the Wallet type/)).length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: /Wallet type:/ })).toBeTruthy();
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });

    it('adds a FreeWallet phrase as a counterwallet-legacy wallet in the chosen role', async () => {
        const messaging = renderPair();
        chooseLegacy();
        await submitPhrase(LEGACY_PHRASE);

        expect(messaging.addImportedWallet).toHaveBeenCalledTimes(1);
        const [request] = messaging.addImportedWallet.mock.calls[0];
        expect(request).toMatchObject({
            mnemonic: LEGACY_PHRASE,
            walletMode: 'watcher',
            format: 'counterwallet-legacy',
        });
        expect(Object.keys(request)).not.toContain('bip39Passphrase');
    });

    it('keeps BIP39 pairing on the bip39 format', async () => {
        const messaging = renderPair();
        await submitPhrase(BIP39_PHRASE);

        expect(messaging.addImportedWallet).toHaveBeenCalledTimes(1);
        expect(messaging.addImportedWallet.mock.calls[0][0]).toMatchObject({ format: 'bip39' });
    });

    it('asks which wallet a BIP39 phrase is from in FreeWallet mode, and adds the answer in the chosen role', async () => {
        const messaging = renderPair();
        chooseLegacy();
        await submitPhrase(BIP39_PHRASE);

        expect(await screen.findByRole('heading', { name: 'Which wallet?' })).toBeTruthy();
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^FreeWallet or Dogewallet/ })); });

        expect(messaging.addImportedWallet.mock.calls).toEqual([[expect.objectContaining({
            mnemonic: BIP39_PHRASE, password: PASSWORD, walletMode: 'watcher', format: 'freewallet-bip39',
        })]]);
        expect(messaging.pairingPayloadRequest).toHaveBeenCalled();
    });

    it.each([
        ['12-word', BIP39_PHRASE, async () => { throw new Error('offline'); }],
        ['24-word', LONG_PHRASE, async () => { throw new Error('offline'); }],
        ['24-word', LONG_PHRASE, async ({ items }) => items.map((item, i) => ({ ...item, used: i % 2 ? false : null }))],
        ['24-word', LONG_PHRASE, async () => [null]],
    ])('asks which wallet a %s phrase is from when the check has no full answer', async (_name, phrase, addressUsage) => {
        const messaging = renderPair({ addressUsage });
        await submitPhrase(phrase);

        expect(await screen.findByRole('heading', { name: 'Which wallet?' })).toBeTruthy();
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });

    it.each([[false, 1], [true, 0]])('closed during the check: %s, wallets added: %i', async (closes, added) => {
        let answer;
        const addressUsage = vi.fn(({ items }) => new Promise((resolve) => {
            answer = () => resolve(items.map((item, i) => ({ ...item, used: i === 0 })));
        }));
        const messaging = renderPair({ addressUsage });
        await submitPhrase(BIP39_PHRASE);
        await waitFor(() => expect(addressUsage).toHaveBeenCalled());
        if (closes) messaging.unmount();
        await act(async () => { answer(); await new Promise((resolve) => { setTimeout(resolve, 50); }); });

        expect(messaging.addImportedWallet).toHaveBeenCalledTimes(added);
    });

    it('goes back from the question to the filled form', async () => {
        const messaging = renderPair({
            addressUsage: async ({ items }) => items.map((item) => ({ ...item, used: false })),
        });
        await submitPhrase(BIP39_PHRASE);
        await screen.findByRole('heading', { name: 'Which wallet?' });
        fireEvent.click(screen.getByRole('button', { name: /Back/ }));

        expect(screen.getByLabelText(/Shared recovery phrase/i, { selector: 'textarea' })).toHaveValue(BIP39_PHRASE);
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });

    it('refuses a phrase with a typo in FreeWallet mode', async () => {
        const messaging = renderPair();
        chooseLegacy();
        await submitPhrase(BIP39_PHRASE.replace('about', 'abandon'));

        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });
});
