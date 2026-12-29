// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';

vi.mock('../../../packages/core/src/shared/components/ToastHost.jsx', () => ({
    useToast: () => ({ showToast: () => {}, dismissToast: () => {}, clearToasts: () => {} }),
}));

vi.mock('qrcode', () => ({
    default: { toDataURL: vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo=') },
}));

const { Receive } = await import('../../../packages/core/src/shared/routes/Receive.jsx');

const BTC = 'bitcoin-regtest';
const DOGE = 'dogecoin-regtest';
const BTC_ADDRESS = {
    id: 'btc-1',
    address: 'bcrt1qreceivebitcoin',
    addressType: 'p2wpkh',
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'hd',
};
const DOGE_ADDRESS = {
    id: 'doge-1',
    address: 'nReceiveDogecoinAddress',
    addressType: 'p2pkh',
    derivationPath: "m/44'/1'/0'/0/0",
    source: 'hd',
};
const SETTINGS = {
    schemaVersion: 1,
    activeNetwork: 'regtest',
    fees: {
        [BTC]: { strategy: 'normal' },
        'litecoin-regtest': { strategy: 'normal' },
        [DOGE]: { strategy: 'normal' },
    },
};

function mountReceive(initialAddresses = { [BTC]: [BTC_ADDRESS] }) {
    let addresses = initialAddresses;
    const base = {
        getSettings: vi.fn().mockResolvedValue(SETTINGS),
        updateSettings: vi.fn().mockResolvedValue({}),
        getAddressesByChain: vi.fn(async () => addresses),
        getNewestAddress: vi.fn(async (_walletId, chainId) => addresses[chainId]?.at(-1) || null),
        getWalletBalances: vi.fn(async (_walletId, _accountId, chainId) => ({ [chainId]: [] })),
        generateReceiveAddress: vi.fn(async ({ chainId }) => {
            const generated = chainId === DOGE ? DOGE_ADDRESS : BTC_ADDRESS;
            addresses = { ...addresses, [chainId]: [...(addresses[chainId] || []), generated] };
            return generated;
        }),
        listWallets: vi.fn().mockResolvedValue([]),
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
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Receive walletId="wallet-1" accountId="account-1" />
        </MessagingProvider>,
    );
    return messaging;
}

async function chooseDogecoinInAddAddresses() {
    fireEvent.click(await screen.findByRole('button', { name: 'Coin: Bitcoin' }));
    fireEvent.click(await screen.findByText('Dogecoin'));
    expect(screen.getByRole('button', { name: 'Coin: Dogecoin' })).toBeInTheDocument();
}

afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('Receive chain selection', () => {
    it('moves directly to an existing address chosen through Asset', async () => {
        const messaging = mountReceive({ [BTC]: [BTC_ADDRESS], [DOGE]: [DOGE_ADDRESS] });
        expect(await screen.findByDisplayValue(BTC_ADDRESS.address)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /^Asset: BTC on Bitcoin/ }));
        fireEvent.click(await screen.findByRole('button', { name: /^Select Dogecoin\b/ }));

        expect(await screen.findByDisplayValue(DOGE_ADDRESS.address)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Asset: DOGE on Dogecoin/ })).toBeInTheDocument();
        expect(messaging.updateSettings).toHaveBeenCalledWith({ lastUsedChain: { regtest: DOGE } });
    });

    it('offers every active coin at zero balance and creates its first receive address', async () => {
        const messaging = mountReceive();
        expect(await screen.findByDisplayValue(BTC_ADDRESS.address)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /^Asset: BTC on Bitcoin/ }));
        fireEvent.click(await screen.findByRole('button', { name: /^Select Dogecoin\b/ }));

        expect(await screen.findByRole('button', { name: 'Coin: Dogecoin' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Add Address' }));

        expect(await screen.findByDisplayValue(DOGE_ADDRESS.address)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Asset: DOGE on Dogecoin/ })).toBeInTheDocument();
        expect(messaging.updateSettings).toHaveBeenCalledWith({ lastUsedChain: { regtest: DOGE } });
    });

    it('shows the newest address on the coin chosen in Add Addresses', async () => {
        const messaging = mountReceive();
        expect(await screen.findByDisplayValue(BTC_ADDRESS.address)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Generate new address/ }));
        await chooseDogecoinInAddAddresses();
        fireEvent.click(screen.getByRole('button', { name: 'Add Address' }));

        expect(await screen.findByDisplayValue(DOGE_ADDRESS.address)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Asset: DOGE on Dogecoin/ })).toBeInTheDocument();
        await waitFor(() => expect(messaging.updateSettings)
            .toHaveBeenCalledWith({ lastUsedChain: { regtest: DOGE } }));
    });
});
