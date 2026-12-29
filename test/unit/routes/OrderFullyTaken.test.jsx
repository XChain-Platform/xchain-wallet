// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// An order whose whole give is taken. Between tokens it is filled at once.
// Against the native coin it stays open until every match is paid, and offers
// Cancel once a payment was missed and none is owed. My Orders, the order page
// and the cancel form say the same of each state.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act as domAct, cleanup, fireEvent, render, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { CoinpayObligationsProvider } from '../../../packages/core/src/shared/hooks/useCoinpayObligations.js';
import { CancelOrderForm } from '../../../packages/core/src/shared/routes/CancelOrderForm.jsx';
import { MyOrdersView } from '../../../packages/core/src/shared/routes/MyOrdersView.jsx';
import { OrderDetail } from '../../../packages/core/src/shared/routes/OrderDetail.jsx';
import { deriveStatus } from '../../../packages/core/src/shared/utils/orderView.js';

const CHAIN = 'dogecoin-testnet';
const OWN = 'ndDEAAyn7DcGeaQ6chBWH2vaSdYAXVGNhc';
const OTHER = 'nk6y8sMqJ4wHTf9xvBqhZ2rGnM3cV5wXyz';
const NOW = Math.floor(Date.now() / 1000);
const WAITS = 'You can cancel once the open payments are settled.';
const NOT_OPEN = "This order isn't open. Refresh My orders and try again.";

const order = (status, extra = {}, state = {}) => ({
    action_index: '700', source: OWN, get_address: OWN, tx_hash: 'ab'.repeat(32),
    give_tick: 'DOGESWAP', give_coin: 'DOGE', give_amount: '500', give_ownership: 0,
    get_tick: null, get_coin: 'DOGE', get_amount: '10.5', get_ownership: 0,
    expiration: NOW + 3600, block_index: '67882087', status: 'valid',
    ...extra,
    state: { status, give_remaining: '0', get_remaining: '0', expiration: String(NOW + 3600), expiry_status: 'open', ...state },
});
const match = (index, status, give = '250', get = '5.25') => ({
    action_index: String(index), give_action_index: '650', get_action_index: '700',
    give_amount: give, get_amount: get, status,
});
const payment = (index, status, extra = {}) => ({
    action_index: String(index), payer_address: OTHER, payee_address: OWN, coin: 'DOGE',
    coin_amount: '5.25', expiration: NOW + (status === 'expired' ? -600 : 600), coinpay_status: status, ...extra,
});
const BUY = { give_tick: '', give_amount: '10.5', get_tick: 'DOGESWAP', get_amount: '500' };
const both = (a, b) => [match(810, a), match(811, b)];

