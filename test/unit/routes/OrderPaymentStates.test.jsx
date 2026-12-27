// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// An order with a payment still owed keeps its state until that payment is
// settled. Each state an order for coin can stand in is shown here on My
// Orders, on the order page and in the cancel form opened on its own route,
// over replies shaped as the network's: a match row stays pending after a
// missed payment, and an address query lists the matches of the orders that
// address receives for.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act as domAct, cleanup, fireEvent, render } from '@testing-library/react';
import React from 'react';

const { ownerRun } = vi.hoisted(() => ({ ownerRun: vi.fn() }));
vi.mock('../../../packages/core/src/shared/hooks/useOwnerActionLane.js', () => ({
    useOwnerActionLane: () => ({ open: false, composing: false, isWatcherMode: false, confirmProps: {}, run: ownerRun }),
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { useMessaging } from '../../../packages/core/src/shared/useMessaging.js';
import { CoinpayObligationsProvider } from '../../../packages/core/src/shared/hooks/useCoinpayObligations.js';
import { CancelOrderForm } from '../../../packages/core/src/shared/routes/CancelOrderForm.jsx';
import { MyOrdersView } from '../../../packages/core/src/shared/routes/MyOrdersView.jsx';
import { OrderDetail } from '../../../packages/core/src/shared/routes/OrderDetail.jsx';
import { markOrderCancelBroadcast, orderKey } from '../../../packages/core/src/shared/utils/orderCancelMarks.js';
import { fillStateOf } from '../../../packages/core/src/shared/utils/orderView.js';
import { readCancelWaitsForPayments } from '../../../packages/core/src/shared/utils/orderPayments.js';
import { followObligationPages } from '../../../packages/core/src/market/obligationPaging.js';

const CHAIN = 'bitcoin-regtest';
const WAITS = 'You can cancel once the open payments are settled.';
const MISSED = 'A buyer did not pay in time. Cancel this order, then place a new one for what is left.';
const NOT_OPEN = "This order isn't open. Refresh My orders and try again.";
const AT_CONFIRMATION = 'The order will close and any escrow returns to you once the cancel confirms.';
const NO_MOMENT = 'Any escrowed side returns to you.';

// An order selling 10 TOK for 10 coins, with what is left of each.
const sell = (index, give, get, extra = {}, status = 'open') => ({
    action_index: index, source: 'SELLER', get_address: 'SELLER', tx_hash: 'ab'.repeat(32),
    give_tick: 'TOK', give_coin: 'BTC', give_amount: '10', give_ownership: 0,
    get_tick: null, get_coin: 'BTC', get_amount: '10', get_ownership: 0,
    expiration: null, status: 'valid', ...extra,
    state: { status, give_remaining: String(give), get_remaining: String(get), expiration: null, expiry_status: 'none' },
});
const buy = (index, extra = {}, status = 'open') => sell(index, 0, 0, { give_tick: null, get_tick: 'TOK', ...extra }, status);
const buyer = (index, extra) => buy(index, { source: 'BUYER', get_address: 'BUYER', ...extra });
// The network stores no amount for a name: nothing on offer reads as no figure, and a taken one as -1.
const name = { give_tick: 'NAME', give_amount: null, give_ownership: 1 };
const nameSale = (give, get, status) => {
    const row = sell('700', give, get, name, status);
    return { ...row, state: { ...row.state, give_remaining: give } };
};

// A match of order 700 as [index, amounts, payment], the payment owed, missed or paid.
const STATUS = { owed: 'pending_coinpay', missed: 'expired', paid: 'fulfilled' };
function world({ orders = [sell('700', 0, 0)], matches = [], against = '700', payer = 'BUYER', payee = 'SELLER', cancels = [], own = ['SELLER', 'SELLER_TWO'], methods = {} }) {
    const matchRows = matches.map(([index, give, get, became]) => ({
        action_index: String(index), give_action_index: `1${index}`, get_action_index: against,
        give_amount: String(give), get_amount: String(get), status: became === 'paid' ? 'valid' : 'pending_coinpay',
    }));
    return { orders, matchRows, cancels, own, methods, receives: payee, payments: matches.map(([index, , get, became]) => ({
        action_index: String(index), payer_address: payer, payee_address: payee, coin: 'BTC',
        coin_amount: String(get), expiration: 1, coinpay_status: STATUS[became],
    })) };
}

function harness({ orders, matchRows, payments, cancels, own, receives, methods }) {
    const calls = [];
    const page = (rows) => ({ data: rows, total: rows.length });
    const target = {
        getAddressesByChain: () => ({ [CHAIN]: own.map((address) => ({ id: address, address, publicKey: '02aa', source: 'hd', signerId: 's', derivationPath: "m/84'/1'/0'/0/0" })) }),
        getOrdersForAddress: ({ address }) => page(orders.filter((o) => o.source === address || o.get_address === address)),
        getOrderDetail: ({ actionIndex }) => orders.find((o) => o.action_index === String(actionIndex)),
        getOrderCancelsForAddress: ({ address }) => page(cancels.filter((c) => c.source === address)),
        getCoinpayObligationsForAddress: ({ address }) => page(payments.filter((p) => p.payer_address === address || p.payee_address === address)),
        getOrderLifecycle: ({ kind, query, type }) => page(kind !== 'matches' ? []
            : matchRows.filter((m) => type !== 'address' || query === receives
                || orders.some((o) => o.get_address === query && [m.give_action_index, m.get_action_index].includes(o.action_index)))),
        listAlertInbox: () => [],
        listAutopayOrders: () => [],
        getSignerStatus: () => ({ status: 'unlocked' }),
        ...methods,
    };
    const messaging = new Proxy(target, {
        get: (t, prop) => (args) => {
            calls.push({ method: String(prop), args });
            return Promise.resolve().then(() => (prop in t ? t[prop](args) : {}));
        },
    });
    const count = (method, match = {}) => calls.filter((c) => c.method === method
        && Object.entries(match).every(([k, v]) => c.args?.[k] === v)).length;
    return { messaging, calls, count };
}

const settle = () => domAct(async () => { for (let i = 0; i < 100; i += 1) await Promise.resolve(); });
const Mark = ({ index }) => {
    const { messaging } = useMessaging();
    if (index) markOrderCancelBroadcast(messaging, orderKey(CHAIN, index));
    return null;
};
async function mount(Component, { messaging }, { actionIndex = '700', sent = false, scan = true } = {}) {
    const inside = React.createElement(React.Fragment, null,
        React.createElement(Mark, { index: sent ? actionIndex : null }),
        React.createElement(Component, { walletId: 'w', chainId: CHAIN, actionIndex, onBack() {} }));
    const utils = render(React.createElement(MessagingProvider, { shell: 'web', messaging },
        scan ? React.createElement(CoinpayObligationsProvider, { walletId: 'w' }, inside) : inside));
    await settle();
    return utils;
}
const rowOf = (utils, index) => utils.container.querySelector(`[data-order-row$=":${index}"]`);
const statusIn = (root) => root.querySelector('[data-fill-ring]').getAttribute('data-status');
const cancelRow = (utils) => utils.queryByRole('button', { name: /^Cancel order/ });
const said = (utils) => [utils.queryByText(WAITS) && 'waits', utils.queryByText(MISSED) && 'missed'].filter(Boolean).join();
async function press(element) {
    fireEvent.click(element);
    await settle();
}

beforeEach(() => { ownerRun.mockResolvedValue({ txid: 'c'.repeat(64) }); });
afterEach(() => { cleanup(); ownerRun.mockReset(); });

const half = (a, b) => [[810, 5, 5, a], [811, 5, 5, b]];
const higher = (...became) => became.map((state, i) => [810 + i, 1, 4, state]);
const OFF_BOOK = 'Takes the order off the book';

// Order 701 at the same price has a payment owed; order 700's was missed.
const besideOwed = world({ orders: [sell('700', 0, 0), sell('701', 5, 5)], matches: [[810, 10, 10, 'missed'], [811, 5, 5, 'owed']] });
besideOwed.matchRows[1].get_action_index = '701';

// [state, world, status in the list, status on the page, Cancel's words or null, the line shown, order]
const STATES = [
    ['all taken, every buyer still owes', world({ matches: half('owed', 'owed') }), 'open', 'open', null, 'waits'],
    ['all taken, one buyer missed and one still owes', world({ matches: half('missed', 'owed') }), 'open', 'open', null, 'waits'],
    ['all taken, one paid before the rest was taken and the other missed', world({ matches: half('paid', 'missed') }), 'open', 'open', OFF_BOOK, 'missed'],
    ['all taken, one paid after the rest was taken and the other missed', world({ orders: [sell('700', 0, 0, {}, 'complete')], matches: half('paid', 'missed') }), 'filled', 'filled', null, ''],
    ['all taken, every buyer missed', world({ matches: half('missed', 'missed') }), 'open', 'open', OFF_BOOK, 'missed'],
    ['all taken and paid', world({ orders: [sell('700', 0, 0, {}, 'complete')], matches: half('paid', 'paid') }), 'filled', 'filled', null, ''],
    ['all taken, token for token', world({ orders: [sell('700', 0, 0, { get_tick: 'PEPE' }, 'complete')] }), 'filled', 'filled', null, ''],
    ['a name sold and paid', world({ orders: [nameSale('0', '0', 'complete')], matches: [[810, 1, 10, 'paid']] }), 'filled', 'filled', null, ''],
    ['a higher bid took 1 of 10 and owes', world({ orders: [sell('700', 9, 0)], matches: [[810, 1, 10, 'owed']] }), 'partly', 'partly', null, 'waits'],
    ['a higher bid took 1 of 10 and missed', world({ orders: [sell('700', 9, 0)], matches: [[810, 1, 10, 'missed']] }), 'partly', 'partly', 'Returns the 9 TOK still escrowed', 'missed'],
    ['higher bids took 3 of 10, one missed and two owe', world({ orders: [sell('700', 7, -2)], matches: higher('missed', 'owed', 'owed') }), 'partly', 'partly', null, 'waits'],
    ['higher bids took 3 of 10 and all missed', world({ orders: [sell('700', 7, -2)], matches: higher('missed', 'missed', 'missed') }), 'partly', 'partly', 'Returns the 7 TOK still escrowed', 'missed'],
    ['4 paid, 3 missed and 3 left', world({ orders: [sell('700', 3, 3)], matches: [[810, 4, 4, 'paid'], [811, 3, 3, 'missed']] }), 'partly', 'partly', 'Returns the 3 TOK still escrowed', 'missed'],
    ['4 owed, 3 missed and 3 left', world({ orders: [sell('700', 3, 3)], matches: [[810, 4, 4, 'owed'], [811, 3, 3, 'missed']] }), 'partly', 'partly', 'Returns the 3 TOK still escrowed', ''],
    ['one buyer matched twice and missed once', world({ orders: [sell('700', 4, 4)], matches: [[810, 3, 3, 'paid'], [811, 3, 3, 'missed']] }), 'partly', 'partly', 'Returns the 4 TOK still escrowed', 'missed'],
    ['paid to another address of this wallet, missed', world({ orders: [sell('700', 5, 5, { get_address: 'SELLER_TWO' })], payee: 'SELLER_TWO', matches: [[810, 5, 5, 'missed']] }), 'partly', 'partly', 'Returns the 5 TOK still escrowed', 'missed'],
    ['seller and buyer both here, missed, the sell order', world({ orders: [sell('700', 0, 0), buy('810', { source: 'SELLER_TWO', get_address: 'SELLER_TWO' })], payer: 'SELLER_TWO', matches: [[900, 10, 10, 'missed']] }), 'open', 'open', OFF_BOOK, 'missed'],
    ['seller and buyer both here, missed, the buy order', world({ orders: [buy('700', { source: 'SELLER_TWO', get_address: 'SELLER_TWO' })], payer: 'SELLER_TWO', matches: [[900, 10, 10, 'missed']] }), 'open', 'open', OFF_BOOK, ''],
    ['a buy order that still owes', world({ orders: [buy('700')], payer: 'SELLER', payee: 'BUYER', matches: [[900, 10, 10, 'owed']] }), 'open', 'open', null, 'waits'],
    ['two orders at one price, the one whose buyer missed', world({ orders: [sell('700', 0, 0), sell('701', 10, 10)], matches: [[810, 10, 10, 'missed']] }), 'open', 'open', OFF_BOOK, 'missed'],
    ['two orders at one price, the other one', world({ orders: [sell('700', 0, 0), sell('701', 10, 10)], matches: [[810, 10, 10, 'missed']] }), 'open', 'open', 'Returns the 10 TOK still escrowed', '', '701'],
    ['two orders at one price, the taken one beside an owed payment of the other', besideOwed, 'open', 'open', OFF_BOOK, 'missed'],
    ['a buy order partly taken and missed', world({ orders: [buy('700', {})].map((o) => ({ ...o, state: { ...o.state, give_remaining: '4', get_remaining: '4' } })), payer: 'SELLER', payee: 'BUYER', matches: [[900, 6, 6, 'missed']] }), 'partly', 'partly', OFF_BOOK, ''],
    ['a name sold and owed', world({ orders: [nameSale('-1', '0')], matches: [[810, 1, 10, 'owed']] }), 'open', 'open', null, 'waits'],
    ['a name sold and missed', world({ orders: [nameSale('-1', '0')], matches: [[810, 1, 10, 'missed']] }), 'open', 'open', 'Returns the ownership of NAME still escrowed', 'missed'],
    ['a name on offer', world({ orders: [nameSale(null, '10')], against: '701', matches: [[810, 1, 10, 'owed']] }), 'open', 'open', 'Returns the ownership of NAME still escrowed', ''],
    ['a name on offer, served as nothing to give', world({ orders: [nameSale('0', '10')], against: '701', matches: [[810, 1, 10, 'owed']] }), 'open', 'open', 'Returns the ownership of NAME still escrowed', ''],
    ['nothing taken', world({ orders: [sell('700', 10, 10)] }), 'open', 'open', 'Returns the 10 TOK still escrowed', ''],
    ['received outside this wallet, owed', world({ orders: [sell('700', 7, -2, { get_address: 'ELSEWHERE' })], payee: 'ELSEWHERE', matches: higher('owed') }), 'partly', 'partly', null, 'waits'],
    ['received outside this wallet, missed', world({ orders: [sell('700', 7, -2, { get_address: 'ELSEWHERE' })], payee: 'ELSEWHERE', matches: higher('missed') }), 'partly', 'partly', 'Returns the 7 TOK still escrowed', 'missed'],
];

describe.each(STATES)('%s', (_name, state, listed, shown, cancel, line, actionIndex = '700') => {
    it(`stands as ${listed} in My Orders, which opens the page that says the same`, async () => {
        const s = harness(state);
        const utils = await mount(MyOrdersView, s);
        expect(statusIn(rowOf(utils, actionIndex))).toBe(listed);
        expect(s.count('getOrderLifecycle')).toBe(0);
        expect(s.count('getOrderDetail')).toBe(0);
        await press(rowOf(utils, actionIndex).querySelector('button') || rowOf(utils, actionIndex));
        expect(utils.queryByRole('heading', { name: 'Order Detail' })).not.toBeNull();
        expect(cancelRow(utils) !== null).toBe(cancel !== null);
        expect(said(utils)).toBe(line);
    });

    it(`stands as ${shown} on its page, ${cancel ? 'with' : 'without'} Cancel, and says ${line || 'nothing'}`, async () => {
        const s = harness(state);
        const utils = await mount(OrderDetail, s, { actionIndex });
        expect(statusIn(utils.container)).toBe(shown);
        if (cancel) expect(cancelRow(utils)).toHaveTextContent(cancel);
        else expect(cancelRow(utils)).toBeNull();
        expect(said(utils)).toBe(line);
        expect(s.count('getOrderLifecycle', { type: 'address' })).toBeLessThanOrEqual(1);
    });

    it('meets the same answer in the cancel form opened on its own route', async () => {
        const s = harness(state);
        const utils = await mount(CancelOrderForm, s, { actionIndex });
        const submit = utils.queryByRole('button', { name: 'Cancel Order' });
        if (line === 'waits') {
            expect(submit).toBeNull();
            expect(utils.queryByText(WAITS)).not.toBeNull();
            return;
        }
        await press(submit);
        expect(ownerRun).toHaveBeenCalledTimes(cancel ? 1 : 0);
        expect(utils.queryByText(NOT_OPEN) !== null).toBe(cancel === null);
    });
});

describe('the line beside a Cancel that waits', () => {
    it('stands where Cancel would, under the other actions, and Edit stays', async () => {
        const utils = await mount(OrderDetail, harness(world({ orders: [sell('700', 7, -2)], matches: higher('missed', 'owed') })));
        const line = utils.getByTestId('order-cancel-waits');
        expect(line).toHaveTextContent(WAITS);
        expect(utils.getByRole('list', { name: 'Order actions' }).nextElementSibling).toBe(line);
        expect(utils.queryByRole('button', { name: /^Edit order/ })).not.toBeNull();
    });

    const offline = () => { throw new Error('offline'); };
    const taken = { matches: higher('missed') };
    it.each([
        ['the payments can\'t be read', { getCoinpayObligationsForAddress: offline }],
        ['the payments are listed in part down to an open one', { getCoinpayObligationsForAddress: () => ({ data: [{ action_index: '900', payer_address: 'BUYER', payee_address: 'SELLER', expiration: 1, coinpay_status: 'pending_coinpay' }], total: 1200, truncated: true }) }],
        ['the payments are listed in part and none is shown', { getCoinpayObligationsForAddress: () => ({ data: [], truncated: true }) }],
        ['the payments name none of the order\'s matches', { getCoinpayObligationsForAddress: () => ({ data: [], total: 0 }) }],
        ['the matches can\'t be read', { getOrderLifecycle: offline }],
        ['the matches name none of the order\'s', { getOrderLifecycle: () => ({ data: [], total: 0 }) }],
        ['a match has no payment row', { getOrderLifecycle: () => ({ data: [810, 811].map((i) => ({ action_index: String(i), give_action_index: '1', get_action_index: '700', status: 'pending_coinpay' })), total: 2 }) }],
    ])('stands on the page and in the form when %s and nothing more can match', async (_name, methods) => {
        const state = world({ orders: [sell('700', 7, -2)], ...taken, methods });
        for (const Component of [OrderDetail, CancelOrderForm]) {
            const utils = await mount(Component, harness(state));
            expect(utils.queryByText(WAITS)).not.toBeNull();
            expect(cancelRow(utils)).toBeNull();
            expect(utils.queryByRole('button', { name: 'Cancel Order' })).toBeNull();
            cleanup();
        }
    });

    it('stands where no payments scan runs, and where the receiving figure is missing', async () => {
        const state = world({ orders: [sell('700', 7, -2)], ...taken });
        expect(said(await mount(OrderDetail, harness(state), { scan: false }))).toBe('waits');
        cleanup();
        const bare = sell('700', 7, 0);
        delete bare.state.get_remaining;
        expect(said(await mount(OrderDetail, harness(world({ orders: [bare], matches: higher('owed') }))))).toBe('waits');
    });

    it('stays away while the order can still match, whatever the payments', async () => {
        const state = world({ orders: [sell('700', 7, 3)], ...taken, methods: { getCoinpayObligationsForAddress: offline } });
        const utils = await mount(OrderDetail, harness(state));
        expect(cancelRow(utils)).not.toBeNull();
        expect(said(utils)).toBe('');
    });

    it('answers from a match list cut short once every open payment is placed in it', async () => {
        const cut = (rows) => ({ getOrderLifecycle: ({ type }) => (type === 'address' ? { data: rows, total: 300 } : { data: [], total: 0 }) });
        const row = (index, order = '700') => ({ action_index: String(index), give_action_index: '1', get_action_index: order, status: 'pending_coinpay' });
        const orders = [sell('700', 7, -2)];
        // Payment 811 is owed on another order; 810, older than the list, could be this one's.
        const placed = await mount(OrderDetail, harness(world({ orders, matches: higher('missed', 'owed'), methods: cut([row(811, '701'), row(810)]) })));
        expect(cancelRow(placed)).not.toBeNull();
        cleanup();
        const older = await mount(OrderDetail, harness(world({ orders, matches: higher('owed', 'missed'), methods: cut([row(811)]) })));
        expect(cancelRow(older)).toBeNull();
        expect(said(older)).toBe('waits');
        cleanup();
        const missedOlder = await mount(OrderDetail, harness(world({ matches: half('missed', 'paid'), methods: cut([{ ...row(811), status: 'valid' }]) })));
        expect(cancelRow(missedOlder)).not.toBeNull();
        expect(said(missedOlder)).toBe('');
    });

    it('counts only the payments on the order\'s own side of the address', async () => {
        // The address also pays, on a match older than the list; that one is no payment to this order.
        const state = world({ orders: [sell('700', 7, -2)], matches: higher('missed'), methods: { getOrderLifecycle: () => ({ data: [{ action_index: '810', give_action_index: '1', get_action_index: '700', status: 'pending_coinpay' }], total: 300 }) } });
        state.payments.push({ action_index: '5', payer_address: 'SELLER', payee_address: 'BUYER', coin_amount: '1', expiration: 1, coinpay_status: 'pending_coinpay' });
        expect(cancelRow(await mount(OrderDetail, harness(state)))).not.toBeNull();
    });
});

describe('a cancel while a payment is owed', () => {
    const closing = world({
        orders: [sell('700', 7, 3, {}, 'cancelling')], matches: higher('owed'),
        cancels: [{ order_action_index: '700', source: 'SELLER', status: 'valid' }],
    });
    const open = world({ orders: [sell('700', 9, 6)], matches: higher('owed') });

    it.each([['sent from here', open, true], ['confirmed', closing, false]])('reads Closing in both places once it is %s', async (_name, state, sent) => {
        const list = await mount(MyOrdersView, harness(state), { sent });
        expect(rowOf(list, '700').closest('li')).toHaveTextContent('Closing');
        cleanup();
        const utils = await mount(OrderDetail, harness(state), { sent });
        expect(utils.getByRole('region', { name: 'Order' })).toHaveTextContent('Closing');
        expect(cancelRow(utils)).toBeNull();
        expect(said(utils)).toBe('');
    });

    it.each(['cancelled', 'complete'])('reads Closed once its state is %s', async (status) => {
        const state = { ...closing, orders: [sell('700', 0, 0, {}, status)] };
        const list = await mount(MyOrdersView, harness(state));
        expect(rowOf(list, '700').closest('li')).toHaveTextContent('Closed');
        cleanup();
        const utils = await mount(OrderDetail, harness(state));
        expect(utils.getByRole('region', { name: 'Order' })).toHaveTextContent('Closed');
    });

    it.each(['pending_coinpay', 'fulfilled', 'expired'])('reads Closed on a buy order that keeps the cancelling status, its payment %s', async (status) => {
        const state = world({
            orders: [buy('700', {}, 'cancelling')], payer: 'SELLER', payee: 'BUYER', matches: [[900, 10, 10, 'owed']],
            cancels: [{ order_action_index: '700', source: 'SELLER', status: 'valid' }],
        });
        state.payments[0].coinpay_status = status;
        const list = await mount(MyOrdersView, harness(state));
        expect(rowOf(list, '700').closest('li')).toHaveTextContent('Closed');
        cleanup();
        const utils = await mount(OrderDetail, harness(state));
        expect(utils.getByRole('region', { name: 'Order' })).toHaveTextContent('Closed');
        expect(cancelRow(utils)).toBeNull();
        expect(said(utils)).toBe('');
    });

    it.each([
        ['names no moment for the escrow while a payment is owed', open, NO_MOMENT, AT_CONFIRMATION],
        ['names the confirmation where nothing was taken', world({ orders: [sell('700', 10, 10)] }), AT_CONFIRMATION, NO_MOMENT],
        ['names the confirmation once every payment is settled', world({ orders: [sell('700', 9, 0)], matches: [[810, 1, 10, 'missed']] }), AT_CONFIRMATION, NO_MOMENT],
    ])('%s, from the form and from the page', async (_name, state, text, other) => {
        for (const Component of [CancelOrderForm, OrderDetail]) {
            const utils = await mount(Component, harness(state));
            if (Component === OrderDetail) await press(cancelRow(utils));
            await press(utils.getByRole('button', { name: 'Cancel Order' }));
            expect(utils.getByText('Cancel broadcast')).toBeTruthy();
            expect(utils.queryByText(text)).not.toBeNull();
            expect(utils.queryByText(other)).toBeNull();
            cleanup();
        }
    });
});

describe('the check before a cancel is signed', () => {
    const freshOwed = (row) => ({
        getOrderDetail: ({ fresh }) => (fresh ? sell('700', 7, -2) : row),
        getCoinpayObligationsForAddress: ({ fresh }) => ({ data: fresh ? [{ action_index: '810', payer_address: 'BUYER', payee_address: 'SELLER', coinpay_status: 'pending_coinpay' }] : [], total: 1 }),
    });

    it('stops on the same line when the order was taken after the form opened', async () => {
        const s = harness(world({ matches: higher('owed'), methods: freshOwed(sell('700', 10, 10)) }));
        const utils = await mount(CancelOrderForm, s);
        await press(utils.getByRole('button', { name: 'Cancel Order' }));
        expect(utils.queryByText(WAITS)).not.toBeNull();
        expect(ownerRun).not.toHaveBeenCalled();
        expect(s.count('getCoinpayObligationsForAddress', { fresh: true })).toBe(1);
        expect(s.calls.filter((c) => c.method === 'getOrderLifecycle').map((c) => c.args.opts)).toEqual([{ fresh: true }]);
    });

    it('stops when the fresh payments can\'t be read', async () => {
        const s = harness(world({ methods: {
            ...freshOwed(sell('700', 10, 10)),
            getCoinpayObligationsForAddress: ({ fresh }) => { if (fresh) throw new Error('offline'); return { data: [], total: 0 }; },
        } }));
        const utils = await mount(CancelOrderForm, s);
        await press(utils.getByRole('button', { name: 'Cancel Order' }));
        expect(utils.getByText("Couldn't refresh this order. Try again.")).toBeTruthy();
        expect(ownerRun).not.toHaveBeenCalled();
    });

    it('reads no payments while the order can still match', async () => {
        const s = harness(world({ orders: [sell('700', 9, 6)], matches: higher('owed') }));
        const utils = await mount(CancelOrderForm, s);
        await press(utils.getByRole('button', { name: 'Cancel Order' }));
        expect(ownerRun).toHaveBeenCalledTimes(1);
        expect(s.count('getCoinpayObligationsForAddress', { fresh: true })).toBe(0);
        expect(s.count('getOrderLifecycle')).toBe(0);
    });
});

describe('an address with a long history', () => {
    const now = Math.floor(Date.now() / 1000);
    const newest = (rows) => [...rows].sort((a, b) => Number(b.action_index) - Number(a.action_index));
    // The explorer's own shape: newest first, 100 a page, payments followed to the page cap.
    const paged = (state) => {
        const payments = ({ address }) => {
            const all = newest(state.payments.filter((p) => p.payer_address === address || p.payee_address === address));
            const from = (before) => {
                const data = all.filter((p) => before === undefined || Number(p.action_index) < Number(before)).slice(0, 100);
                return { data, total: all.length, next_before: data.at(-1)?.action_index };
            };
            return followObligationPages(from(), async ({ before }) => from(before));
        };
        const matches = ({ kind, query, type }) => {
            const all = kind === 'matches' && (type !== 'address' || query === state.receives) ? newest(state.matchRows) : [];
            return { data: all.slice(0, 100), total: all.length };
        };
        return { ...state, methods: { getCoinpayObligationsForAddress: payments, getOrderLifecycle: matches } };
    };
    // Adds n settled trades of the address from the given index up, with their payments or, between tokens, without.
    const withTrades = (state, n, { from = 5000, paid = true, expiration = 1, side = {} } = {}) => {
        for (let i = 0; i < n; i += 1) {
            const action_index = String(from + i);
            state.matchRows.push({ action_index, give_action_index: '4000', get_action_index: '4001', give_amount: '1', get_amount: '1', status: 'valid' });
            if (paid) state.payments.push({ action_index, payer_address: 'BUYER', payee_address: 'SELLER', coin: 'BTC', coin_amount: '1', expiration, coinpay_status: 'fulfilled', ...side });
        }
        return paged(state);
    };
    const READS = ['getCoinpayObligationsForAddress', 'getOrderLifecycle'];
    const signs = async (state) => {
        ownerRun.mockClear();
        const s = harness(state);
        const utils = await mount(CancelOrderForm, s);
        const submit = utils.queryByRole('button', { name: 'Cancel Order' });
        if (submit) await press(submit);
        cleanup();
        return ownerRun.mock.calls.length === 1;
    };
    const asks = (state) => readCancelWaitsForPayments(harness(state).messaging, {
        chainId: CHAIN, owner: { address: 'SELLER' }, row: state.orders[0], fill: fillStateOf(state.orders[0]),
    });

    const missedName = () => world({ orders: [nameSale('-1', '0')], matches: [[810, 1, 10, 'missed']] });
    const missedWhole = () => world({ matches: half('missed', 'missed') });
    const missedPart = () => world({ orders: [sell('700', 7, -2)], matches: higher('missed', 'missed', 'missed') });
    describe.each([
        ['a name sale', missedName, 'Returns the ownership of NAME still escrowed'],
        ['a fully taken order', missedWhole, OFF_BOOK],
        ['an order with 7 of 10 left', missedPart, 'Returns the 7 TOK still escrowed'],
    ])('%s whose payments were all missed', (_name, make, words) => {
        it.each([
            [99, false, 'missed', [2, 1]], [100, false, '', [2, 1]], [1200, false, '', [2, 1]],
            [99, true, 'missed', [2, 1]], [100, true, '', [2, 1]], [1200, true, '', [3, 0]],
        ])('offers Cancel after %i later trades, with payments of their own: %s', async (n, paid, line, reads) => {
            const state = withTrades(make(), n, { paid });
            const s = harness(state);
            const utils = await mount(OrderDetail, s);
            expect(cancelRow(utils)).toHaveTextContent(words);
            expect(said(utils)).toBe(line);
            expect(s.calls.filter((c) => READS.includes(c.method) && c.args.type !== 'block').length).toBe(reads[0] + reads[1]);
            expect(s.count('getCoinpayObligationsForAddress')).toBe(reads[0]);
            cleanup();
            expect(await signs(state)).toBe(true);
            expect(await asks(state)).toBe(false);
        });
    });

    const OWING = [
        ['every payment', () => world({ orders: [sell('700', 7, -2)], matches: higher('owed', 'owed', 'owed') })],
        ['two of three payments', () => world({ orders: [sell('700', 7, -2)], matches: higher('missed', 'owed', 'owed') })],
        ['the payment of a name', () => world({ orders: [nameSale('-1', '0')], matches: [[810, 1, 10, 'owed']] })],
    ];
    const HISTORIES = [
        ['no other trade', (state) => paged(state)],
        ['150 later trades between tokens', (state) => withTrades(state, 150, { paid: false })],
        ['1,200 later paid sales inside the payment window', (state) => withTrades(state, 1200, { expiration: now + 3600 })],
        ['1,200 older paid sales', (state) => withTrades(state, 1200, { from: -1999 })],
    ];
    describe.each(OWING)('an order that is owed %s', (_name, make) => {
        it.each(HISTORIES)('keeps Cancel waiting with %s', async (_history, add) => {
            const state = add(make());
            for (const payment of state.payments) if (payment.coinpay_status === 'pending_coinpay') payment.expiration = now + 3500;
            const s = harness(state);
            const utils = await mount(OrderDetail, s);
            expect(cancelRow(utils)).toBeNull();
            expect(said(utils)).toBe('waits');
            expect(s.count('getCoinpayObligationsForAddress')).toBeGreaterThanOrEqual(2);
            cleanup();
            expect(await signs(state)).toBe(false);
            expect(await asks(state)).toBe(true);
        });
    });

    it.each([
        ['inside its payment window', { expiration: now + 3600 }, true],
        ['an hour past its deadline', { expiration: now - 3600 }, true],
        ['without a deadline', { expiration: null }, true],
        ['with a status not known here', { coinpay_status: 'other' }, true],
        ['still owed', { coinpay_status: 'pending_coinpay' }, true],
        ['three hours past its deadline', { expiration: now - 3 * 3600 }, true],
        ['five hours past its deadline', { expiration: now - 5 * 3600 }, false],
        ['missed long ago', { coinpay_status: 'expired' }, false],
    ])('answers from a payment list cut short by its oldest row, here %s', async (_name, row, waits) => {
        const state = withTrades(missedPart(), 1200);
        // The list holds the newest 1,100 rows, so its oldest is the hundredth trade.
        Object.assign(state.payments.find((p) => p.action_index === '5100'), row);
        expect(await asks(state)).toBe(waits);
        const utils = await mount(OrderDetail, harness(state));
        expect(cancelRow(utils) === null).toBe(waits);
        expect(said(utils)).toBe(waits ? 'waits' : '');
    });

    it('waits for an open payment that a list cut short does show', async () => {
        const state = withTrades(missedPart(), 1200);
        Object.assign(state.payments.find((p) => p.action_index === '5600'), { coinpay_status: 'pending_coinpay' });
        expect(await asks(state)).toBe(true);
        // Once the match list reaches down to that match, it is seen to be another order's.
        state.matchRows = state.matchRows.filter((m) => Number(m.action_index) < 5650);
        expect(await asks(paged(state))).toBe(false);
    });

    it('reads a pending match below a payment list cut short as missed', async () => {
        const state = missedPart();
        const matches = state.matchRows.slice();
        withTrades(state, 1200, { side: { payer_address: 'SELLER', payee_address: 'BUYER' } });
        state.matchRows = matches;
        state.payments.at(-1).payee_address = 'SELLER';
        state.payments.at(-1).coinpay_status = 'expired';
        const utils = await mount(OrderDetail, harness(paged(state)));
        expect(cancelRow(utils)).toHaveTextContent('Returns the 7 TOK still escrowed');
        expect(said(utils)).toBe('missed');
    });
});

describe('reads', () => {
    it.each([1, 60])('stay the same for %i orders and matches', async (n) => {
        const orders = Array.from({ length: n }, (_, i) => sell(String(700 + i), 7, -2));
        for (const became of ['owed', 'missed']) {
            const state = world({ orders, matches: Array.from({ length: n }, (_, i) => [8100 + i, 1, 4, became]) });
            const list = harness(state);
            await mount(MyOrdersView, list);
            expect(['getOrdersForAddress', 'getOrderCancelsForAddress', 'getCoinpayObligationsForAddress'].map((m) => list.count(m))).toEqual([2, 2, 2]);
            expect(list.count('getOrderDetail') + list.count('getOrderLifecycle')).toBe(0);
            cleanup();
            for (const Component of [OrderDetail, CancelOrderForm]) {
                const s = harness(state);
                await mount(Component, s);
                expect(['getOrderDetail', 'getOrderCancelsForAddress', 'getCoinpayObligationsForAddress', 'getOrderLifecycle'].map((m) => s.count(m))).toEqual([1, 1, 2, 1]);
                cleanup();
            }
        }
    });

    it.each([1, 60])('add four fresh ones when a cancel of an order with %i missed payments is submitted', async (n) => {
        const s = harness(world({ orders: [sell('700', 7, -2)], matches: Array.from({ length: n }, (_, i) => [8100 + i, 1, 4, 'missed']) }));
        const utils = await mount(CancelOrderForm, s);
        const before = s.calls.length;
        await press(utils.getByRole('button', { name: 'Cancel Order' }));
        expect(ownerRun).toHaveBeenCalledTimes(1);
        expect(s.calls.slice(before).filter((c) => /^getOrder|^getCoinpay/.test(c.method)).map((c) => c.method))
            .toEqual(['getOrderCancelsForAddress', 'getOrderDetail', 'getCoinpayObligationsForAddress', 'getOrderLifecycle']);
    });

    it('add one for a receiving address outside this wallet, and none while its order can still match', async () => {
        for (const [get, extra] of [[-2, 1], [6, 0]]) {
            const s = harness(world({ orders: [sell('700', 7, get, { get_address: 'ELSEWHERE' })], payee: 'ELSEWHERE', matches: higher('missed') }));
            await mount(OrderDetail, s);
            expect(s.count('getCoinpayObligationsForAddress', { address: 'ELSEWHERE' })).toBe(extra);
            cleanup();
        }
    });
});
