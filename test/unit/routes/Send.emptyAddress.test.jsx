// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// An address with no coin in it says so before Send, and the encoder's
// "no spendable UTXOs" refusal reads as plain words if it is reached anyway.
// On a phone the form showed "0 BTC available", no warning, and then
// "Couldn't send. no spendable UTXOs found for the funding address."

import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, cleanup, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import { humanizeError } from '../../../packages/core/src/shared/utils/humanizeError.js';
import { BUNDLED_DESCRIPTORS, defaultRegistry } from '../../../packages/core/src/registry/index.js';

const CHAIN_ID = 'bitcoin-mainnet';
const FROM = 'bc1qsendersendersendersendersendersendersa';
const ORIGINAL = BUNDLED_DESCRIPTORS.find((descriptor) => descriptor.id === CHAIN_ID);

function mount(quantity, {
    walletMode = 'full', onReceive = vi.fn(), walletBalancesError = false, multisigs = [], onSessionStarted,
    nativeTick = 'BTC',
} = {}) {
    const balances = {
        native: { tick: nativeTick, quantity, divisibility: 8 },
        tokens: [],
    };
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [CHAIN_ID]: [{ id: 'addr-1', address: FROM, publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }],
        }),
        getAddressBalances: vi.fn().mockResolvedValue(balances),
        getWalletBalances: walletBalancesError
            ? vi.fn().mockRejectedValue(new Error('offline'))
            : vi.fn().mockResolvedValue({
                [CHAIN_ID]: [{ address: FROM, balances, error: null }],
            }),
        // §20: the mode is the wallet's own, read from the safe wallet list.
        listWallets: vi.fn().mockResolvedValue([{ id: 'w', name: 'W', walletMode }]),
        getSettings: vi.fn().mockResolvedValue({ grace: { testSendThresholdSats: 0 } }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        listMultisigReceiveAddresses: vi.fn().mockResolvedValue(multisigs),
    };
    const messaging = new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop !== 'string') return undefined;
            const stub = vi.fn().mockResolvedValue(null);
            target[prop] = stub;
            return stub;
        },
    });
    render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(Send, { walletId: 'w', onBack() {}, onReceive, onSessionStarted }),
    ));
    return { messaging, onReceive };
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    defaultRegistry().applyRemoteDescriptors([ORIGINAL]);
});

describe('Send from an address holding no coin', () => {
    it('shows a Receive action instead of the form when the selected network is empty', async () => {
        const { onReceive } = mount('0');

        const heading = await screen.findByRole('heading', { name: 'Nothing to send yet' });
        // The empty state is the page's content at full width: in the page
        // body through the ListPage root alone, with no card or dashed box around it.
        const emptyState = heading.closest('[role="status"]');
        expect(emptyState.parentElement.parentElement).toBe(screen.getByRole('main'));
        expect(emptyState.closest('form')).toBeNull();
        // Every empty state is unboxed, so the plain variant has no class of its own.
        expect(emptyState.className).toMatch(/wrap/);
        expect(screen.queryByRole('group', { name: 'Send' })).toBeNull();
        expect(within(emptyState).getByText('Receive coins or tokens on this network before creating a payment.'))
            .toBeInTheDocument();
        expect(screen.queryByRole('form', { name: 'Send' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
        expect(onReceive).toHaveBeenCalledTimes(1);
    });

    it('stays quiet when the address holds coin', async () => {
        mount('100000000');
        await screen.findByText(/BTC available/, {}, { timeout: 10_000 });
        expect(screen.queryByText(/This address holds no BTC/)).toBeNull();
    });

    it('uses the native-row marker when a display override differs from its identity ticker', async () => {
        defaultRegistry().applyRemoteDescriptors([{ ...ORIGINAL, nativeTicker: 'tBTC' }]);
        mount('100000000', { nativeTick: 'BTC' });
        expect(await screen.findByRole('form', { name: 'Send' }, { timeout: 10_000 })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Nothing to send yet' })).toBeNull();
    });

    it('keeps the form available for watcher-mode unsigned PSBT creation', async () => {
        const { messaging } = mount('0', { walletMode: 'watcher' });

        expect(await screen.findByRole('form', { name: 'Send' })).toBeInTheDocument();
        expect(await screen.findByText('0 BTC available')).toBeInTheDocument();
        expect(await screen.findByText(/This wallet has no funds to send yet/)).toBeInTheDocument();
        expect(messaging.getWalletBalances).not.toHaveBeenCalled();
    });

    it('fails open when wallet-wide balances cannot be loaded', async () => {
        mount('0', { walletBalancesError: true });

        expect(await screen.findByRole('form', { name: 'Send' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Nothing to send yet' })).toBeNull();
    });

    it('lists a multisig source in the shared picker and replaces the normal body when selected', async () => {
        mount('100000000', {
            multisigs: [{
                multisigConfigId: 'config-1',
                address: 'bc1qmultisig',
                scheme: 'p2wsh-multisig',
                threshold: 2,
                cosignerCount: 3,
            }],
        });
        await screen.findByText(/BTC available/, {}, { timeout: 10_000 });

        fireEvent.click(screen.getByRole('button', { name: 'Choose source address' }));
        // The multisig rides above the address list as a row of the one
        // shared own-address picker (U60), not a separate source list.
        const sources = await screen.findByRole('list', { name: 'Picker options' });
        expect(screen.getByRole('list', { name: 'Addresses' })).toBeInTheDocument();
        fireEvent.click(within(sources).getByRole('button', { name: /Multisig 2 of 3/ }));

        expect(await screen.findByRole('form', { name: 'Send from multisig' })).toBeInTheDocument();
        expect(screen.getByText('Needs 2 of 3 signatures')).toBeInTheDocument();
    });
});

describe('humanizeError for the encoder no-UTXO refusal', () => {
    it('says the address has no coins instead of naming UTXOs', () => {
        const h = humanizeError(new Error('no spendable UTXOs found for the funding address'), 'send');
        expect(h.message).toMatch(/has no coins to spend yet/);
        expect(h.message).not.toMatch(/UTXO/);
        expect(h.cause).toBe('insufficient_funds');
    });
});
