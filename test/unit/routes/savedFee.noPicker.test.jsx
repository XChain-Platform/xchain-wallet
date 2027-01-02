// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Union, Transfer and the standalone order panel show a network fee and no way
// to pick one. They pay the fee saved in Settings, and show that fee.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const listFormatSupport = vi.hoisted(() => vi.fn());
vi.mock('../../../packages/core/src/flows/listFormatSupport.js', () => ({ listFormatSupport }));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PlaceOrderPanel } from '../../../packages/core/src/shared/components/PlaceOrderPanel.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { ListCreateForm } from '../../../packages/core/src/shared/routes/ListCreateForm.jsx';
import { ListTransferRoute } from '../../helpers/listFormRoutes.jsx';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = Object.freeze({
    id: 'a1', address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0", source: 'hd', signerId: 's1',
});
const NEW_OWNER = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';

function makeMessaging(saved, walletMode) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: ADDRESS.id }),
        getSettings: vi.fn().mockResolvedValue({ walletMode, fees: saved ? { [CHAIN]: saved } : {} }),
        listWallets: vi.fn().mockResolvedValue([{ id: 'w', name: 'W', walletMode }]),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getWalletBalances: vi.fn().mockResolvedValue({ [CHAIN]: [{
            address: ADDRESS.address,
            balances: { native: { tick: 'BTC', quantity: '500000000', divisibility: 8 },
                tokens: [{ tick: 'XCHAIN', quantity: '1000', divisibility: 2 }] },
        }] }),
        getTokenInfo: vi.fn().mockResolvedValue({ divisibility: 2 }),
        getListsForSource: vi.fn().mockResolvedValue({ data: [{ action_index: 101, type: 1, members: ['AAA'] }] }),
        getSharedLists: vi.fn().mockResolvedValue({ lists: [], unavailable: [] }),
        getListByActionIndex: vi.fn().mockResolvedValue({
            action_index: 101, type: 1, source: ADDRESS.address, state: { owner: ADDRESS.address, current_list: ['AAA'] },
        }),
        getActionFormats: vi.fn().mockResolvedValue({ 0: 'VERSION|TYPE|MEMO|...ITEM', 3: 'VERSION|LIST_ACTION_INDEX|DESTINATION|MEMO' }),
        composeForConfirm: vi.fn(() => new Promise(() => {})),
        buildActionPsbtRequest: vi.fn().mockResolvedValue({ psbtHex: 'bb00' }),
    };
    return new Proxy(target, { get: (object, key) => (key in object ? object[key] : vi.fn().mockResolvedValue(null)) });
}

const settle = () => act(async () => { await new Promise((done) => { setTimeout(done, 0); }); });

const FORMS = {
    'the union list': {
        element: <ListCreateForm initialType="3" walletId="w" chainId={CHAIN} onBack={() => {}} onDone={() => {}} />,
        fill: async () => { fireEvent.click(await screen.findByRole('checkbox', { name: 'Token list #101' })); },
        button: /^Create (union list|unsigned transaction)$/i,
    },
    'the list transfer': {
        element: <ListTransferRoute walletId="w" listRef={{ chainId: CHAIN, actionIndex: '101', source: ADDRESS.address }} onBack={() => {}} onDone={() => {}} />,
        fill: async () => { fireEvent.change(await screen.findByLabelText('New owner'), { target: { value: NEW_OWNER } }); },
        button: /^(Transfer list|Create unsigned transaction)$/i,
    },
    'the order panel': {
        element: <PlaceOrderPanel walletId="w" chainId={CHAIN} tick1="XCHAIN" tick2="BTC" />,
        fill: async () => {
            fireEvent.click(await screen.findByRole('radio', { name: 'Sell XCHAIN' }));
            await settle();
            fireEvent.change(screen.getByLabelText('Price (BTC)'), { target: { value: '1' } });
            fireEvent.change(screen.getByLabelText('Size (XCHAIN)'), { target: { value: '1' } });
        },
        button: 'Place Sell Order',
    },
};

async function press(name, { saved, walletMode = 'full' } = {}) {
    listFormatSupport.mockResolvedValue({ share: true, transfer: true, union: true });
    const messaging = makeMessaging(saved, walletMode);
    render(<MessagingProvider shell="web" messaging={messaging}>{FORMS[name].element}</MessagingProvider>);
    await FORMS[name].fill();
    await settle();
    const text = document.body.textContent;
    fireEvent.click(screen.getByRole('button', { name: FORMS[name].button }));
    await settle();
    return { messaging, text };
}

afterEach(() => { cleanup(); resetWalletModes(); vi.clearAllMocks(); });

describe.each(Object.keys(FORMS))('%s pays the fee saved in Settings', (name) => {
    it.each([
        ['nothing saved', undefined, 6_000, 'Normal'],
        ['Slow', { strategy: 'low' }, 1_000, 'Slow'],
        ['Fast', { strategy: 'fast' }, 12_000, 'Fast'],
        ['a custom rate', { strategy: 'custom', customSatsPerKb: 3_500 }, 3_500, 'Custom'],
    ])('%s', async (_label, saved, feePerKb, speed) => {
        const { messaging, text } = await press(name, { saved });
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0].encoderOpts).toMatchObject({ feePerKb });
        // The fee on the form, before Review: 250 vbytes at that rate.
        expect(text).toContain(speed);
        expect(text).toContain((feePerKb * 250 / 1000 / 1e8).toFixed(8).replace(/0+$/, ''));
    });

    it('stops at a saved rate the chain does not take, and says why', async () => {
        const { messaging, text } = await press(name, { saved: { strategy: 'custom', customSatsPerKb: 5_000_000 } });
        // Named before the press, in place of a fee the form would not pay.
        expect(text).toMatch(/no higher than 1,?000 sat\/vB/);
        expect(text).not.toContain('0.0125');
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
        expect(document.body.textContent).toMatch(/1,?000 sat\/vB/);
    });
});

describe.each(['the union list', 'the list transfer'])('%s of a watch-only wallet', (name) => {
    it('builds the unsigned transaction at the saved fee', async () => {
        const { messaging } = await press(name, { saved: { strategy: 'fast' }, walletMode: 'watcher' });
        await waitFor(() => expect(messaging.buildActionPsbtRequest).toHaveBeenCalledTimes(1));
        expect(messaging.buildActionPsbtRequest.mock.calls[0][0].encoderOpts).toMatchObject({ feePerKb: 12_000 });
    });
});
