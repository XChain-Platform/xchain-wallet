// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const PHRASE = 'abandon ability able about above absent absorb abstract absurd abuse access accident';

const background = vi.hoisted(() => {
    let walletCreated = false;
    return {
        reset() {
            walletCreated = false;
        },
        getSessionStatus: vi.fn(async () => ({ state: walletCreated ? 'unlocked' : 'no-wallet' })),
        importMnemonic: vi.fn(async () => {
            walletCreated = true;
            return { walletId: 'wallet-1' };
        }),
        getSettings: vi.fn(async () => ({})),
        listWallets: vi.fn(async () => [{ id: 'wallet-1', name: 'Main Wallet' }]),
        listAccounts: vi.fn(async () => [{ id: 'account-1', index: 0, name: 'Main Account' }]),
        getAddressesByChain: vi.fn(async () => ({})),
        getWalletBalances: vi.fn(async () => ({})),
    };
});

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        crypto: { ...actual.crypto, generateBip39Mnemonic: () => PHRASE },
    };
});

vi.mock('../../../packages/web/src/startupMessaging.js', async (importOriginal) => ({
    ...await importOriginal(),
    getSessionStatus: background.getSessionStatus,
    importMnemonic: background.importMnemonic,
    getSettings: background.getSettings,
    listWallets: background.listWallets,
    listAccounts: background.listAccounts,
    getAddressesByChain: background.getAddressesByChain,
    getWalletBalances: background.getWalletBalances,
    reportAutoLock: undefined,
}));

import { App } from '../../../packages/web/src/App.jsx';

function answerQuiz(valueForPosition) {
    for (const input of screen.getAllByLabelText(/^Word \d+$/)) {
        const position = Number(input.labels[0].textContent.match(/\d+/)[0]);
        fireEvent.change(input, { target: { value: valueForPosition(position) } });
    }
}

beforeEach(() => {
    background.reset();
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('xc:licenseAcceptedAt', '2026-01-01T00:00:00.000Z');
    localStorage.setItem('xc:licenseAcceptedVersion', '2');
    localStorage.setItem('xc:onboardingExplainerSeenAt', '2026-01-01T00:00:00.000Z');
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('web create-wallet flow', () => {
    it('resumes create after a demo wipe instead of returning to Welcome', async () => {
        localStorage.setItem('xc:postDemoOnboardingStep', 'create');

        render(<App />);

        expect(await screen.findByRole('heading', { name: 'Create a New Wallet' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'XChain Wallet' })).not.toBeInTheDocument();
    });

    it('enters Home with its skeleton before post-create data loads finish', async () => {
        render(<App />);

        expect(await screen.findByRole('heading', { name: 'XChain Wallet', hidden: true })).toHaveClass('sr-only');
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        expect(await screen.findByRole('heading', { name: 'Create a New Wallet' })).toBeInTheDocument();
        const password = screen.getByLabelText(/^Password/);
        const confirm = screen.getByLabelText('Confirm password');
        await waitFor(() => expect(password).toHaveFocus());
        // G22: Next is always enabled; a press with empty fields is refused by name.
        expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

        fireEvent.change(password, { target: { value: 'short' } });
        fireEvent.change(confirm, { target: { value: 'short' } });
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));
        // In the form's error notice and under the Password field.
        expect(await screen.findAllByText('Password must be at least 8 characters.')).toHaveLength(2);
        expect(screen.queryByRole('heading', { name: 'Write Down Your Recovery Phrase' })).toBeNull();

        fireEvent.change(password, { target: { value: 'correct horse battery staple' } });
        fireEvent.change(confirm, { target: { value: 'correct horse battery staple' } });
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));

        const recoveryHeading = await screen.findByRole('heading', { name: 'Write Down Your Recovery Phrase' });
        await waitFor(() => expect(recoveryHeading).toHaveFocus());
        expect(screen.queryByRole('list', { name: 'Recovery phrase' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
        expect(within(await screen.findByRole('list', { name: 'Recovery phrase' })).getAllByRole('listitem')).toHaveLength(12);
        const verifyButton = screen.getByRole('button', { name: 'Verify Recovery Phrase' });
        // G130: enabled before the box is ticked; the tap answers on the checkbox.
        expect(verifyButton).toBeEnabled();

        fireEvent.click(screen.getByRole('checkbox', { name: /saved my recovery phrase/ }));
        fireEvent.click(verifyButton);

        expect(await screen.findByRole('heading', { name: 'Verify Your Recovery Phrase' })).toBeInTheDocument();
        const quizInputs = screen.getAllByLabelText(/^Word \d+$/);
        await waitFor(() => expect(quizInputs[0]).toHaveFocus());
        fireEvent.click(screen.getByRole('button', { name: 'Create Wallet' }));
        expect((await screen.findAllByText('Fill in every word.')).length).toBeGreaterThan(0);
        expect(background.importMnemonic).not.toHaveBeenCalled();

        answerQuiz(() => 'wrong');
        fireEvent.click(screen.getByRole('button', { name: 'Create Wallet' }));
        expect((await screen.findAllByText(/doesn't match/)).length).toBeGreaterThan(0);
        expect(background.importMnemonic).not.toHaveBeenCalled();

        const words = PHRASE.split(' ');
        answerQuiz((position) => words[position - 1]);
        fireEvent.click(screen.getByRole('button', { name: 'Create Wallet' }));

        const donationHeading = await screen.findByRole('heading', { name: 'Automatic Donations' });
        await waitFor(() => expect(donationHeading).toHaveFocus());
        expect(background.importMnemonic).toHaveBeenCalledTimes(1);
        expect(background.importMnemonic).toHaveBeenCalledWith(expect.objectContaining({
            password: 'correct horse battery staple',
            mnemonic: PHRASE,
            name: 'Main Wallet',
            origin: 'created',
        }));
        expect(background.getSessionStatus).toHaveBeenCalledTimes(1);
        background.getSessionStatus.mockImplementation(() => new Promise(() => {}));
        background.getAddressesByChain.mockImplementation(() => new Promise(() => {}));
        background.getWalletBalances.mockImplementation(() => new Promise(() => {}));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        // Home renders at once with its balance skeleton; query the heading afresh
        // rather than holding one from an earlier mount.
        await waitFor(
            () => expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument(),
            { timeout: 10_000 },
        );
        expect(screen.getByRole('status', { name: 'Loading balances' })).toHaveAttribute('aria-busy', 'true');
        await waitFor(() => expect(background.getWalletBalances).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(background.getAddressesByChain).toHaveBeenCalled());
        expect(background.getSessionStatus).toHaveBeenCalledTimes(1);
    });
});
