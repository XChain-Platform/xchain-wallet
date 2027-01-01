// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';

const BIP39_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BIP39_PHRASES = [
    BIP39_PHRASE,
    `${Array(14).fill('abandon').join(' ')} address`,
    `${Array(17).fill('abandon').join(' ')} agent`,
    `${Array(20).fill('abandon').join(' ')} admit`,
    `${Array(23).fill('abandon').join(' ')} art`,
];
const BIP39_24_WORD_PHRASE = `${Array(23).fill('abandon').join(' ')} art`;
const COUNTERWALLET_PHRASE = 'explode gaze wolf admit nice charm except three any guitar into color';
const PASSWORD = 'correct-horse-battery';

afterEach(() => {
    delete navigator.clipboard;
});

function renderImport(importMnemonic = vi.fn().mockResolvedValue({})) {
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic }}>
            <ImportWallet onBack={() => {}} onImported={() => {}} mode="fresh" />
        </MessagingProvider>,
    );
    return importMnemonic;
}

function renderFreeWallet(importMnemonic = vi.fn().mockResolvedValue({})) {
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic }}>
            <ImportWallet
                onBack={() => {}}
                onImported={() => {}}
                mode="fresh"
                variant="freewallet"
            />
        </MessagingProvider>,
    );
    return importMnemonic;
}

function fillPasswords() {
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: PASSWORD } });
}

function submitPhrase(phrase, importMnemonic = vi.fn().mockResolvedValue({})) {
    renderImport(importMnemonic);
    fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: phrase } });
    fillPasswords();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    return importMnemonic;
}

