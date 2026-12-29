// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Dispenser notice invariant: complete facts stay available while rows seen by
// an unfinished read replace older knowledge of those rows. Fixtures follow
// the explorer's two lanes: the by-address list row has no lists or FIAT_CODE;
// the by-index detail does.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import { useFakeTimeouts } from '../../helpers/fakeTimeouts.js';
import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
    refreshFiatRates,
} from '../../../packages/core/src/flows/priceLookup.js';

const CHAIN_ID = 'bitcoin-mainnet';
const FROM = 'bc1qsendersendersendersendersendersendersa';
const DISPENSER_ADDR = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

const COIN_DISPENSER_ROW = {
    action_index: '9001', block_index: 500,
    source: 'bc1qownerownerownerownerownerownerownerow',
    address: DISPENSER_ADDR,
    give_tick: 'DOGI', give_amount: '5',
    get_coin: 'BTC', get_amount: '0.01',
    status: 'valid', current_status: 'open', escrow_remaining: '500',
};
const TOKEN_DISPENSER_ROW = {
    ...COIN_DISPENSER_ROW,
    action_index: '9002',
    give_amount: '5',
    get_tick: 'XCHAIN',
    get_amount: '4',
    escrow_remaining: '10',
};
const ORACLE_ADDRESS = 'bc1qoracleoracleoracleoracleoracleoracle01';
const BRIDGE_ESCROW = '17BridgeLtcXChainXXXXXXXXXXa5uRRy';
let dispenserRate = 58_000;
let priceNow = Date.parse('2026-12-26T12:00:00Z');

async function publishDispenserRate(rate) {
    dispenserRate = rate;
    priceNow += 60_000;
    await act(async () => {
        await refreshFiatRates({ chainCoins: ['bitcoin'], fiatCurrency: 'USD', force: true });
    });
}

function mount(extraMessaging = {}, sendProps = {}) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [CHAIN_ID]: [{
                id: 'addr-1', address: FROM, publicKey: '02ab',
                derivationPath: "m/84'/0'/0'/0/0", source: 'hd',
            }],
        }),
        getAddressBalances: vi.fn().mockResolvedValue({
            native: { tick: 'BTC', quantity: '1000000000', divisibility: 8 },
            tokens: [],
        }),
        getSettings: vi.fn().mockResolvedValue({ grace: { testSendThresholdSats: 0 } }),
        getSignerStatus: vi.fn().mockResolvedValue({ unlocked: true }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: '70736274ff', encoding: 'P2SH', actionString: 'SEND|1|…', version: 1,
        }),
        sendToken: vi.fn().mockResolvedValue({ txid: 'deadbeef' }),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        getDispensersForAddress: vi.fn().mockResolvedValue({ data: [] }),
        getDispenserByActionIndex: vi.fn().mockResolvedValue(COIN_DISPENSER_ROW),
        ...extraMessaging,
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
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(Send, { walletId: 'w', onBack() {}, ...sendProps }),
        ),
    );
    return messaging;
}

async function fillAndReview({ to, amount }) {
    await flushTimers();
    fireEvent.change(screen.getByLabelText(/^To$/), { target: { value: to } });
    fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: amount } });
    await flushTimers();
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await flushTimers();
}

async function flushTimers() {
    for (let pass = 0; pass < 3; pass += 1) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(400);
        });
    }
}

beforeEach(() => {
    useFakeTimeouts();
    _resetPriceLookupForTests();
    dispenserRate = 58_000;
    priceNow = Date.parse('2026-12-26T12:00:00Z');
    configureFiatRateSource({
        now: () => priceNow,
        explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
        fetch: async () => ({
            ok: true,
            json: async () => ({
                data: [{
                    coin_pair: 'BTC/USD',
                    price: String(dispenserRate),
                    block_timestamp: Math.floor(priceNow / 1000) - 60,
                }],
            }),
        }),
    });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    _resetPriceLookupForTests();
});

