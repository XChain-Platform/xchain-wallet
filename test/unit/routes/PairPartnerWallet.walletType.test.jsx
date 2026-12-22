// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The pairing lane's phrase step offers the Import screen's own wallet-type
// choice, so a FreeWallet / PartyWallet phrase pairs on its legacy key paths
// and the refusal that names the Wallet type points at a control on screen.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PairPartnerWallet } from '../../../packages/core/src/shared/routes/PairPartnerWallet.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';

const BIP39_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BIP39_24 = `${'abandon '.repeat(23)}art`;
const LEGACY_PHRASE = 'explode gaze wolf admit nice charm except three any guitar into color';
const PASSWORD = 'correct-horse-battery';

afterEach(() => {
    cleanup();
    globalThis.localStorage?.clear?.();
});

function renderPair() {
    const messaging = {
        addImportedWallet: vi.fn(async () => ({ wallet: { id: 'wallet-1' } })),
        pairingPayloadRequest: vi.fn(async () => ({ encoded: 'code', payload: null })),
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <PairPartnerWallet />
        </MessagingProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sign on another phone/ }));
    return messaging;
}

function chooseLegacy() {
    fireEvent.click(screen.getByRole('button', { name: /Wallet type:/ }));
    fireEvent.click(screen.getByRole('option', { name: /^FreeWallet \/ PartyWallet/ }));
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

        expect((await screen.findAllByText(/Choose FreeWallet \/ PartyWallet as the Wallet type/)).length).toBeGreaterThan(0);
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

    it('refuses a 24-word phrase in FreeWallet mode with the 12-word count', async () => {
        const messaging = renderPair();
        chooseLegacy();
        await submitPhrase(BIP39_24);

        expect((await screen.findAllByText('Expected 12 words, got 24.')).length).toBeGreaterThan(0);
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });

    it('refuses a BIP39 phrase in FreeWallet mode instead of guessing its format', async () => {
        const messaging = renderPair();
        chooseLegacy();
        await submitPhrase(BIP39_PHRASE);

        expect(messaging.addImportedWallet).not.toHaveBeenCalled();
    });
});
