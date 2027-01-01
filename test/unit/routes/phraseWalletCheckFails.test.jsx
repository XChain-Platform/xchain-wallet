// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// A check that breaks says nothing about which wallet a phrase is from, so
// neither screen may go on with the chosen type.

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ImportWallet } from '../../../packages/core/src/shared/routes/ImportWallet.jsx';
import { PairPartnerWallet } from '../../../packages/core/src/shared/routes/PairPartnerWallet.jsx';

vi.mock('../../../packages/core/src/shared/utils/phraseWallets.js', () => ({
    settledPhraseFormat: () => null,
    findPhraseWallet: async () => { throw new Error('findPhraseWallet: broken'); },
}));

const PHRASE = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const PASSWORD = 'correct-horse-battery';
const fill = (label, value, selector = '*') => fireEvent.change(screen.getByLabelText(label, { selector }), { target: { value } });

afterEach(() => {
    cleanup();
    localStorage.clear();
});

it('keeps the import form and imports nothing', async () => {
    const importMnemonic = vi.fn(async () => ({ walletId: 'wallet-1' }));
    render(
        <MessagingProvider shell="web" messaging={{ importMnemonic }}>
            <ImportWallet onBack={() => {}} onImported={() => {}} />
        </MessagingProvider>,
    );
    fill('Recovery phrase', PHRASE);
    fill('Password', PASSWORD);
    fill('Confirm password', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect((await screen.findAllByText(/Couldn't import the wallet/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Recovery phrase')).toHaveValue(PHRASE);
    expect(importMnemonic).not.toHaveBeenCalled();
});

it('keeps the pairing form and adds nothing', async () => {
    const addImportedWallet = vi.fn(async () => ({ wallet: { id: 'wallet-1' } }));
    render(
        <MessagingProvider shell="web" messaging={{ addImportedWallet }}>
            <PairPartnerWallet />
        </MessagingProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sign on another phone/ }));
    fill(/Shared recovery phrase/i, PHRASE, 'textarea');
    fill(/^Wallet password$/i, PASSWORD, 'input');
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));

    expect((await screen.findAllByText(/Couldn't add the recovery phrase as a wallet/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Shared recovery phrase/i, { selector: 'textarea' })).toHaveValue(PHRASE);
    expect(addImportedWallet).not.toHaveBeenCalled();
});