// Single's one recipient (1 XCHAIN to `first`) opens as Multi's first row, and
// the dispenser's pay-to address is added as the second (9 XCHAIN, the asset
// the last row used).
async function addDispenserAsSecondRecipient(first, second = DISPENSER_ADDR) {
    fireEvent.change(screen.getByLabelText(/^To$/), { target: { value: first } });
    fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: '1' } });
    await flushTimers();
    fireEvent.click(screen.getByRole('tab', { name: 'Multi' }));
    await flushTimers();
    expect(screen.getAllByTestId('send-multi-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Add Recipient/ }));
    fireEvent.change(screen.getByLabelText(/^To$/), { target: { value: second } });
    fireEvent.change(screen.getByLabelText(/^Amount/, { selector: 'input' }), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
    await flushTimers();
}

// A negative assertion only means something once the debounced lookup ran.
async function lookupSettled(messaging) {
    await flushTimers();
    expect(messaging.getDispensersForAddress).toHaveBeenCalled();
}

describe('Send review: destination matches an open dispenser', () => {
    it('warns that a regular Send to bridge escrow is unrecoverable', async () => {
        mount();
        await fillAndReview({ to: BRIDGE_ESCROW, amount: '0.02' });

        expect(screen.getByText(/address is only for moving tokens between networks/i)).toBeInTheDocument();
        expect(screen.getByText(/use Move across chains instead/i)).toBeInTheDocument();
    });

    it('names an added recipient whose destination is bridge escrow', async () => {
        const ordinary = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
        mount({
            getAddressBalances: vi.fn().mockResolvedValue({
                native: { tick: 'BTC', quantity: '1000000000', divisibility: 8 },
                tokens: [{ tick: 'XCHAIN', quantity: '100', divisibility: 0 }],
            }),
        }, { prefill: { chainId: CHAIN_ID, tick: 'XCHAIN' } });
        await flushTimers();
        await addDispenserAsSecondRecipient(ordinary, BRIDGE_ESCROW);
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await flushTimers();

        expect(screen.getByText(/Recipient 2: This address is only for moving tokens between networks/i))
            .toBeInTheDocument();
    });

    it('states which dispenser and what the sender would receive', async () => {
        const messaging = mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [COIN_DISPENSER_ROW] }),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(messaging.composeForConfirm).toHaveBeenCalled();

        expect(screen.getByText(/This pays dispenser #9001/))
            .toBeInTheDocument();
        expect(screen.getByText(/you would receive 10 DOGI/)).toBeInTheDocument();
        expect(messaging.getDispensersForAddress).toHaveBeenCalledWith({
            chainId: CHAIN_ID, address: DISPENSER_ADDR,
        });
    });

    it('says nothing extra for an ordinary address that isn\'t a dispenser', async () => {
        const messaging = mount();
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(messaging.composeForConfirm).toHaveBeenCalled();
        await lookupSettled(messaging);

        expect(screen.queryByText(/This pays dispenser/)).toBeNull();
    });

    it('shows a capped purchase for a matching token-priced dispenser', async () => {
        mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({
                data: [COIN_DISPENSER_ROW, TOKEN_DISPENSER_ROW],
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue({
                ...TOKEN_DISPENSER_ROW, state: { status: 'open', allow_list: '77' },
            }),
            getListByActionIndex: vi.fn().mockResolvedValue({
                list: [{ address: DISPENSER_ADDR }],
            }),
        }, { prefill: { chainId: CHAIN_ID, tick: 'XCHAIN' } });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '12' });

        expect(screen.getByText(/This pays dispenser #9002/))
            .toBeInTheDocument();
        expect(screen.getByText(/you would receive 10 DOGI, all it has left/)).toBeInTheDocument();
        expect(screen.getByText(/rest of this payment isn't refunded/)).toBeInTheDocument();
        expect(screen.getByText(/address you are sending from isn't allowed to buy/)).toBeInTheDocument();
        expect(screen.queryByText(/#9001/)).toBeNull();
    });

    it('shows no purchase hint when the sent token doesn\'t match the dispenser price token', async () => {
        const messaging = mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [TOKEN_DISPENSER_ROW] }),
        }, { prefill: { chainId: CHAIN_ID, tick: 'OTHER' } });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '12' });
        await lookupSettled(messaging);

        expect(screen.queryByText(/This pays dispenser/)).toBeNull();
    });

    it('warns when the sender is off the dispenser\'s allow list', async () => {
        mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [COIN_DISPENSER_ROW] }),
            // The allow list is only on the by-index read, in its live state.
            getDispenserByActionIndex: vi.fn().mockResolvedValue({
                ...COIN_DISPENSER_ROW, address: undefined, get_address: DISPENSER_ADDR,
                allow_list: null, state: { status: 'open', allow_list: '77' },
            }),
            // Includes the dispenser's OWN pay-to address (so it is not the
            // D-161 self-barred case) but not the sender's, so the sender's
            // own membership is what refuses the buy.
            getListByActionIndex: vi.fn().mockResolvedValue({
                list: [{ address: DISPENSER_ADDR }],
            }),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.getByText(/This pays dispenser #9001/)).toBeInTheDocument();

        expect(screen.getByText(/address you are sending from isn't allowed to buy/))
            .toBeInTheDocument();
    });

    it('warns when the dispenser\'s oracle has no current price', async () => {
        const oracleRow = { ...COIN_DISPENSER_ROW, get_amount: '0', oracle_address: ORACLE_ADDRESS };
        const messaging = mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [oracleRow] }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue({
                ...oracleRow, fiat_code: 'USD', fiat_amount: null,
            }),
            oracleFeeds: vi.fn().mockResolvedValue([{
                tick: 'DOGI', fiat: 'USD', live: null, pending: { value: '0.05' },
            }]),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });

        expect(screen.getByText(/This pays dispenser #9001: it's priced in USD/))
            .toBeInTheDocument();
        expect(screen.getByText(/oracle has no current price/))
            .toBeInTheDocument();
        expect(messaging.oracleFeeds).toHaveBeenCalledWith({ chainId: CHAIN_ID, address: ORACLE_ADDRESS });
    });

    it('raises no oracle warning while the oracle has a live price', async () => {
        const oracleRow = { ...COIN_DISPENSER_ROW, get_amount: '0', oracle_address: ORACLE_ADDRESS };
        mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [oracleRow] }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue({ ...oracleRow, fiat_code: 'USD' }),
            oracleFeeds: vi.fn().mockResolvedValue([{ tick: 'DOGI', fiat: 'USD', live: { value: '0.05' } }]),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.getByText(/This pays dispenser #9001/)).toBeInTheDocument();
        expect(screen.queryByText(/oracle has no current price/)).toBeNull();
    });

    it('warns when the current fiat value of a coin payment is below one oracle-priced fill', async () => {
        const oracleRow = {
            ...COIN_DISPENSER_ROW,
            get_amount: '0',
            give_amount: '2',
            oracle_address: ORACLE_ADDRESS,
        };
        mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [oracleRow] }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue({
                ...oracleRow, fiat_code: 'USD', fiat_amount: null,
            }),
            oracleFeeds: vi.fn().mockResolvedValue([{
                coin: 'BTC', tick: 'DOGI', fiat: 'USD', live: { value: '0.2' },
            }]),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.000006' });

        expect(screen.getByText(/worth about 0\.348 USD, below the 0\.4 USD needed for one fill/i))
            .toBeInTheDocument();
        expect(screen.getByText(/payment isn't returned/i)).toBeInTheDocument();
    });

    // Each send in a multi-recipient action triggers the open dispensers at its own
    // destination, so an added recipient that is a dispenser's pay-to is a purchase too.
    it('names a dispenser at an added recipient address of a multi-recipient token send', async () => {
        const OTHER = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
        const messaging = mount({
            getAddressBalances: vi.fn().mockResolvedValue({
                native: { tick: 'BTC', quantity: '1000000000', divisibility: 8 },
                tokens: [{ tick: 'XCHAIN', quantity: '100', divisibility: 0 }],
            }),
            getDispensersForAddress: vi.fn().mockImplementation(async ({ address }) => (
                address === DISPENSER_ADDR ? { data: [TOKEN_DISPENSER_ROW] } : { data: [] })),
            getDispenserByActionIndex: vi.fn().mockResolvedValue({
                ...TOKEN_DISPENSER_ROW, state: { status: 'open', allow_list: '77' },
            }),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [{ address: DISPENSER_ADDR }] }),
        }, { prefill: { chainId: CHAIN_ID, tick: 'XCHAIN' } });
        await flushTimers();
        await addDispenserAsSecondRecipient(OTHER);
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await flushTimers();

        expect(messaging.getDispensersForAddress).toHaveBeenCalledWith({
            chainId: CHAIN_ID, address: DISPENSER_ADDR,
        });
        expect(screen.getAllByText(/Recipient 2: This pays dispenser #9002: you would receive 10 DOGI; the other 1 XCHAIN buys no whole fill/).length)
            .toBeGreaterThan(0);
        expect(screen.getAllByText(/Recipient 2: The address you are sending from isn't allowed to buy/).length)
            .toBeGreaterThan(0);
        expect(screen.queryByText(/Recipient 1: This pays dispenser/)).toBeNull();
    });

    it('says nothing extra when no recipient of a multi-recipient send is a dispenser', async () => {
        const OTHER = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
        const messaging = mount({
            getAddressBalances: vi.fn().mockResolvedValue({
                native: { tick: 'BTC', quantity: '1000000000', divisibility: 8 },
                tokens: [{ tick: 'XCHAIN', quantity: '100', divisibility: 0 }],
            }),
        }, { prefill: { chainId: CHAIN_ID, tick: 'XCHAIN' } });
        await flushTimers();
        await addDispenserAsSecondRecipient(OTHER);
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await lookupSettled(messaging);

        expect(screen.queryByText(/This pays dispenser/)).toBeNull();
    });

    it('ignores a dispenser that is no longer open', async () => {
        const messaging = mount({
            getDispensersForAddress: vi.fn().mockResolvedValue({
                data: [{ ...COIN_DISPENSER_ROW, current_status: 'cancelled' }],
            }),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        await lookupSettled(messaging);
        expect(screen.queryByText(/This pays dispenser/)).toBeNull();
    });

    it('does not sign when the final read changes the notice and the next tap proceeds', async () => {
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [COIN_DISPENSER_ROW], total: 1 });
        const messaging = mount({ getDispensersForAddress });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.getByText(/This pays dispenser #9001/)).toBeInTheDocument();
        getDispensersForAddress.mockClear();
        getDispensersForAddress.mockResolvedValue({ data: [{
            ...COIN_DISPENSER_ROW, current_status: 'empty', escrow_remaining: '0',
        }], total: 1 });

        const password = screen.queryByLabelText('Password');
        if (password) fireEvent.change(password, { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();
        expect(screen.getByText('This dispenser is empty, so this payment would buy nothing.'))
            .toBeInTheDocument();
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(getDispensersForAddress).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();
        expect(messaging.sendToken).toHaveBeenCalledOnce();
        expect(getDispensersForAddress).toHaveBeenCalledTimes(2);
    });

    it.each(['detail', 'list'])('keeps a true refusal when the fresh %s read fails', async (failedPart) => {
        let fail = false;
        const listed = { ...COIN_DISPENSER_ROW, state: { status: 'open', allow_list: '77' } };
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [COIN_DISPENSER_ROW], total: 1 });
        const messaging = mount({
            getDispensersForAddress,
            sendToken: vi.fn(() => new Promise(() => {})),
            getDispenserByActionIndex: vi.fn(async () => {
                if (fail && failedPart === 'detail') throw new Error('detail failed');
                return listed;
            }),
            getListByActionIndex: vi.fn(async () => {
                if (fail && failedPart === 'list') throw new Error('list failed');
                return { list: [{ address: DISPENSER_ADDR }] };
            }),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.getByText(/isn't allowed to buy/)).toBeInTheDocument();
        fail = true;
        const password = screen.queryByLabelText('Password');
        if (password) fireEvent.change(password, { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();

        expect(messaging.sendToken).toHaveBeenCalledOnce();
        expect(screen.getByText(/isn't allowed to buy/)).toBeInTheDocument();
        expect(screen.queryByText(/Dispenser information changed/)).toBeNull();
        expect(getDispensersForAddress).toHaveBeenCalledTimes(2);
    });

    it('stops and names a dispenser seen closed in an unfinished address read', async () => {
        let current = COIN_DISPENSER_ROW;
        const oldRows = Array.from({ length: 1100 }, (_, index) => ({
            ...COIN_DISPENSER_ROW,
            action_index: String(5000 - index),
            current_status: 'cancelled',
        }));
        const getDispensersForAddress = vi.fn(async ({ opts }) => {
            const page = opts?.page || 1;
            const rows = [current, ...oldRows];
            return {
                data: rows.slice((page - 1) * 100, page * 100),
                total: rows.length,
            };
        });
        const messaging = mount({
            getDispensersForAddress,
            sendToken: vi.fn(() => new Promise(() => {})),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.getByText(/This pays dispenser #9001/)).toBeInTheDocument();

        current = { ...current, current_status: 'cancelled' };
        const password = screen.queryByLabelText('Password');
        if (password) fireEvent.change(password, { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();

        expect(screen.getByText(/Dispenser #9001 is closed/)).toBeInTheDocument();
        expect(screen.getByText(/Dispenser information changed/)).toBeInTheDocument();
        expect(messaging.sendToken).not.toHaveBeenCalled();
    });

    it('keeps refreshed facts live when the price crosses a fill and the next read fails', async () => {
        dispenserRate = 70_000;
        const fiat = {
            ...COIN_DISPENSER_ROW,
            get_amount: null,
            fiat_code: 'USD',
            fiat_amount: '1000',
        };
        const getDispensersForAddress = vi.fn()
            .mockResolvedValueOnce({ data: [fiat], total: 1 })
            .mockResolvedValue({ data: [fiat, { ...fiat, action_index: '9005' }], total: 2 });
        const messaging = mount({
            getDispensersForAddress,
            sendToken: vi.fn(() => new Promise(() => {})),
            getDispenserByActionIndex: vi.fn(async ({ actionIndex }) => ({
                ...fiat, action_index: actionIndex,
            })),
        });
        await fillAndReview({ to: DISPENSER_ADDR, amount: '0.02' });
        expect(screen.queryByText(/below the 1000 USD needed for one fill/i)).toBeNull();
        const password = screen.queryByLabelText('Password');
        if (password) fireEvent.change(password, { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(screen.getByText(/Dispenser information changed/)).toBeInTheDocument();

        await publishDispenserRate(40_000);
        await flushTimers();
        expect(screen.getAllByText(/worth about 800 USD, below the 1000 USD needed for one fill/i))
            .toHaveLength(2);
        getDispensersForAddress.mockRejectedValue(new Error('offline'));
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await flushTimers();

        expect(messaging.sendToken).toHaveBeenCalledOnce();
        expect(screen.getAllByText(/below the 1000 USD needed for one fill/i)).toHaveLength(2);
    });

});
