// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ListEditRoute, ListForkRoute } from '../../helpers/listFormRoutes.jsx';


const VALID = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const STORED = 'bc1qW508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const LITECOIN = 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9';
const OWNER = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const OTHER = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const MESSAGE = "This list stores that address in a form the current network rules can't remove. Signing now would pay a fee without changing the list.";

function mountEdit({ items, mode = 'edit', type = '2', active, listOwner = OWNER }) {
    const signer = { id: 'a0', address: OWNER, publicKey: '02aa', derivationPath: "m/44'/0'/0'/0/0", source: 'hd', signerId: 's1' };
    const row = {
        action_index: 2700, type, source: listOwner, list: items,
        state: { edit_resolution_active: true, current_list: items, owner: listOwner },
    };
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ 'bitcoin-mainnet': [signer] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ 'bitcoin-mainnet': { id: 'a0' } }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full', activeNetwork: 'mainnet' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getListByActionIndex: vi.fn().mockResolvedValue(row),
        composeForConfirm: vi.fn().mockResolvedValue(null),
        isListRemoveByAddressIdActive: vi.fn().mockResolvedValue(active),
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : vi.fn().mockResolvedValue(null);
        },
    });
    const Route = mode === 'edit' ? ListEditRoute : ListForkRoute;
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Route
                walletId="wallet-1"
                listRef={{ chainId: 'bitcoin-mainnet', actionIndex: '2700', type, items, editResolutionActive: true, source: listOwner, parentIndex: null }}
                onBack={() => {}}
                onDone={() => {}}
            />
        </MessagingProvider>,
    );
    return target;
}

async function remove(text, field = 'Addresses') {
    fireEvent.click(await screen.findByRole('radio', { name: 'Remove' }));
    fireEvent.change(screen.getByLabelText(field), { target: { value: text } });
}
const publish = () => fireEvent.click(screen.getByRole('button', { name: /^(Remove from list|Publish fork)$/i }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('removing an address the network cannot remove', () => {
    it.each(['edit', 'fork'])('stops the %s before anything is composed', async (mode) => {
        const messaging = mountEdit({ items: [STORED, OTHER], active: false, mode });
        await remove(STORED);
        expect((await screen.findAllByText(MESSAGE)).length).toBeGreaterThan(0);
        publish();
        await waitFor(() => expect(screen.getAllByText(MESSAGE).length).toBeGreaterThan(0));
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });

    it('says the usual form is not on the list when the list holds only the odd one', async () => {
        mountEdit({ items: [STORED, OTHER], active: false });
        await remove(VALID);
        expect((await screen.findAllByText(/^Not on list #2700/)).length).toBeGreaterThan(0);
    });

    it('stops a removal that mixes one such address with a normal one', async () => {
        mountEdit({ items: [STORED, OTHER], active: false });
        await remove(`${OTHER}\n${STORED}`);
        expect((await screen.findAllByText(MESSAGE)).length).toBeGreaterThan(0);
    });

    it('lets it through once the network matches removals by address id', async () => {
        const messaging = mountEdit({ items: [STORED, OTHER], active: true });
        await waitFor(() => expect(messaging.isListRemoveByAddressIdActive).toHaveBeenCalledWith({ chainId: 'bitcoin-mainnet' }));
        await remove(STORED);
        expect(screen.queryByText(MESSAGE)).toBeNull();
        publish();
        expect(await screen.findByTestId('confirm-modal')).toBeTruthy();
        expect(screen.queryByText(MESSAGE)).toBeNull();
    });

    it.each([['this coin', VALID], ['another coin', LITECOIN], ['a legacy form', OTHER]])('never stops a normal address of %s', async (_name, address) => {
        mountEdit({ items: [address, OWNER], active: false });
        await remove(address);
        publish();
        expect(await screen.findByTestId('confirm-modal')).toBeTruthy();
        expect(screen.queryByText(MESSAGE)).toBeNull();
    });

    it('never stops a token list or a copy of another owner\'s list', async () => {
        mountEdit({ items: ['KEEP', 'GONE'], type: '1', active: false, mode: 'fork' });
        await remove('GONE', 'Tokens');
        expect(screen.queryByText(MESSAGE)).toBeNull();
        cleanup();

        mountEdit({ items: [STORED, OTHER], active: false, mode: 'fork', listOwner: OTHER });
        await remove(STORED);
        publish();
        expect(await screen.findByTestId('confirm-modal')).toBeTruthy();
        expect(screen.queryByText(MESSAGE)).toBeNull();
    });
});
