// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const WORDS = PHRASE.split(' ');
const CHAIN = 'migration-test-chain';
const LEGACY_ADDRESS = {
    id: 'legacy-address-id',
    address: 'legacy-address',
    derivationPath: "m/0'/0/0",
    source: 'hd',
};
const NEW_ADDRESS = {
    id: 'new-address-id',
    address: 'new-address',
    derivationPath: "m/44'/0'/0'/0/0",
    source: 'hd',
};

const generated = vi.hoisted(() => ({ phrase: vi.fn() }));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        crypto: {
            ...actual.crypto,
            generateBip39Mnemonic: () => {
                generated.phrase();
                return PHRASE;
            },
        },
    };
});

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { MigrateToBip39 } from '../../../packages/core/src/shared/routes/MigrateToBip39.jsx';
import { getBackupVerifiedAt } from '../../../packages/core/src/flows/backupReminder.js';
import buttonStyles from '../../../packages/core/src/ui/Button.module.css';

afterEach(() => {
    cleanup();
    localStorage.clear();
    generated.phrase.mockClear();
});

function makeMessaging(overrides = {}) {
    return {
        getAddressesByChain: vi.fn(async (walletId) => (
            walletId === 'wallet-old'
                ? { [CHAIN]: [LEGACY_ADDRESS] }
                : { [CHAIN]: [NEW_ADDRESS] }
        )),
        verifyVaultPassword: vi.fn().mockResolvedValue({ ok: true }),
        addImportedWallet: vi.fn().mockResolvedValue({ walletId: 'wallet-new' }),
        ...overrides,
    };
}

