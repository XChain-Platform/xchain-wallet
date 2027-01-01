// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';
import { CreateWallet } from '../../../packages/core/src/shared/routes/CreateWallet.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';

const PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PASSWORD = 'correct-horse-battery';

const { generateBip39Mnemonic } = vi.hoisted(() => ({
    generateBip39Mnemonic: vi.fn(() => PHRASE),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, crypto: { ...actual.crypto, generateBip39Mnemonic } };
});

vi.mock('../../../packages/core/src/shared/utils/pickQuizPositions.js', () => ({
    pickQuizPositions: () => [1, 2, 3],
}));

vi.mock('../../../packages/core/src/shared/utils/nextPaint.js', () => ({
    nextPaint: () => Promise.resolve(),
}));

afterEach(() => {
    cleanup();
    resetBackStackForTests();
    generateBip39Mnemonic.mockClear();
});

function renderCreate({
    onBack = vi.fn(),
    onCreated = vi.fn(),
    importMnemonic = vi.fn().mockResolvedValue({}),
} = {}) {
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic }}>
            <CreateWallet onBack={onBack} onCreated={onCreated} />
        </MessagingProvider>,
    );
    return { onBack, onCreated, importMnemonic };
}

function renderImport({
    onBack = vi.fn(),
    onImported = vi.fn(),
    importMnemonic = vi.fn().mockResolvedValue({}),
} = {}) {
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic }}>
            <ImportWallet onBack={onBack} onImported={onImported} />
        </MessagingProvider>,
    );
    return { onBack, onImported, importMnemonic };
}

function swipeBackFromIOS() {
    act(() => window.dispatchEvent(new Event('xchain:native-edge-back')));
}

function tabStops() {
    return Array.from(document.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => {
        if (element.hidden || element.closest('[hidden]')) return false;
        // A themed Select carries a hidden input for FormData; it is never a tab stop.
        if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
        if (element instanceof HTMLInputElement && element.type === 'radio' && !element.checked) return false;
        return true;
    });
}

function pressTab() {
    const current = document.activeElement;
    fireEvent.keyDown(current || document.body, { key: 'Tab' });
    const following = tabStops().find((element) => (
        current?.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    ));
    (following || tabStops()[0])?.focus();
}

function pressEnter(input) {
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.submit(input.form);
}

function fillCreatePasswords(password = PASSWORD, confirm = password) {
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: confirm } });
}