// [state, order, matches, payments, My Orders word, page word, Cancel, notice]
const STATES = [
    ['every payment still owed', order('open'), both('pending_coinpay', 'pending_coinpay'),
        [payment(810, 'pending_coinpay'), payment(811, 'pending_coinpay')], 'Open', 'Open', false, false],
    ['one paid, one not paid in time', order('open'), both('valid', 'pending_coinpay'),
        [payment(810, 'fulfilled'), payment(811, 'expired')], 'Open', 'Open', true, true],
    ['one owed, one not paid in time', order('open'), both('pending_coinpay', 'pending_coinpay'),
        [payment(810, 'pending_coinpay'), payment(811, 'expired')], 'Open', 'Open', false, false],
    ['none paid in time', order('open'), both('pending_coinpay', 'pending_coinpay'),
        [payment(810, 'expired'), payment(811, 'expired')], 'Open', 'Open', true, true],
    ['every payment made, final status not written', order('open'), both('valid', 'valid'),
        [payment(810, 'fulfilled'), payment(811, 'fulfilled')], 'Open', 'Filled', false, false],
    ['every payment made and complete', order('complete'), both('valid', 'valid'),
        [payment(810, 'fulfilled'), payment(811, 'fulfilled')], 'Filled', 'Filled', false, false],
    ['token for token, final status not written', order('open', { get_tick: 'PEPE' }), both('valid', 'valid'),
        [], 'Filled', 'Filled', false, false],
    ['token for token and complete', order('complete', { get_tick: 'PEPE' }), both('valid', 'valid'),
        [], 'Filled', 'Filled', false, false],
    ['a buy order that still owes its coin', order('open', BUY), [match(810, 'pending_coinpay', '10.5', '500')],
        [payment(810, 'pending_coinpay', { payer_address: OWN, payee_address: OTHER })], 'Open', 'Open', false, false],
    ['a buy order that did not pay in time', order('open', BUY), [match(810, 'pending_coinpay', '10.5', '500')],
        [payment(810, 'expired', { payer_address: OWN, payee_address: OTHER })], 'Open', 'Open', true, false],
    ['ownership sold for coin, payment owed', order('open', { give_ownership: 1, give_amount: null }, { give_remaining: '-1' }),
        [match(810, 'pending_coinpay', '1', '10.5')], [payment(810, 'pending_coinpay')], 'Open', 'Open', false, false],
    ['ownership sold for coin and paid, final status not written', order('open', { give_ownership: 1, give_amount: null }, { give_remaining: '-1' }),
        [match(810, 'valid', '1', '10.5')], [payment(810, 'fulfilled')], 'Open', 'Filled', false, false],
    ['a cancel waiting for an owed payment', order('cancelling'), both('pending_coinpay', 'pending_coinpay'),
        [payment(810, 'pending_coinpay'), payment(811, 'pending_coinpay')], 'Closing', 'Closing', false, false],
    ['past its expiry with a payment owed', order('open', {}, { expiry_status: 'expired' }), both('pending_coinpay', 'pending_coinpay'),
        [payment(810, 'pending_coinpay')], 'Expired', 'Expired', false, false],
];

function harness({ orders, matches = [], payments = [], methods = {} }) {
    const calls = [];
    const page = (rows) => ({ data: rows, total: rows.length });
    const target = {
        getAddressesByChain: () => ({ [CHAIN]: [{ id: 'a', address: OWN, publicKey: '02aa', source: 'hd', signerId: 's', derivationPath: "m/44'/1'/0'/0/0" }] }),
        getOrdersForAddress: () => page(orders),
        getOrderDetail: () => orders[0],
        getOrderCancelsForAddress: () => page([]),
        getCoinpayObligationsForAddress: () => page(payments),
        getOrderLifecycle: ({ kind }) => page(kind === 'matches' ? matches : []),
        listAlertInbox: () => [],
        listAutopayOrders: () => [],
        getSignerStatus: () => ({ status: 'locked' }),
        composeForConfirm: () => { throw new Error('stop at review'); },
        ...methods,
    };
    const messaging = new Proxy(target, {
        get: (t, prop) => (args) => {
            calls.push({ method: String(prop), args });
            return Promise.resolve().then(() => (prop in t ? t[prop](args) : {}));
        },
    });
    return { messaging, count: (method, type) => calls.filter((c) => c.method === method && (!type || c.args.type === type)).length };
}

const settle = () => domAct(async () => { for (let i = 0; i < 80; i += 1) await Promise.resolve(); });
async function mount(Component, props, { messaging }) {
    const utils = render(React.createElement(MessagingProvider, { shell: 'web', messaging },
        React.createElement(CoinpayObligationsProvider, { walletId: 'w' },
            React.createElement(Component, { walletId: 'w', chainId: CHAIN, actionIndex: '700', onBack() {}, ...props }))));
    await settle();
    return utils;
}
const cancelRow = (utils) => utils.queryByRole('button', { name: /^Cancel order/ });
const notice = (utils) => utils.queryByTestId('order-missed-payment');
const ringOf = (utils) => utils.container.querySelector('[data-fill-ring]');
async function submitCancel(utils) {
    fireEvent.click(utils.getByRole('button', { name: 'Cancel Order' }));
    await settle();
}

afterEach(() => cleanup());

