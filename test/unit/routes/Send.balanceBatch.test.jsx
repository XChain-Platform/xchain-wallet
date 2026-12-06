// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import {
    publishWalletModes,
    resetWalletModes,
} from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN_ID = 'bitcoin-mainnet';
const FROM = 'bc1qsendersendersendersendersendersendersa';
const SOURCE_BALANCES = {
    native: { tick: 'BTC', quantity: '0', divisibility: 8 },
    tokens: [],
};
const FUNDED_BALANCES = {
    native: { tick: 'BTC', quantity: '100000000', divisibility: 8 },
    tokens: [{ tick: 'XCP', quantity: '500000000', divisibility: 8 }],
};

function addressesOf(count) {
    return Array.from({ length: count }, (_, index) => ({
        id: `address-${index}`,
        address: index === 0 ? FROM : `bc1qbalancebatchrow${String(index).padStart(4, '0')}`,
        publicKey: `02${String(index).padStart(64, '0')}`,
        derivationPath: `m/84'/0'/0'/0/${index}`,
        source: 'hd',
    }));
}

function requestCounter() {
    const sdk = {
        postBalances: vi.fn(async () => ({})),
        getTokenBalances: vi.fn(async () => ({})),
        getNativeBalance: vi.fn(async () => ({})),
    };
    return {
        sdk,
        count: () => sdk.postBalances.mock.calls.length
            + sdk.getTokenBalances.mock.calls.length
            + sdk.getNativeBalance.mock.calls.length,
    };
}

async function legacyRequestCount(addresses) {
    const counter = requestCounter();
    await counter.sdk.postBalances(addresses.map((row) => row.address));
    await Promise.all(addresses.flatMap((row) => [
        counter.sdk.getTokenBalances(row.address),
        counter.sdk.getNativeBalance(row.address),
    ]));
    return counter.count();
}

async function mountBatchedSend(addressCount, tick = 'XCP') {
    const addresses = addressesOf(addressCount);
    const counter = requestCounter();
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN_ID]: addresses }),
        getActiveAddresses: vi.fn().mockResolvedValue({
            [CHAIN_ID]: { id: addresses[0].id, address: addresses[0].address },
        }),
        getWalletBalances: vi.fn(async () => {
            await counter.sdk.postBalances(addresses.map((row) => row.address));
            return {
                [CHAIN_ID]: addresses.map((row, index) => ({
                    address: row.address,
                    balances: index === 0 ? SOURCE_BALANCES : FUNDED_BALANCES,
                    error: null,
                })),
            };
        }),
        getAddressBalances: vi.fn(async (_chainId, address) => {
            await Promise.all([
                counter.sdk.getTokenBalances(address),
                counter.sdk.getNativeBalance(address),
            ]);
            return SOURCE_BALANCES;
        }),
        getSettings: vi.fn().mockResolvedValue({
            activeNetwork: 'mainnet',
            grace: { testSendThresholdSats: 0 },
        }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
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

    publishWalletModes({
        wallets: [{ id: 'wallet', walletMode: 'full' }],
        activeWalletId: 'wallet',
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Send
                walletId="wallet"
                onBack={() => {}}
                prefill={{ chainId: CHAIN_ID, tick }}
            />
        </MessagingProvider>,
    );
    await screen.findByText(`0 ${tick} available`);
    return { addresses, counter, messaging };
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    localStorage.clear();
});

describe('Send balance batching', () => {
    it.each([2, 12])('keeps the other-address warning request count constant for %i rows', async (addressCount) => {
        const { addresses, counter, messaging } = await mountBatchedSend(addressCount);

        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalledTimes(2));
        expect(await legacyRequestCount(addresses)).toBe((2 * addressCount) + 1);
        expect(counter.count()).toBe(4);
        expect(counter.sdk.postBalances).toHaveBeenCalledTimes(2);
        expect(counter.sdk.postBalances).toHaveBeenNthCalledWith(
            1, addresses.map((row) => row.address),
        );
        expect(counter.sdk.postBalances).toHaveBeenNthCalledWith(
            2, addresses.map((row) => row.address),
        );
        expect(messaging.getAddressBalances).toHaveBeenCalledOnce();
        expect(messaging.getAddressBalances).toHaveBeenCalledWith(CHAIN_ID, FROM);
        expect(messaging.getWalletBalances).toHaveBeenNthCalledWith(1, 'wallet', undefined);
        expect(messaging.getWalletBalances).toHaveBeenNthCalledWith(
            2, 'wallet', undefined, CHAIN_ID,
        );
    });

    it('uses spend-aware address balances for a native other-address warning', async () => {
        const { addresses, counter, messaging } = await mountBatchedSend(2, 'BTC');

        expect(await screen.findByText(/This wallet has no funds to send yet/)).toBeInTheDocument();
        expect(screen.queryByText(/pick the address that holds it/i)).toBeNull();
        expect(messaging.getWalletBalances).toHaveBeenCalledOnce();
        expect(messaging.getAddressBalances).toHaveBeenCalledTimes(addresses.length);
        expect(messaging.getAddressBalances).toHaveBeenNthCalledWith(1, CHAIN_ID, FROM);
        expect(messaging.getAddressBalances).toHaveBeenNthCalledWith(
            2, CHAIN_ID, addresses[1].address,
        );
        expect(counter.sdk.postBalances).toHaveBeenCalledOnce();
    });
});
