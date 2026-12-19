// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { MessagingInbox } from '../../../packages/core/src/shared/routes/MessagingInbox.jsx';

const CHAIN = 'bitcoin-mainnet';
const OWNER = { id: 'owner-1', address: 'bc1qexampleexampleexampleexampleexampleex', source: 'hd', role: 'receive' };
const SENDER = 'bc1qsenderaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01234a';
const DOGE_CHAIN = 'dogecoin-mainnet';
const OWNER_DOGE = 'D8FaQQWt8SJCiCGYYBAsUn8qhXxthiYBro';
const SENDER_BTC = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const SENDER_DOGE = 'D6hLULEGDRbk86j58t5iWmeinqM6acA16V';
const SHARED_KEY = `02${'ab'.repeat(32)}`;

afterEach(cleanup);

function mountCrossAddress(getRecipientPubkey) {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [DOGE_CHAIN]: [{ id: 'owner-doge', address: OWNER_DOGE, source: 'hd', role: 'receive' }],
        }),
        listContacts: vi.fn().mockResolvedValue([]),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getRecipientPubkey,
        getMessagingInboxSweep: vi.fn().mockResolvedValue({
            messages: [
                { txid: 't-btc', from: SENDER_BTC, to: OWNER_DOGE, timestamp: 100, method: 1, text: 'from bitcoin', chainId: DOGE_CHAIN },
                { txid: 't-doge', from: SENDER_DOGE, to: OWNER_DOGE, timestamp: 200, method: 1, text: 'from dogecoin', chainId: DOGE_CHAIN },
            ],
            addresses: [OWNER_DOGE],
            errors: [],
        }),
    };
    const messaging = new Proxy(target, {
        get: (value, prop) => (prop in value ? value[prop] : vi.fn().mockResolvedValue({ rows: [] })),
    });
    render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(MessagingInbox, { walletId: 'w', activeAccountId: 'a', onCompose() {}, onBack() {} }),
    ));
}

describe('MessagingInbox sender address', () => {
    it('shows both ends of an unsaved sender so lookalikes with equal heads differ on screen', async () => {
        const target = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [OWNER] }),
            listContacts: vi.fn().mockResolvedValue([]),
            signerReady: vi.fn().mockResolvedValue({ ready: true }),
            getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
            getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
            getMessagingInboxSweep: vi.fn().mockResolvedValue({
                messages: [{ txid: 't1', from: SENDER, to: OWNER.address, timestamp: 100, method: 0, text: 'hi', chainId: CHAIN }],
                addresses: [],
                errors: [],
            }),
        };
        const messaging = new Proxy(target, {
            get: (value, prop) => (prop in value ? value[prop] : vi.fn().mockResolvedValue({ rows: [] })),
        });
        render(React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(MessagingInbox, { walletId: 'w', activeAccountId: 'a', onCompose() {}, onBack() {} }),
        ));
        const list = await waitFor(() => screen.getByRole('list', { name: 'Conversations' }));
        expect(list.textContent).toContain(`${SENDER.slice(0, 6)}…${SENDER.slice(-6)}`);
        expect(list.textContent).not.toContain(SENDER);
    });

    it('merges addresses whose validated messaging public key is the same', async () => {
        mountCrossAddress(vi.fn().mockResolvedValue(SHARED_KEY));

        const list = await waitFor(() => screen.getByRole('list', { name: 'Conversations' }));
        await waitFor(() => expect(list.querySelectorAll('li')).toHaveLength(1));
        fireEvent.click(screen.getByText('from dogecoin'));
        expect(await screen.findByText('from bitcoin')).toBeInTheDocument();
        expect(screen.getByText('from dogecoin')).toBeInTheDocument();
    });

    it('keeps addresses separate when their validated public keys differ', async () => {
        const lookup = vi.fn().mockImplementation(({ address }) => Promise.resolve(
            address === SENDER_BTC ? SHARED_KEY : `03${'cd'.repeat(32)}`,
        ));
        mountCrossAddress(lookup);

        const list = await waitFor(() => screen.getByRole('list', { name: 'Conversations' }));
        await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(list.querySelectorAll('li')).toHaveLength(2));
    });
});