describe.each(STATES)('%s', (_name, row, matches, payments, listWord, pageWord, cancel, missed) => {
    const setup = (methods) => harness({ orders: [row], matches, payments, methods });

    it(`reads ${listWord} in My Orders, under that filter, with no matches read`, async () => {
        const s = setup();
        const utils = await mount(MyOrdersView, {}, s);
        const ring = ringOf(utils);
        expect(within(ring).getByText(listWord)).toBeTruthy();
        expect(ring.getAttribute('data-percent')).toBe(listWord === 'Filled' ? '100' : null);
        expect(s.count('getOrderLifecycle')).toBe(0);
        expect(s.count('getOrderDetail')).toBe(0);
    });

    it(`reads ${pageWord} on its page, ${cancel ? 'with' : 'without'} Cancel, ${missed ? 'with' : 'without'} the notice`, async () => {
        const s = setup();
        const utils = await mount(OrderDetail, {}, s);
        const head = within(utils.getByRole('region', { name: 'Order' }));
        expect(head.getByText(pageWord)).toBeTruthy();
        expect(ringOf(utils).getAttribute('data-percent')).toBe(pageWord === 'Filled' ? '100' : null);
        expect(cancelRow(utils) !== null).toBe(cancel);
        expect(utils.queryByRole('button', { name: /^Edit order/ }) !== null).toBe(pageWord === 'Open');
        expect(utils.queryByText(WAITS) !== null).toBe(pageWord === 'Open' && !cancel);
        if (cancel) expect(cancelRow(utils)).toHaveTextContent(/off the book|ownership of DOGESWAP/);
        expect(notice(utils) !== null).toBe(missed);
        expect(s.count('getOrderLifecycle', 'block')).toBe(['Open', 'Filled'].includes(pageWord) ? 1 : 0);
        expect(s.count('getOrderLifecycle', 'address')).toBe(pageWord === 'Open' ? 1 : 0);
    });

    it('meets the same answer in the cancel form opened on its own route', async () => {
        const s = setup();
        const utils = await mount(CancelOrderForm, {}, s);
        if (listWord === 'Open' && !cancel) {
            expect(utils.queryByText(WAITS)).not.toBeNull();
            expect(utils.queryByRole('button', { name: 'Cancel Order' })).toBeNull();
            return;
        }
        await submitCancel(utils);
        expect(s.count('composeForConfirm') > 0).toBe(cancel);
        expect(utils.queryByText(NOT_OPEN) !== null).toBe(!cancel);
    });
});

describe('the cancel form', () => {
    const unpaid = {
        orders: [order('open')], matches: both('pending_coinpay', 'pending_coinpay'),
        payments: [payment(810, 'expired'), payment(811, 'expired')],
    };

    it('opens from the page of a fully taken order and goes on to the review', async () => {
        const s = harness(unpaid);
        const utils = await mount(OrderDetail, {}, s);
        fireEvent.click(cancelRow(utils));
        await submitCancel(utils);
        expect(s.count('composeForConfirm')).toBe(1);
        expect(utils.queryByText(NOT_OPEN)).toBeNull();
    });

    it('stops when the last payment completed the order after the page loaded', async () => {
        const s = harness({ ...unpaid, methods: { getOrderDetail: ({ fresh }) => order(fresh ? 'complete' : 'open') } });
        const utils = await mount(OrderDetail, {}, s);
        fireEvent.click(cancelRow(utils));
        await submitCancel(utils);
        expect(utils.getByText(NOT_OPEN)).toBeTruthy();
        expect(s.count('composeForConfirm')).toBe(0);
    });
});

