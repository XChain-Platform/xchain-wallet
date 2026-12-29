// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ComposeMessage } from '../../../packages/core/src/shared/routes/ComposeMessage.jsx';

const DELIVERY_CHAIN = 'dogecoin-testnet';
const RECIPIENT = 'mokhM9inegFGeyHpj52nQj8fNwH6eoBxT6';
const OWNER = Object.freeze({
    id: 'owner-1',
    address: 'nZV9W3xUeABKWaKq5mPHLm6yQp5MJgBqvd',
    publicKey: '02aabbcc',
    derivationPath: "m/44'/1'/0'/0/0",
    source: 'hd',
    signerId: null,
});

async function drainMicrotasks(rounds = 12) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function messagingFor() {
    const getRecipientPubkey = vi.fn(({ chainId }) => (
        chainId === DELIVERY_CHAIN
            ? Promise.reject(Object.assign(new Error('error 400'), { status: 400 }))
            : Promise.resolve(null)
    ));
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [DELIVERY_CHAIN]: [OWNER] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [DELIVERY_CHAIN]: OWNER }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecipientPubkey,
    };
    return {
        getRecipientPubkey,
        messaging: new Proxy(target, {
            get(value, prop) {
                if (prop in value) return value[prop];
                return vi.fn().mockResolvedValue(null);
            },
        }),
    };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('ComposeMessage shared testnet recipient addresses', () => {
    it('waits for a Bitcoin or Litecoin choice before checking the recipient key', async () => {
        const { messaging, getRecipientPubkey } = messagingFor();
        await act(async () => {
            render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <ComposeMessage walletId="wallet-1" chainId={DELIVERY_CHAIN} onBack={() => {}} />
                </MessagingProvider>,
            );
            await drainMicrotasks();
        });
        await act(async () => {
            fireEvent.change(screen.getByLabelText('Address'), { target: { value: RECIPIENT } });
            vi.advanceTimersByTime(500);
            await drainMicrotasks();
        });

        expect(getRecipientPubkey).not.toHaveBeenCalled();
        expect(screen.queryByText(/error 400/i)).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: /Recipient network:/i }));
        expect(screen.getByRole('option', { name: 'Litecoin' })).toBeTruthy();
        fireEvent.click(screen.getByRole('option', { name: 'Bitcoin' }));
        await act(async () => {
            vi.advanceTimersByTime(500);
            await drainMicrotasks();
        });

        expect(getRecipientPubkey).toHaveBeenCalledWith({
            chainId: 'bitcoin-testnet',
            address: RECIPIENT,
        });
        expect(screen.getByRole('button', { name: /Recipient network: Bitcoin/i })).toBeTruthy();
        expect(screen.queryByText(/error 400/i)).toBeNull();
    });
});