describe('create onboarding keyboard flow', () => {
    it('follows the visual tab order and advances on Enter only with valid input', async () => {
        let finishImport;
        const importMnemonic = vi.fn(() => new Promise((resolve) => { finishImport = resolve; }));
        renderCreate({ importMnemonic });

        const passwordHeading = screen.getByRole('heading', { name: 'Create a New Wallet' });
        // The password stage puts focus on the password field.
        await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());

        const expectedTabOrder = [
            screen.getByRole('button', { name: 'About Confirm password' }),
            screen.getByLabelText('Confirm password'),
            screen.getByRole('button', { name: 'About Recovery phrase length' }),
            screen.getByRole('button', { name: 'Recovery phrase length: 12 words (recommended)' }),
            // The extra passphrase is a closed section, so its header is the last stop.
            screen.getByRole('button', { name: /^Extra Passphrase/ }),
        ];
        for (const control of expectedTabOrder) {
            pressTab();
            expect(control).toHaveFocus();
        }

        pressEnter(screen.getByLabelText('Confirm password'));
        expect(passwordHeading).toBeInTheDocument();
        expect(generateBip39Mnemonic).not.toHaveBeenCalled();

        fillCreatePasswords('short', 'short');
        pressEnter(screen.getByLabelText('Confirm password'));
        // The form's error notice (each failing field also shows its own line).
        expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent('at least 8 characters');
        expect(generateBip39Mnemonic).not.toHaveBeenCalled();

        fillCreatePasswords(PASSWORD, `${PASSWORD}-different`);
        pressEnter(screen.getByLabelText('Confirm password'));
        expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent('Passwords don\'t match');
        expect(generateBip39Mnemonic).not.toHaveBeenCalled();

        fillCreatePasswords();
        // The earlier validation errors re-rendered the form, so restart from the last field.
        screen.getByRole('button', { name: /^Extra Passphrase/ }).focus();
        pressTab();
        expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
        pressEnter(screen.getByLabelText('Confirm password'));
        const phraseHeading = await screen.findByRole('heading', { name: 'Write Down Your Recovery Phrase' });
        expect(phraseHeading).toHaveFocus();
        expect(generateBip39Mnemonic).toHaveBeenCalledOnce();

        fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /saved my recovery phrase/i }));
        const verifyButton = screen.getByRole('button', { name: 'Verify Recovery Phrase' });
        verifyButton.focus();
        fireEvent.keyDown(verifyButton, { key: 'Enter' });
        fireEvent.click(verifyButton);
        await screen.findByRole('heading', { name: 'Verify Your Recovery Phrase' });
        // The verify stage puts focus on the first quiz word.
        await waitFor(() => expect(screen.getAllByLabelText(/^Word \d+$/)[0]).toHaveFocus());

        pressEnter(screen.getAllByLabelText(/^Word \d+$/)[0]);
        expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent('Fill in every word');
        expect(importMnemonic).not.toHaveBeenCalled();

        for (const input of screen.getAllByLabelText(/^Word \d+$/)) {
            fireEvent.change(input, { target: { value: 'abandon' } });
        }
        pressEnter(screen.getAllByLabelText(/^Word \d+$/)[2]);
        const progressHeading = await screen.findByRole('heading', { name: 'Creating Your Wallet' });
        expect(progressHeading).toHaveFocus();
        expect(importMnemonic).toHaveBeenCalledOnce();

        finishImport({ walletId: 'created-wallet' });
        const noticeHeading = await screen.findByRole('heading', { name: 'Automatic Donations' });
        expect(noticeHeading).toHaveFocus();
    });

    it('uses Escape and the header Back button for step navigation while clearing secrets', async () => {
        const onBack = vi.fn();
        renderCreate({ onBack });

        fireEvent.change(screen.getByLabelText('Wallet name'), { target: { value: 'Travel wallet' } });
        fireEvent.click(screen.getByRole('button', { name: 'Recovery phrase length: 12 words (recommended)' }));
        fireEvent.click(screen.getByRole('option', { name: /^24 words/ }));
        fireEvent.click(screen.getByRole('button', { name: /^Extra Passphrase/ }));
        fireEvent.click(screen.getByRole('switch', { name: /Use an extra passphrase/ }));
        fillCreatePasswords();
        fireEvent.change(screen.getByLabelText('Extra passphrase'), { target: { value: 'hidden phrase' } });
        fireEvent.change(screen.getByLabelText('Confirm passphrase'), { target: { value: 'hidden phrase' } });
        pressEnter(screen.getByLabelText('Confirm password'));

        fireEvent.click(await screen.findByRole('button', { name: 'Reveal Recovery Phrase' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /saved my recovery phrase/i }));
        fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
        fireEvent.change(await screen.findByLabelText('Word 1'), { target: { value: 'typed secret' } });

        fireEvent.keyDown(window, { key: 'Escape' });
        const phraseHeading = await screen.findByRole('heading', { name: 'Write Down Your Recovery Phrase' });
        expect(phraseHeading).toHaveFocus();
        expect(onBack).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous step' }));
        await screen.findByRole('heading', { name: 'Create a New Wallet' });
        await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());
        expect(screen.getByLabelText('Wallet name')).toHaveValue('Travel wallet');
        expect(screen.getByRole('button', { name: 'Recovery phrase length: 24 words' })).toBeInTheDocument();
        // The section is closed again after the round trip; the switch inside keeps its state.
        expect(screen.getByRole('switch', { name: /Use an extra passphrase/, hidden: true })).toBeChecked();
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(screen.getByLabelText('Confirm password')).toHaveValue('');
        expect(screen.getByLabelText('Extra passphrase')).toHaveValue('');
        expect(screen.getByLabelText('Confirm passphrase')).toHaveValue('');
        expect(onBack).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Back to wallet setup' }));
        expect(onBack).toHaveBeenCalledOnce();
    });

    it('keeps the keyboard dismissed when an iOS swipe returns from the phrase', async () => {
        const { onBack } = renderCreate();
        fillCreatePasswords();
        pressEnter(screen.getByLabelText('Confirm password'));
        await screen.findByRole('heading', { name: 'Write Down Your Recovery Phrase' });

        swipeBackFromIOS();

        await screen.findByRole('heading', { name: 'Create a New Wallet' });
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(screen.getByLabelText('Confirm password')).toHaveValue('');
        expect(screen.getByLabelText('Password')).not.toHaveFocus();
        expect(onBack).not.toHaveBeenCalled();
    });

    it('doesn\'t let an iOS swipe bypass the completion notice', async () => {
        const { onBack, onCreated } = renderCreate();
        fillCreatePasswords();
        pressEnter(screen.getByLabelText('Confirm password'));
        fireEvent.click(await screen.findByRole('button', { name: 'Reveal Recovery Phrase' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /saved my recovery phrase/i }));
        fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
        for (const input of await screen.findAllByLabelText(/^Word \d+$/)) {
            fireEvent.change(input, { target: { value: 'abandon' } });
        }
        pressEnter(screen.getAllByLabelText(/^Word \d+$/)[2]);
        await screen.findByRole('heading', { name: 'Automatic Donations' });

        swipeBackFromIOS();

        expect(screen.getByRole('heading', { name: 'Automatic Donations' })).toBeInTheDocument();
        expect(onBack).not.toHaveBeenCalled();
        expect(onCreated).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(onCreated).toHaveBeenCalledOnce();
    });
});

