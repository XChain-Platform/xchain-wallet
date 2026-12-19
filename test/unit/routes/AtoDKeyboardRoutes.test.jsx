// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '../../helpers/userEvent.js';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { AccountPicker } from '../../../packages/core/src/shared/routes/AccountPicker.jsx';
import { ActionsMenu } from '../../../packages/core/src/shared/routes/ActionsMenu.jsx';
import { AddAccountForm } from '../../../packages/core/src/shared/routes/AddAccountForm.jsx';
import { AddAddressModal } from '../../../packages/core/src/shared/routes/AddAddressModal.jsx';

vi.mock('../../../packages/core/src/shared/routes/SignerSelectForm.jsx', () => ({
    SignerSelectForm: () => null,
}));

const REGTEST_SETTINGS = {
    schemaVersion: 1,
    activeNetwork: 'regtest',
    walletMode: 'full',
    fees: {
        'bitcoin-regtest': { strategy: 'normal' },
        'litecoin-regtest': { strategy: 'normal' },
        'dogecoin-regtest': { strategy: 'normal' },
    },
};

function withMessaging(child, messaging) {
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            {child}
        </MessagingProvider>,
    );
}

describe('A-D route keyboard flows', () => {
    it('reaches and activates every AccountPicker action in logical tab order', async () => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        const onSwitch = vi.fn();
        const onAddAccount = vi.fn();
        const onRenameAccount = vi.fn();
        const accounts = [
            { id: 'a1', index: 0, name: 'Savings' },
            { id: 'a2', index: 1, name: 'Spending' },
        ];
        withMessaging(
            <AccountPicker
                walletId="w1"
                activeAccountId="a1"
                onBack={onBack}
                onSwitch={onSwitch}
                onAddAccount={onAddAccount}
                onRenameAccount={onRenameAccount}
            />,
            { listAccounts: vi.fn().mockResolvedValue(accounts) },
        );

        const savings = (await screen.findByText('Savings')).closest('button');
        const spending = screen.getByText('Spending').closest('button');
        // My Accounts: Back, the filter button and the plus on the title bar,
        // then one row per account (a row switches to it; renaming lives on the
        // account's page).
        const filter = screen.getByRole('button', { name: 'Filter accounts' });
        const stops = [
            screen.getByRole('button', { name: 'Back to previous screen' }),
            filter,
            screen.getByRole('button', { name: 'Add Account' }),
            savings,
            spending,
        ];

        for (const stop of stops) {
            await user.tab();
            expect(stop).toHaveFocus();
            // The filter opens its own popover; its keyboard flow is covered elsewhere.
            if (stop !== filter) await user.keyboard('{Enter}');
        }

        // Back is pressed once, and switching to the other account returns once more.
        expect(onBack).toHaveBeenCalledTimes(2);
        // The active account's row does nothing; the other switches.
        expect(onSwitch).toHaveBeenCalledOnce();
        expect(onSwitch).toHaveBeenCalledWith('a2');
        expect(onRenameAccount).not.toHaveBeenCalled();
        expect(onAddAccount).toHaveBeenCalledOnce();
    });

    it('reaches enabled and explained-disabled ActionsMenu entries by keyboard', async () => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        const firstAction = vi.fn();
        const unavailableAction = vi.fn();
        const secondAction = vi.fn();
        withMessaging(
            <ActionsMenu
                onBack={onBack}
                entries={[
                    { id: 'first', label: 'First action', onSelect: firstAction },
                    {
                        id: 'unavailable',
                        label: 'Unavailable action',
                        disabled: true,
                        disabledReason: 'Connect a signer.',
                        onSelect: unavailableAction,
                    },
                    { id: 'second', label: 'Second action', onSelect: secondAction },
                ]}
            />,
            { getSettings: vi.fn().mockResolvedValue(REGTEST_SETTINGS) },
        );

        const stops = [
            screen.getByRole('button', { name: 'Back to previous screen' }),
            screen.getByRole('button', { name: 'First action' }),
            screen.getByRole('button', { name: /Unavailable action/ }),
            screen.getByRole('button', { name: 'Second action' }),
        ];
        for (const stop of stops) {
            await user.tab();
            expect(stop).toHaveFocus();
            await user.keyboard('{Enter}');
        }

        expect(onBack).toHaveBeenCalledOnce();
        expect(firstAction).toHaveBeenCalledOnce();
        expect(unavailableAction).not.toHaveBeenCalled();
        expect(secondAction).toHaveBeenCalledOnce();
    });

    it('keeps AddAccountForm navigation and submission keyboard-only', async () => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        const onCreated = vi.fn();
        const account = { id: 'a2', index: 1, name: 'Trading' };
        const messaging = {
            listAccounts: vi.fn().mockResolvedValue([]),
            createAccount: vi.fn().mockResolvedValue({ account }),
        };
        withMessaging(
            <AddAccountForm walletId="w1" onBack={onBack} onCreated={onCreated} />,
            messaging,
        );

        const name = screen.getByLabelText('Account name');
        await waitFor(() => expect(name).toHaveValue('Account 1'));
        await waitFor(() => expect(name).toHaveFocus());

        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'About Account name' })).toHaveFocus();
        // One flat form now: no section header between the help tip and Back.
        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'Back to previous screen' })).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(onBack).toHaveBeenCalledOnce();

        await user.tab();
        expect(screen.getByRole('button', { name: 'About Account name' })).toHaveFocus();
        await user.tab();
        expect(name).toHaveFocus();
        await user.clear(name);
        await user.type(name, 'Trading');
        // The Look section's controls come before the action; keep tabbing until it is reached.
        const action = screen.getByRole('button', { name: 'Add Account' });
        for (let i = 0; i < 20 && document.activeElement !== action; i += 1) await user.tab();
        expect(action).toHaveFocus();
        await user.keyboard('{Enter}');

        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(account));
        expect(messaging.createAccount).toHaveBeenCalledWith({
            walletId: 'w1',
            name: 'Trading',
            signerId: undefined,
        });
    });

    it('operates AddAddressModal fields by keyboard and closes its picker with Escape', async () => {
        const user = userEvent.setup();
        const onClose = vi.fn();
        const onGenerated = vi.fn();
        const generateDispenserAddress = vi.fn().mockResolvedValue({ address: 'rltc1qexample' });
        withMessaging(
            <AddAddressModal
                walletId="w1"
                accountId="a1"
                chainIds={[]}
                onClose={onClose}
                onGenerated={onGenerated}
            />,
            {
                getSettings: vi.fn().mockResolvedValue(REGTEST_SETTINGS),
                listWallets: vi.fn().mockResolvedValue([{ id: 'w1', format: 'bip39' }]),
                generateReceiveAddress: vi.fn(),
                generateDispenserAddress,
            },
        );

        const coin = await screen.findByRole('button', { name: /^Coin: Bitcoin/ });
        await user.tab();
        const back = screen.getByRole('button', { name: 'Back to previous screen' });
        expect(back).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(onClose).toHaveBeenCalledOnce();

        // The Coin label's help tip comes before the field.
        await user.tab();
        expect(screen.getByRole('button', { name: 'About Coin' })).toHaveFocus();
        await user.tab();
        expect(coin).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(screen.getByRole('dialog', { name: 'Coin' })).toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog', { name: 'Coin' })).toBeNull();
        expect(coin).toHaveFocus();

        await user.keyboard('{Enter}');
        const picker = screen.getByRole('dialog', { name: 'Coin' });
        await user.tab();
        expect(within(picker).getByRole('button', { name: 'Back to previous screen' })).toHaveFocus();
        await user.tab();
        expect(screen.getByRole('button', { name: /^Select Bitcoin/ })).toHaveFocus();
        await user.tab();
        expect(screen.getByRole('button', { name: /^Select Litecoin/ })).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(coin).toHaveAccessibleName(/^Coin: Litecoin/);

        // Each label's '?' help tip comes before its field (ruling 2026-11-13).
        await user.tab();
        expect(screen.getByRole('button', { name: 'About Type' })).toHaveFocus();
        await user.tab();
        const type = screen.getByLabelText('Type');
        expect(type).toHaveFocus();
        // The themed dropdown: Arrow Down opens the list on the current
        // option, Arrow Down moves to the next one and Enter picks it.
        const typeBefore = type.value;
        await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
        expect(type).toHaveFocus();
        expect(type.value).not.toBe(typeBefore);

        await user.tab();
        expect(screen.getByRole('button', { name: 'About Purpose' })).toHaveFocus();
        await user.tab();
        const purpose = screen.getByLabelText('Purpose');
        expect(purpose).toHaveFocus();
        await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
        expect(purpose).toHaveValue('dispenser');
        expect(purpose).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'About Number of addresses' })).toHaveFocus();
        await user.tab();
        const count = screen.getByLabelText('Number of addresses');
        expect(count).toHaveFocus();
        await user.clear(count);
        await user.type(count, '2');

        await user.tab();
        expect(screen.getByRole('button', { name: 'About Address index' })).toHaveFocus();

        await user.tab();
        expect(screen.getByTestId('add-address-index')).toHaveFocus();

        await user.tab();
        expect(screen.getByRole('button', { name: 'Add 2 Addresses' })).toHaveFocus();
        await user.keyboard('{Enter}');

        await waitFor(() => expect(generateDispenserAddress).toHaveBeenCalledTimes(2));
        expect(generateDispenserAddress.mock.calls[0][0]).toMatchObject({
            walletId: 'w1',
            accountId: 'a1',
            chainId: 'litecoin-regtest',
        });
        expect(onGenerated).toHaveBeenCalledWith(2, null);
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});
