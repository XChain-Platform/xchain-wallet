// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { registry as registryLib } from '@xchain-wallet/core';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ContactsList } from '../../../packages/core/src/shared/routes/ContactsList.jsx';

vi.mock('../../../packages/core/src/shared/components/NetworkFilterDropdown.jsx', () => ({
    NetworkFilterDropdown: ({ value, onChange }) => (
        <select aria-label="network" value={value} onChange={(event) => onChange(event.target.value)}>
            <option value="all">All networks</option>
            <option value="bitcoin">Bitcoin</option>
        </select>
    ),
}));

const UPDATED_AT = '2026-10-01T00:00:00.000Z';
const ADDRESS_A = base58check(sha256).encode(new Uint8Array([0x00, ...new Uint8Array(20).fill(3)]));
const BITCOIN_NAME = registryLib.defaultRegistry().get('bitcoin-mainnet').displayName;

function contactAt(id, name, entries) {
    return {
        id,
        name,
        notes: '',
        updatedAt: UPDATED_AT,
        entries,
    };
}

function mount() {
    const onBack = vi.fn();
    const onSend = vi.fn();
    const onSendMessage = vi.fn();
    const contacts = [
        contactAt('ada', 'Ada Lovelace', [{ chain: 'bitcoin', address: ADDRESS_A, label: '' }]),
        contactAt('grace', 'Grace Hopper', []),
    ];
    const messaging = {
        listContacts: vi.fn(async () => contacts),
        saveContact: vi.fn(),
        deleteContact: vi.fn(),
    };

    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ContactsList
                walletId="w1"
                onBack={onBack}
                onSend={onSend}
                onSendMessage={onSendMessage}
            />
        </MessagingProvider>,
    );

    return { messaging, onBack, onSend, onSendMessage };
}

function openFilter() {
    fireEvent.click(screen.getByRole('button', { name: 'Filter contacts' }));
}

afterEach(() => {
    cleanup();
    globalThis.localStorage?.clear();
});

describe('ContactsList contacts without entries', () => {
    it('lists the empty contact without inventing a network icon', async () => {
        mount();

        const ada = await screen.findByRole('button', { name: 'Ada Lovelace' });
        const grace = screen.getByRole('button', { name: 'Grace Hopper' });

        expect(within(ada).getByLabelText(BITCOIN_NAME)).toBeInTheDocument();
        expect(within(grace).queryByLabelText(BITCOIN_NAME)).toBeNull();
        expect(within(grace).queryByLabelText('Unknown network')).toBeNull();
    });

    it('finds the empty contact by name and excludes it only for a network filter', async () => {
        mount();
        await screen.findByRole('button', { name: 'Ada Lovelace' });
        openFilter();

        const search = screen.getByLabelText('Search contacts');
        fireEvent.change(search, { target: { value: 'grace' } });
        expect(screen.getByRole('button', { name: 'Grace Hopper' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ada Lovelace' })).toBeNull();

        fireEvent.change(search, { target: { value: '' } });
        const network = screen.getByRole('combobox', { name: 'network' });
        fireEvent.change(network, { target: { value: 'bitcoin' } });
        expect(screen.getByRole('button', { name: 'Ada Lovelace' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Grace Hopper' })).toBeNull();

        fireEvent.change(network, { target: { value: 'all' } });
        expect(screen.getByRole('button', { name: 'Ada Lovelace' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Grace Hopper' })).toBeInTheDocument();
    });

    it('disables address actions and still opens Edit for the empty contact', async () => {
        const { onSend, onSendMessage } = mount();
        fireEvent.click(await screen.findByRole('button', { name: 'Grace Hopper' }));

        const actions = await screen.findByRole('list', { name: 'Contact actions' });
        const send = within(actions).getByRole('button', { name: /^Send/ });
        const message = within(actions).getByRole('button', { name: /^Message/ });
        expect(send).toHaveAttribute('aria-disabled', 'true');
        expect(message).toHaveAttribute('aria-disabled', 'true');

        fireEvent.click(send);
        fireEvent.click(message);
        expect(onSend).not.toHaveBeenCalled();
        expect(onSendMessage).not.toHaveBeenCalled();

        fireEvent.click(within(actions).getByRole('button', { name: /^Edit/ }));
        expect(await screen.findByLabelText('Name')).toHaveValue('Grace Hopper');
    });
});