describe('import onboarding keyboard flow', () => {
    it('focuses each lane heading, follows tab order, and imports on Enter only when valid', async () => {
        let finishImport;
        const importMnemonic = vi.fn(() => new Promise((resolve) => { finishImport = resolve; }));
        renderImport({ importMnemonic });

        const heading = screen.getByRole('heading', { name: 'Import Wallet' });
        await waitFor(() => expect(heading).toHaveFocus());

        const expectedTabOrder = [
            screen.getByRole('tab', { name: 'Recovery phrase' }),
            screen.getByRole('tab', { name: 'Private key' }),
            screen.getByRole('tab', { name: 'Encrypted backup' }),
            screen.getByRole('button', { name: 'About Wallet type' }),
            screen.getByRole('button', { name: 'Wallet type: Standard recovery phrase (BIP39)' }),
            screen.getByRole('button', { name: 'About Recovery phrase' }),
            screen.getByLabelText('Recovery phrase'),
            screen.getByRole('button', { name: 'Scan QR' }),
            screen.getByRole('button', { name: 'About Wallet name' }),
            screen.getByLabelText('Wallet name'),
            screen.getByRole('button', { name: 'About Password' }),
            screen.getByLabelText('Password'),
            screen.getByRole('button', { name: 'About Confirm password' }),
            screen.getByLabelText('Confirm password'),
            screen.getByRole('button', { name: 'About This wallet uses an extra passphrase' }),
            screen.getByRole('switch', { name: /wallet uses an extra passphrase/ }),
        ];
        for (const control of expectedTabOrder) {
            pressTab();
            expect(control).toHaveFocus();
        }

        pressEnter(screen.getByLabelText('Confirm password'));
        expect(importMnemonic).not.toHaveBeenCalled();
        expect(heading).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: PHRASE } });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
        fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'short' } });
        pressEnter(screen.getByLabelText('Confirm password'));
        // The import form is on the form error standard: its notice lists the
        // problem and the Password field says it under itself too.
        expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent('at least 8 characters');
        expect(importMnemonic).not.toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
        fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: PASSWORD } });
        screen.getByRole('switch', { name: /wallet uses an extra passphrase/ }).focus();
        pressTab();
        expect(screen.getByRole('button', { name: 'Import' })).toHaveFocus();
        pressEnter(screen.getByLabelText('Confirm password'));
        expect(importMnemonic).toHaveBeenCalledOnce();

        finishImport({});
        const noticeHeading = await screen.findByRole('heading', { name: 'Automatic Donations' });
        expect(noticeHeading).toHaveFocus();
    });

    it('returns with Escape or Back while retaining the name and clearing secret fields', async () => {
        const onBack = vi.fn();
        renderImport({ onBack });
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Import Wallet' })).toHaveFocus());

        fireEvent.click(screen.getByRole('tab', { name: 'Encrypted backup' }));
        const backupHeading = screen.getByRole('heading', { name: 'Restore Backup' });
        await waitFor(() => expect(backupHeading).toHaveFocus());
        fireEvent.click(screen.getByRole('tab', { name: 'Recovery phrase' }));
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Import Wallet' })).toHaveFocus());

        fireEvent.change(screen.getByLabelText('Wallet name'), { target: { value: 'Recovered wallet' } });
        fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: PHRASE } });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
        fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: PASSWORD } });
        fireEvent.click(screen.getByRole('switch', { name: /wallet uses an extra passphrase/ }));
        fireEvent.change(screen.getByLabelText('Extra passphrase'), { target: { value: 'hidden phrase' } });

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onBack).toHaveBeenCalledOnce();
        expect(screen.getByLabelText('Wallet name')).toHaveValue('Recovered wallet');
        expect(screen.getByLabelText('Recovery phrase')).toHaveValue('');
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(screen.getByLabelText('Confirm password')).toHaveValue('');
        // Back clears the passphrase and collapses its field.
        expect(screen.queryByLabelText('Extra passphrase')).toBeNull();
        expect(screen.getByRole('switch', { name: /wallet uses an extra passphrase/ })).not.toBeChecked();

        fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: PHRASE } });
        fireEvent.click(screen.getByRole('button', { name: 'Back to wallet setup' }));
        expect(onBack).toHaveBeenCalledTimes(2);
        expect(screen.getByLabelText('Wallet name')).toHaveValue('Recovered wallet');
        expect(screen.getByLabelText('Recovery phrase')).toHaveValue('');
    });

    it('closes an import scanner before leaving and clears focused secrets on the next swipe', async () => {
        const { onBack } = renderImport();
        const phrase = screen.getByLabelText('Recovery phrase');
        fireEvent.change(phrase, { target: { value: 'abandon ability' } });
        fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }));
        expect(screen.getByRole('button', { name: 'Cancel scan' })).toBeInTheDocument();

        swipeBackFromIOS();

        expect(screen.getByRole('button', { name: 'Scan QR' })).toBeInTheDocument();
        expect(phrase).toHaveValue('abandon ability');
        expect(onBack).not.toHaveBeenCalled();

        phrase.focus();
        swipeBackFromIOS();

        expect(onBack).toHaveBeenCalledOnce();
        expect(phrase).toHaveValue('');
        expect(phrase).not.toHaveFocus();
    });

    it('doesn\'t let an iOS swipe bypass the import completion notice', async () => {
        const { onBack, onImported } = renderImport();
        fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: PHRASE } });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
        fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: PASSWORD } });
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        await screen.findByRole('heading', { name: 'Automatic Donations' });

        swipeBackFromIOS();

        expect(screen.getByRole('heading', { name: 'Automatic Donations' })).toBeInTheDocument();
        expect(onBack).not.toHaveBeenCalled();
        expect(onImported).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(onImported).toHaveBeenCalledOnce();
    });
});