function renderMigration(messaging = makeMessaging()) {
    const onBack = vi.fn();
    const onMigrated = vi.fn();
    const onSweepChain = vi.fn();
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <MigrateToBip39
                legacyWalletId="wallet-old"
                onBack={onBack}
                onMigrated={onMigrated}
                onSweepChain={onSweepChain}
            />
        </MessagingProvider>,
    );
    expectOnlyPageTitle('Upgrade Wallet');
    // Upgrade lands on its first real step: no intro page with a Continue
    // button, and what the upgrade does is that step's one notice.
    expect(screen.getByText('Step 1 of 3: Set up the new wallet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    const why = screen.getByText(/The upgrade makes a new wallet/).closest('[data-tone]');
    expect(why).not.toBeNull();
    expect(why).toHaveAttribute('data-tone', 'info');
    expect(why).toHaveAttribute('role', 'note');
    // Exactly one notice: no card of lines and no second sweeps block.
    expect(document.querySelectorAll('[data-tone]')).toHaveLength(1);
    expect(document.querySelector('[data-warning-line]')).toBeNull();
    expect(screen.queryByText(/Sweeps move/)).toBeNull();
    expect(screen.queryByText(/This password encrypts only/)).toBeNull();
    // The upgrade is a choice, and it asks for no second password.
    expect(why.textContent).toMatch(/This upgrade is optional\. The wallet you imported keeps working without it\./);
    expect(why.textContent).toMatch(/uses the wallet password you already use on this device/);
    expect(screen.getByLabelText('Vault password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.queryByLabelText(/confirm/i)).toBeNull();
    // Plain words: the old wallet, the new wallet and the recovery phrase.
    expect(why.textContent).toMatch(/new wallet/);
    expect(why.textContent).toMatch(/recovery phrase/);
    expect(why.textContent).toMatch(/old wallet/);
    expect(why.textContent).toMatch(/tokens/);
    expect(why.textContent).not.toMatch(/BIP39|Counterwallet|sweep|legacy/i);
    expect(document.body.textContent).not.toMatch(/\bBIP39\b/i);
    expectOnlySuccessAction('Generate Recovery Phrase');
    expect(screen.queryByRole('button', { name: 'Not Now' })).toBeNull();
    return { messaging, onBack, onMigrated, onSweepChain };
}

function expectOnlyPageTitle(name) {
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
}

function expectOnlySuccessAction(name) {
    const action = screen.getByRole('button', { name });
    expect(action).toHaveClass(buttonStyles.success);
    expect(action.querySelector('svg')).not.toBeNull();
    expect(document.querySelectorAll(`.${buttonStyles.success}`)).toHaveLength(1);
}

function expectNoBodyBackAction() {
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to phrase' })).toBeNull();
}

function expectFieldHelp(label, copy) {
    const trigger = screen.getByRole('button', { name: `About ${label}` });
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent(copy);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
}

async function reachBackup(context, { name } = {}) {
    expectOnlySuccessAction('Generate Recovery Phrase');
    if (name !== undefined) fireEvent.change(screen.getByLabelText('New wallet name'), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('Vault password'), {
        target: { value: 'password1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));

    expect(await screen.findByText('Step 2 of 3: Write down the phrase')).toBeTruthy();
    expectOnlyPageTitle('Upgrade Wallet');
    expect(screen.queryByRole('list', { name: 'Recovery phrase' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
    const phrase = screen.getByRole('list', { name: 'Recovery phrase' });
    expect(within(phrase).getAllByRole('listitem')).toHaveLength(12);
    expect(within(phrase).getByText('about')).toBeTruthy();
    expectOnlySuccessAction('Verify Recovery Phrase');
    expectNoBodyBackAction();
    expect(context.messaging.addImportedWallet).not.toHaveBeenCalled();
    expect(context.messaging.getAddressesByChain).not.toHaveBeenCalled();
}

async function reachVerify(context, options) {
    await reachBackup(context, options);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
    expect(await screen.findByText('Step 3 of 3: Check your copy')).toBeTruthy();
    expectOnlyPageTitle('Upgrade Wallet');
    expectOnlySuccessAction('Create New Wallet');
    expect(document.body.textContent).not.toMatch(/\bBIP39\b/i);
    expectNoBodyBackAction();
}

function answerQuiz({ wrongFirst = false } = {}) {
    const inputs = screen.getAllByLabelText(/^Word \d+$/);
    inputs.forEach((input, index) => {
        const position = Number(input.labels[0].textContent.match(/\d+/)[0]);
        fireEvent.change(input, {
            target: { value: wrongFirst && index === 0 ? 'wrong' : WORDS[position - 1] },
        });
    });
}

describe('MigrateToBip39 safety and completion', () => {
    it('uses field tips, a name counter, and header-only back navigation', async () => {
        const context = renderMigration();
        expectOnlySuccessAction('Generate Recovery Phrase');

        const nameInput = screen.getByLabelText('New wallet name');
        expect(nameInput).toHaveAttribute('maxLength', '64');
        expect(screen.getByText(`${nameInput.value.length} / 64`)).toBeTruthy();
        expectFieldHelp('New wallet name', 'Names the new wallet in wallet lists on this device.');
        expectFieldHelp('Vault password', 'Use your existing wallet password, the one you already use on this device.');

        fireEvent.change(screen.getByLabelText('Vault password'), { target: { value: 'password1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        expect(await screen.findByText('Step 2 of 3: Write down the phrase')).toBeTruthy();
        // The confirm step waits until the phrase has been revealed.
        expect(screen.queryByRole('button', { name: 'Verify Recovery Phrase' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
        expectOnlySuccessAction('Verify Recovery Phrase');
        expectNoBodyBackAction();

        fireEvent.click(screen.getByRole('checkbox'));
        fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
        expect(await screen.findByText('Step 3 of 3: Check your copy')).toBeTruthy();
        expectOnlySuccessAction('Create New Wallet');
        expectNoBodyBackAction();
        for (const input of screen.getAllByLabelText(/^Word \d+$/)) {
            const label = input.labels[0].textContent;
            expectFieldHelp(label, `Type ${label.toLowerCase()} of the new recovery phrase you just wrote down.`);
        }

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(await screen.findByText('Step 2 of 3: Write down the phrase')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
        expectOnlySuccessAction('Verify Recovery Phrase');
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(await screen.findByText('Step 1 of 3: Set up the new wallet')).toBeTruthy();
        expectOnlySuccessAction('Generate Recovery Phrase');
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(context.onBack).toHaveBeenCalledTimes(1);
    });

    it('refuses a wrong password on step 1, before any phrase is made', async () => {
        const wrong = Object.assign(new Error('Invalid password'), { name: 'InvalidPasswordError' });
        const messaging = makeMessaging({
            verifyVaultPassword: vi.fn(async ({ password }) => {
                if (password !== 'password1') throw wrong;
                return { ok: true };
            }),
        });
        const context = renderMigration(messaging);
        const field = screen.getByLabelText('Vault password');
        fireEvent.change(field, { target: { value: 'another-password' } });
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('Incorrect password.');
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByText('Step 1 of 3: Set up the new wallet')).toBeTruthy();
        expect(generated.phrase).not.toHaveBeenCalled();
        expect(messaging.addImportedWallet).not.toHaveBeenCalled();

        await reachBackup(context);
        expect(generated.phrase).toHaveBeenCalledTimes(1);
    });

    it('asks for the password when it is blank and checks nothing', async () => {
        const { messaging } = renderMigration();
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('Enter your vault password.');
        expect(messaging.verifyVaultPassword).not.toHaveBeenCalled();
        expect(generated.phrase).not.toHaveBeenCalled();
    });

    it('keeps step 1 with a retry message when the password check itself fails', async () => {
        renderMigration(makeMessaging({
            verifyVaultPassword: vi.fn().mockRejectedValue(new Error('wallet.verifyVaultPassword: vault password verification is unavailable')),
        }));
        fireEvent.change(screen.getByLabelText('Vault password'), { target: { value: 'password1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent("Couldn't check your password. Try again.");
        expect(document.body.textContent).not.toMatch(/verifyVaultPassword/);
        expect(generated.phrase).not.toHaveBeenCalled();
    });

    it('checks once for a double submit and saves with the password it checked', async () => {
        let release;
        const messaging = makeMessaging({
            verifyVaultPassword: vi.fn(() => new Promise((resolve) => { release = resolve; })),
        });
        renderMigration(messaging);
        const field = screen.getByLabelText('Vault password');
        fireEvent.change(field, { target: { value: 'password1' } });
        const form = field.closest('form');
        await act(async () => {
            fireEvent.submit(form);
            fireEvent.submit(form);
        });
        await waitFor(() => expect(messaging.verifyVaultPassword).toHaveBeenCalledTimes(1));
        fireEvent.change(field, { target: { value: 'typed-later' } });
        await act(async () => release({ ok: true }));

        expect(await screen.findByText('Step 2 of 3: Write down the phrase')).toBeTruthy();
        expect(generated.phrase).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(await screen.findByLabelText('Vault password')).toHaveValue('password1');
    });

    it('explains the unchecked backup confirmation and creates nothing', async () => {
        const context = renderMigration();
        await reachBackup(context);
        const confirmation = screen.getByRole('checkbox');
        const verify = screen.getByRole('button', { name: 'Verify Recovery Phrase' });

        expect(verify).toBeEnabled();
        fireEvent.click(verify);

        expect(context.messaging.addImportedWallet).not.toHaveBeenCalled();
        expect(screen.getByText('Step 2 of 3: Write down the phrase')).toBeTruthy();
        expect(confirmation).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getAllByText('Confirm that you wrote down the recovery phrase.').length).toBeGreaterThan(0);

        fireEvent.click(confirmation);
        expect(confirmation).not.toHaveAttribute('aria-invalid', 'true');
    });

    it('names the new wallet by its default when the name field is cleared or blank', async () => {
        const context = renderMigration();
        await reachVerify(context, { name: '   ' });
        answerQuiz();
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        await waitFor(() => expect(context.messaging.addImportedWallet).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'XChain Recovery Wallet' }),
        ));
    });

    it('saves one wallet when the verify form is submitted twice in one event turn', async () => {
        const context = renderMigration(makeMessaging({
            addImportedWallet: vi.fn(() => new Promise(() => {})),
        }));
        await reachVerify(context);
        answerQuiz();
        const form = screen.getByRole('button', { name: 'Create New Wallet' }).closest('form');
        await act(async () => {
            fireEvent.submit(form);
            fireEvent.submit(form);
        });

        await waitFor(() => expect(context.messaging.addImportedWallet).toHaveBeenCalledTimes(1));
    });

    it('trims the typed name before saving', async () => {
        const context = renderMigration();
        await reachVerify(context, { name: '  Cold storage  ' });
        answerQuiz();
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        await waitFor(() => expect(context.messaging.addImportedWallet).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Cold storage' }),
        ));
    });


    it('shows and verifies the phrase before saving or reading the legacy wallet', async () => {
        let resolveCreate;
        const messaging = makeMessaging({
            addImportedWallet: vi.fn(() => new Promise((resolve) => { resolveCreate = resolve; })),
        });
        const context = renderMigration(messaging);
        await reachVerify(context);
        expect(getBackupVerifiedAt('wallet-new')).toBeNull();

        answerQuiz();
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        expect(await screen.findByText('Creating the new wallet')).toBeTruthy();
        expectOnlyPageTitle('Upgrade Wallet');
        expect(screen.getByRole('button', { name: 'Back to previous screen' })).toBeDisabled();
        expect(messaging.getAddressesByChain).not.toHaveBeenCalled();
        expect(context.onSweepChain).not.toHaveBeenCalled();
        await waitFor(() => expect(messaging.addImportedWallet).toHaveBeenCalledWith({
            password: 'password1',
            mnemonic: PHRASE,
            name: 'XChain Recovery Wallet',
            origin: 'created',
        }));

        await act(async () => resolveCreate({ walletId: 'wallet-new' }));
        expect(await screen.findByText('New wallet ready')).toBeTruthy();
        expectOnlyPageTitle('Upgrade Wallet');
        expect(document.body.textContent).not.toMatch(/regtest|testnet|Not mainnet/i);
        expect(getBackupVerifiedAt('wallet-new')).not.toBeNull();
        await waitFor(() => expect(messaging.getAddressesByChain).toHaveBeenCalledTimes(2));

        expectOnlySuccessAction('Finish');
        expect(screen.getByRole('button', { name: 'Finish' }).querySelector('svg')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Dismiss List' }).querySelector('svg')).not.toBeNull();
        for (const reviewButton of screen.getAllByRole('button', { name: 'Review Sweep' })) {
            expect(reviewButton.querySelector('svg')).not.toBeNull();
        }

        fireEvent.click(screen.getByRole('button', { name: 'Review Sweep' }));
        expect(context.onSweepChain).toHaveBeenCalledWith({
            legacyWalletId: 'wallet-old',
            newWalletId: 'wallet-new',
            chainId: CHAIN,
            fromAddress: LEGACY_ADDRESS.address,
            toAddress: NEW_ADDRESS.address,
        });
        expect(context.onMigrated).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
        expect(context.onMigrated).toHaveBeenCalledWith('wallet-new');
        expect(context.onBack).toHaveBeenCalledTimes(1);
    });

    it('opens the word quiz without the Verify click submitting it', async () => {
        const context = renderMigration();
        await reachBackup(context);
        fireEvent.click(screen.getByRole('checkbox'));
        const verify = screen.getByRole('button', { name: 'Verify Recovery Phrase' });
        const backupForm = verify.closest('form');
        // A native click runs the button's own activation after the handlers,
        // as a browser does; fireEvent.click inside act defers the re-render
        // past it. Outside act, React flushes the stage change first.
        const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
        globalThis.IS_REACT_ACT_ENVIRONMENT = false;
        try {
            verify.click();
            await new Promise((resolve) => setTimeout(resolve, 50));
        } finally {
            globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
        }
        expect(await screen.findByText('Step 3 of 3: Check your copy')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Create New Wallet' }).closest('form')).not.toBe(backupForm);
        expect(screen.queryByText('Fill in every requested word.')).toBeNull();
    });

    it('blocks a bad quiz answer and lets every pre-save step unwind safely', async () => {
        const context = renderMigration();
        await reachVerify(context);

        answerQuiz({ wrongFirst: true });
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        expect(await screen.findByText(/doesn't match your recovery phrase/)).toBeTruthy();
        expect(context.messaging.addImportedWallet).not.toHaveBeenCalled();
        expect(getBackupVerifiedAt('wallet-new')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Reveal Recovery Phrase' }));
        expect(await screen.findByRole('list', { name: 'Recovery phrase' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(await screen.findByRole('button', { name: 'Generate Recovery Phrase' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));

        expect(context.onBack).toHaveBeenCalledTimes(1);
        expect(context.messaging.addImportedWallet).not.toHaveBeenCalled();
        expect(context.messaging.getAddressesByChain).not.toHaveBeenCalled();
    });

    it('surfaces a save failure and keeps the verified phrase available for retry', async () => {
        const messaging = makeMessaging({
            addImportedWallet: vi.fn()
                .mockRejectedValueOnce(new Error('Vault is locked.'))
                .mockResolvedValueOnce({ walletId: 'wallet-new' }),
        });
        const context = renderMigration(messaging);
        await reachVerify(context);
        answerQuiz();

        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Vault is locked.');
        expect(screen.getByText('Step 3 of 3: Check your copy')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        fireEvent.click(screen.getByRole('button', { name: 'Reveal Recovery Phrase' }));
        expect(screen.getByRole('list', { name: 'Recovery phrase' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
        answerQuiz();
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        expect(await screen.findByText('New wallet ready')).toBeTruthy();
        expect(messaging.addImportedWallet).toHaveBeenCalledTimes(2);
    });

    it('replaces a developer error from the save with recovery copy', async () => {
        const messaging = makeMessaging({
            addImportedWallet: vi.fn().mockRejectedValue(new Error('wallet.addImported: password is required')),
        });
        const context = renderMigration(messaging);
        await reachVerify(context);
        answerQuiz();

        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(/Your recovery phrase is still here/);
        expect(document.body.textContent).not.toMatch(/wallet\.addImported/);
    });

    it('explains a shell that can\'t add a second wallet in plain words', async () => {
        const context = renderMigration();
        await reachVerify(context);
        answerQuiz();
        context.messaging.addImportedWallet = undefined;

        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(/isn't supported in this version of the app/);
        expect(alert.textContent).not.toMatch(/messaging\.|shell/);
    });

    it('asks the user to check the wallet list when the save returns no wallet id', async () => {
        const context = renderMigration(makeMessaging({ addImportedWallet: vi.fn().mockResolvedValue({}) }));
        await reachVerify(context);
        answerQuiz();

        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(/Check your wallet list before trying again/);
        expect(alert.textContent).not.toMatch(/walletId/);
    });

    it('reports address-loading failure and retries without recreating the wallet', async () => {
        let oldAddressAttempts = 0;
        const messaging = makeMessaging({
            getAddressesByChain: vi.fn(async (walletId) => {
                if (walletId === 'wallet-old' && oldAddressAttempts++ === 0) {
                    throw new Error('Address service unavailable.');
                }
                return walletId === 'wallet-old'
                    ? { [CHAIN]: [LEGACY_ADDRESS] }
                    : { [CHAIN]: [NEW_ADDRESS] };
            }),
        });
        const context = renderMigration(messaging);
        await reachVerify(context);
        answerQuiz();
        fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));

        expect(await screen.findByText('Some migration addresses failed to load.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        expect(await screen.findByRole('button', { name: 'Review Sweep' })).toBeTruthy();
        expect(messaging.addImportedWallet).toHaveBeenCalledTimes(1);
    });
});