describe('ImportWallet recovery phrase entry', () => {
    it('keeps the secret phrase field out of autofill, spellcheck, autocapitalize and autocorrect', () => {
        renderImport();
        const phrase = screen.getByLabelText('Recovery phrase');
        expect(phrase.tagName).toBe('TEXTAREA');
        expect(phrase).toHaveAttribute('autocomplete', 'off');
        expect(phrase).toHaveAttribute('spellcheck', 'false');
        expect(phrase).toHaveAttribute('autocapitalize', 'off');
        expect(phrase).toHaveAttribute('autocorrect', 'off');
    });

    it('keeps Import enabled and names the next missing field when pressed (G22)', () => {
        renderImport();
        const action = screen.getByRole('button', { name: 'Import' });
        const phrase = screen.getByLabelText('Recovery phrase');

        expect(phrase).toHaveAccessibleDescription('Uses the standard English recovery word list. 0 words entered');
        expect(action).toBeEnabled();
        expect(action).not.toHaveAttribute('aria-describedby');
        expect(screen.queryByText(/to continue\.$/)).toBeNull();

        fireEvent.click(action);
        // One press lists every missing field at once.
        const first = screen.getByRole('alert', { name: 'Form errors' });
        expect(first).toHaveTextContent('Enter a recovery phrase.');
        expect(first).toHaveTextContent('Password must be at least 8 characters.');
        expect(first).toHaveTextContent('Confirm your password.');

        fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: BIP39_PHRASE } });
        fireEvent.click(action);
        const second = screen.getByRole('alert', { name: 'Form errors' });
        expect(second).not.toHaveTextContent('Enter a recovery phrase.');
        expect(second).toHaveTextContent('Password must be at least 8 characters.');

        fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
        fireEvent.click(action);
        const third = screen.getByRole('alert', { name: 'Form errors' });
        expect(third).not.toHaveTextContent('Password must be at least 8 characters.');
        expect(third).toHaveTextContent('Confirm your password.');
    });

    it('moves static phrase guidance into the help tip and keeps the live count under the field', () => {
        renderImport();
        const phrase = screen.getByLabelText('Recovery phrase');
        const description = phrase.getAttribute('aria-describedby')
            .split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ');
        const tip = screen.getByRole('button', { name: 'About Recovery phrase' });
        const tipText = document.getElementById(tip.getAttribute('aria-describedby')).textContent;

        expect(description).toBe('Uses the standard English recovery word list. 0 words entered');
        expect(tipText).toContain('Enter a recovery phrase with 12, 15, 18, 21, or 24 words.');
        expect(tipText).toContain('Drop a .txt file with your recovery phrase to load it here.');
        expect(screen.getByText('0 words entered')).toBeTruthy();
    });

    it('normalizes spaces and newlines when a whole phrase is pasted', async () => {
        const importMnemonic = renderImport();
        const textarea = screen.getByLabelText('Recovery phrase');
        fireEvent.paste(textarea, {
            clipboardData: {
                getData: () => `  abandon  abandon\nabandon\tabandon abandon abandon\n abandon abandon abandon abandon abandon about  `,
            },
        });

        expect(textarea).toHaveValue(BIP39_PHRASE);
        expect(screen.getByText('12 words entered')).toBeTruthy();
        expect(screen.getByText('Standard recovery phrase detected')).toBeTruthy();

        fillPasswords();
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        await waitFor(() => expect(importMnemonic).toHaveBeenCalledWith(
            expect.objectContaining({ mnemonic: BIP39_PHRASE }),
        ));
    });

    it('normalizes upper-case words before import', async () => {
        const importMnemonic = submitPhrase(BIP39_PHRASE.toUpperCase());

        await waitFor(() => expect(importMnemonic).toHaveBeenCalledWith(
            expect.objectContaining({ mnemonic: BIP39_PHRASE }),
        ));
    });

    it.each(BIP39_PHRASES.map((phrase) => [phrase.split(' ').length, phrase]))(
        'imports a valid %i-word BIP39 phrase',
        async (_wordCount, phrase) => {
            const importMnemonic = submitPhrase(phrase);

            await waitFor(() => expect(importMnemonic).toHaveBeenCalledWith(
                expect.objectContaining({ mnemonic: phrase }),
            ));
        },
    );

    it('removes sequential numbering from a pasted recovery phrase', async () => {
        const numbered = BIP39_PHRASE
            .split(' ')
            .map((word, index) => `${index + 1}. ${word}`)
            .join('\n');
        const importMnemonic = renderImport();
        const textarea = screen.getByLabelText('Recovery phrase');

        fireEvent.paste(textarea, {
            clipboardData: { getData: () => numbered },
        });

        expect(textarea).toHaveValue(BIP39_PHRASE);
        fillPasswords();
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        await waitFor(() => expect(importMnemonic).toHaveBeenCalledWith(
            expect.objectContaining({ mnemonic: BIP39_PHRASE }),
        ));
    });

    it('offers BIP39 completions for the word at the caret', () => {
        renderImport();
        const textarea = screen.getByLabelText('Recovery phrase');
        fireEvent.change(textarea, { target: { value: 'abandon abou abandon' } });
        textarea.setSelectionRange(12, 12);
        fireEvent.select(textarea);

        fireEvent.click(screen.getByRole('button', { name: 'Use recovery word "about"' }));

        expect(textarea).toHaveValue('abandon about abandon');
    });

    it('names a word that belongs to neither supported word list', async () => {
        const phrase = BIP39_PHRASE.replace(/about$/, 'notaword');
        const importMnemonic = submitPhrase(phrase);

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(
            'Word 12 ("notaword") isn\'t in the BIP39 word list. Check its spelling.',
        );
        expect(importMnemonic).not.toHaveBeenCalled();
    });

    it('distinguishes a bad BIP39 checksum from an unknown word', async () => {
        const importMnemonic = submitPhrase(BIP39_PHRASE.replace(/about$/, 'abandon'));

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(
            "Every word is in the BIP39 list, but the checksum doesn't match.",
        );
        expect(importMnemonic).not.toHaveBeenCalled();
    });

    it('labels only BIP39 phrases while the Standard wallet type is selected', () => {
        renderImport();
        const textarea = screen.getByLabelText('Recovery phrase');

        fireEvent.change(textarea, { target: { value: COUNTERWALLET_PHRASE } });
        expect(screen.queryByText('FreeWallet / Counterwallet recovery phrase detected')).toBeNull();
        expect(screen.queryByText('Standard recovery phrase detected')).toBeNull();

        fireEvent.change(textarea, { target: { value: BIP39_PHRASE } });
        expect(screen.getByText('Standard recovery phrase detected')).toBeTruthy();

        fireEvent.change(textarea, { target: { value: BIP39_24_WORD_PHRASE } });
        expect(screen.getByText('24 words entered')).toBeTruthy();
        expect(screen.getByText('Standard recovery phrase detected')).toBeTruthy();
    });

    it.each([['import', renderImport], ['FreeWallet import', renderFreeWallet]])(
        'puts Scan QR inside the %s phrase box, with the live count below the field',
        (_name, renderScreen) => {
            renderScreen();
            const textarea = screen.getByLabelText('Recovery phrase');
            const box = textarea.parentElement;
            const scan = screen.getByRole('button', { name: 'Scan QR', exact: true });

            expect(box).toContainElement(scan);
            expect(document.querySelector('label[for="xc-mnemonic"]').parentElement).not.toBe(scan.parentElement);

            // The live count is in the label row, above the field, not a line under it.
            const counter = document.getElementById('xc-mnemonic-counter');
            const labelRow = document.querySelector('label[for="xc-mnemonic"]').parentElement;
            expect(labelRow).toContainElement(counter);
            expect(box.contains(counter)).toBe(false);
            expect(textarea.compareDocumentPosition(counter) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
            expect(counter).toHaveTextContent(/0 words/);
            expect(document.getElementById('xc-mnemonic-status')).toBeNull();

            fireEvent.click(scan);
            expect(screen.getByRole('button', { name: 'Cancel scan', exact: true })).toHaveAttribute('aria-pressed', 'true');
        },
    );

    it('names the FreeWallet word lists and counts the words', () => {
        renderFreeWallet();
        expect(screen.getByText('Takes the old FreeWallet word list and standard recovery words. Taproot addresses aren\'t shown yet.')).toBeTruthy();
        expect(screen.getByText('0 words entered')).toBeTruthy();

        fireEvent.change(screen.getByLabelText('Recovery phrase'), {
            target: { value: COUNTERWALLET_PHRASE },
        });
        expect(screen.getByText('12 words entered')).toBeTruthy();
        expect(screen.getByText('FreeWallet / Counterwallet recovery phrase detected')).toBeTruthy();
    });
});