describe('the matches of a fully taken order', () => {
    it.each([
        ['cannot be read', () => { throw new Error('offline'); }],
        ['are not listed', () => ({ data: [], total: 0 })],
        ['are listed in part', () => ({ data: [match(810, 'valid')], total: 1 })],
        ['carry no status', () => ({ data: both(undefined, undefined), total: 2 })],
        ['belong to other orders', () => ({ data: [{ ...match(810, 'valid', '500', '10.5'), get_action_index: '701' }], total: 1 })],
    ])('leave it open when they %s', async (_name, getOrderLifecycle) => {
        const utils = await mount(OrderDetail, {}, harness({ orders: [order('open')], methods: { getOrderLifecycle } }));
        expect(ringOf(utils)).toHaveAttribute('data-status', 'open');
        expect(cancelRow(utils)).toBeNull();
        expect(utils.queryByText(WAITS)).not.toBeNull();
    });

    it('settle a late answer without a second read', async () => {
        let answer;
        const s = harness({ orders: [order('open')], methods: { getOrderLifecycle: () => new Promise((resolve) => { answer = resolve; }) } });
        const utils = await mount(OrderDetail, {}, s);
        expect(ringOf(utils)).toHaveAttribute('data-status', 'open');
        answer({ data: both('valid', 'valid'), total: 2 });
        await settle();
        expect(ringOf(utils)).toHaveAttribute('data-status', 'filled');
        expect(cancelRow(utils)).toBeNull();
        expect(s.count('getOrderLifecycle')).toBe(1);
    });

    it.each([1, 60])('take two reads on the page for %i matches, owed or missed', async (n) => {
        const amounts = [String(500 / n), String(10.5 / n)];
        const rows = Array.from({ length: n }, (_, i) => match(810 + i, 'pending_coinpay', ...amounts));
        for (const status of ['pending_coinpay', 'expired']) {
            const s = harness({ orders: [order('open')], matches: rows, payments: rows.map((r) => payment(r.action_index, status)) });
            await mount(OrderDetail, {}, s);
            expect(s.count('getOrderLifecycle', 'block')).toBe(1);
            expect(s.count('getOrderLifecycle', 'address')).toBe(1);
            expect(s.count('getOrderDetail')).toBe(1);
            cleanup();
        }
    });
});

describe('My Orders with fully taken orders', () => {
    it.each([1, 60])('makes the same reads for %i of them and counts each as open', async (n) => {
        const orders = Array.from({ length: n }, (_, i) => order('open', { action_index: String(700 + i) }));
        const s = harness({ orders });
        const utils = await mount(MyOrdersView, {}, s);
        expect(utils.container.querySelectorAll('[data-status="open"]')).toHaveLength(n);
        expect(s.count('getOrdersForAddress')).toBe(1);
        expect(s.count('getOrderCancelsForAddress')).toBe(1);
        expect(s.count('getOrderDetail')).toBe(0);
        expect(s.count('getOrderLifecycle')).toBe(0);
    });

    it('finds them under the Open filter and finished ones under Filled', async () => {
        const s = harness({ orders: [order('open'), order('complete', { action_index: '701' })] });
        const utils = await mount(MyOrdersView, {}, s);
        const shown = () => [...utils.container.querySelectorAll('[data-order-row]')].map((el) => el.getAttribute('data-order-row').split(':')[1]);
        const choose = async (word) => {
            if (!utils.queryByRole('combobox', { name: 'Status' })) fireEvent.click(utils.getByRole('button', { name: 'Filter orders' }));
            fireEvent.click(utils.getByRole('combobox', { name: 'Status' }));
            fireEvent.click(utils.getByRole('option', { name: word }));
            await settle();
        };
        expect(shown()).toEqual(['701', '700']);
        await choose('Open');
        expect(shown()).toEqual(['700']);
        await choose('Filled');
        expect(shown()).toEqual(['701']);
    });
});

describe('the lifecycle status of a fully taken order', () => {
    const item = (row, matches) => ({ key: 'k', row, fill: { status: 'open', giveRemaining: '0' }, matches });

    it.each([
        ['came second in the match', { give_action_index: '650', get_action_index: '700', give_amount: '500', get_amount: '10.5' }],
        ['came first in the match', { give_action_index: '700', get_action_index: '650', give_amount: '10.5', get_amount: '500' }],
    ])('needs every loaded match settled when the order %s', (_name, own) => {
        const of = (status) => deriveStatus(item(order('open'), [{ ...own, status }]), new Set(), NOW);
        expect(of('valid')).toBe('filled');
        expect(of('pending_coinpay')).toBe('open');
    });

    it('gives way to a cancel and to the creation expiry', () => {
        expect(deriveStatus(item(order('open')), new Set(['k']), NOW)).toBe('cancelled');
        expect(deriveStatus(item(order('open', { expiration: NOW - 1 })), new Set(), NOW)).toBe('expired');
    });
});
