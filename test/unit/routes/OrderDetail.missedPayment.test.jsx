// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The order page's notice for a buyer who did not pay in time. It shows on
// the wallet's own open order that sells for coin, once the network lists one
// of the order's matches as closed without a payment and none as still owed,
// and in no other case.
// The unpaid matches come from the shell's own payments scan; the page adds
// at most one read, the matches of the order's receiving address.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act as domAct, cleanup, render, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { useMessaging } from '../../../packages/core/src/shared/useMessaging.js';
import { CoinpayObligationsProvider } from '../../../packages/core/src/shared/hooks/useCoinpayObligations.js';
import { OrderDetail } from '../../../packages/core/src/shared/routes/OrderDetail.jsx';
import { markOrderCancelBroadcast, orderKey } from '../../../packages/core/src/shared/utils/orderCancelMarks.js';

const CHAIN = 'dogecoin-testnet';
const OWN = 'ndDEAAyn7DcGeaQ6chBWH2vaSdYAXVGNhc';
const OWN_TWO = 'neTwoAyn7DcGeaQ6chBWH2vaSdYAXVGNhc';
const OTHER = 'nk6y8sMqJ4wHTf9xvBqhZ2rGnM3cV5wXyz';
const NOW = Math.floor(Date.now() / 1000);
const TEXT = 'A buyer did not pay in time. Cancel this order, then place a new one for what is left.';

const order = (state = {}, extra = {}) => ({
    action_index: '700', source: OWN, get_address: OWN, tx_hash: 'ab'.repeat(32),
    give_tick: 'DOGESWAP', give_coin: 'DOGE', give_amount: '500', give_ownership: 0,
    get_tick: null, get_coin: 'DOGE', get_amount: '10.5', get_ownership: 0,
    expiration: NOW + 3600, block_index: '67882087', status: 'valid',
    ...extra,
    state: { status: 'open', give_remaining: '200', get_remaining: '4.2', expiration: String(NOW + 3600), expiry_status: 'open', ...state },
});
const payment = (index, status, extra = {}) => ({
    action_index: String(index), payer_address: OTHER, payee_address: OWN, coin: 'DOGE',
    coin_amount: '6.3', expiration: NOW - 600, coinpay_status: status, ...extra,
});
// The match row reads pending whatever became of its payment.
const match = (index, extra = {}) => ({
    action_index: String(index), give_action_index: '650', get_action_index: '700',
    give_amount: '300', get_amount: '6.3', status: 'pending_coinpay', ...extra,
});
const page = (rows, total = rows.length) => ({ data: rows, total });

function harness({
    detail = order(), addresses = [OWN], payments = [payment(810, 'expired')],
    matches = [match(810)], cancels = [], methods = {},
} = {}) {
    const calls = [];
    const target = {
        getAddressesByChain: () => ({ [CHAIN]: addresses.map((address) => ({ id: address, address })) }),
        getOrderDetail: () => detail,
        getOrderCancelsForAddress: () => page(cancels),
        getCoinpayObligationsForAddress: ({ address }) => page(payments
            .filter((p) => p.payer_address === address || p.payee_address === address)),
        getOrderLifecycle: () => page(matches),
        listAlertInbox: () => [],
        ...methods,
    };
    const messaging = new Proxy(target, {
        get: (t, prop) => (args) => {
            calls.push({ method: String(prop), args });
            return Promise.resolve().then(() => (prop in t ? t[prop](args) : {}));
        },
    });
    // A filled order's page reads the recent matches of all orders; only the address read is this notice's.
    const matchReads = () => calls.filter((c) => c.method === 'getOrderLifecycle' && c.args.type === 'address');
    return { messaging, calls, matchReads };
}

async function settle() {
    await domAct(async () => { for (let i = 0; i < 64; i += 1) await Promise.resolve(); });
}

const tree = (messaging, { scan = true, actionIndex = '700' } = {}) => {
    const detail = React.createElement(OrderDetail, { walletId: 'w', chainId: CHAIN, actionIndex, onBack() {} });
    return React.createElement(MessagingProvider, { shell: 'web', messaging }, scan
        ? React.createElement(CoinpayObligationsProvider, { walletId: 'w' }, detail)
        : detail);
};

async function open(setup, options) {
    const utils = render(tree(setup.messaging, options));
    await settle();
    return utils;
}

const notice = (utils) => utils.queryByTestId('order-missed-payment');
const cancelRow = (utils) => utils.queryByRole('button', { name: /^Cancel order/ });

afterEach(() => cleanup());

describe('the notice for a buyer who did not pay in time', () => {
    it('stands right under Cancel, leaves Cancel as it is and adds no button', async () => {
        const plain = await open(harness({ payments: [] }));
        const cancelText = cancelRow(plain).textContent;
        const buttons = plain.getAllByRole('button').length;
        expect(notice(plain)).toBeNull();
        cleanup();

        const utils = await open(harness());
        expect(notice(utils)).toHaveTextContent(TEXT);
        const actions = utils.getByRole('list', { name: 'Order actions' });
        expect(within(actions).getAllByRole('listitem').at(-1)).toContainElement(cancelRow(utils));
        expect(actions.nextElementSibling).toBe(notice(utils));
        expect(cancelRow(utils).textContent).toBe(cancelText);
        expect(utils.getAllByRole('button')).toHaveLength(buttons);
    });

    it.each([
        ['the order came second in the match', [match(810)]],
        ['the order came first in the match', [match(810, { give_action_index: '700', get_action_index: '650' })]],
    ])('shows when %s', async (_name, matches) => {
        expect(notice(await open(harness({ matches })))).not.toBeNull();
    });

    it('shows on an order whose whole give is taken, under its Cancel', async () => {
        const utils = await open(harness({
            detail: order({ give_remaining: '0', get_remaining: '0' }),
            matches: [match(810, { give_amount: '500', get_amount: '10.5' })],
        }));
        expect(cancelRow(utils)).not.toBeNull();
        expect(utils.getByRole('list', { name: 'Order actions' }).nextElementSibling).toBe(notice(utils));
    });

    it('follows the order\'s own receiving address when it names another one of the wallet', async () => {
        const setup = harness({
            addresses: [OWN, OWN_TWO],
            detail: order({}, { get_address: OWN_TWO }),
            payments: [payment(810, 'expired', { payee_address: OWN_TWO })],
        });
        expect(notice(await open(setup))).not.toBeNull();
        expect(setup.matchReads().map((c) => c.args.query)).toEqual([OWN_TWO]);
    });

    it.each(['0.00000001', '10', '92233720368.54775807', undefined])('shows whatever the amount owed was: %s', async (coin_amount) => {
        expect(notice(await open(harness({ payments: [payment(810, 'expired', { coin_amount })] })))).not.toBeNull();
    });

    it('shows once for several matches of which some were not paid', async () => {
        const setup = harness({
            payments: [payment(812, 'expired'), payment(811, 'expired'), payment(810, 'fulfilled')],
            matches: [match(812), match(811), match(810, { status: 'valid' })],
        });
        const utils = await open(setup);
        expect(utils.getAllByText(TEXT)).toHaveLength(1);
        expect(setup.matchReads()).toHaveLength(1);
    });

    it.each([
        ['is cut off after this match', () => page([match(810)], 101)],
        ['does not say how long it is', () => [match(810)]],
    ])('shows when the match list %s', async (_name, getOrderLifecycle) => {
        expect(notice(await open(harness({ methods: { getOrderLifecycle } })))).not.toBeNull();
    });

    it('shows beside a payment still owed on another order', async () => {
        const setup = harness({
            payments: [payment(811, 'pending_coinpay'), payment(810, 'expired')],
            matches: [match(811, { get_action_index: '701' }), match(810)],
        });
        expect(notice(await open(setup))).not.toBeNull();
    });
});

describe('no notice', () => {
    it.each([
        ['while the payment window is open', [payment(810, 'pending_coinpay', { expiration: NOW + 600 })]],
        ['past the deadline until the network closes the match', [payment(810, 'pending_coinpay')]],
        ['when the payment arrived', [payment(810, 'fulfilled')]],
        ['when the row carries no status', [payment(810, undefined)]],
        ['when this wallet was the one to pay', [payment(810, 'expired', { payer_address: OWN, payee_address: OTHER })]],
        ['when there was no coin match', []],
    ])('%s, and no matches are read', async (_name, payments) => {
        const setup = harness({ payments });
        const utils = await open(setup);
        expect(cancelRow(utils)).not.toBeNull();
        expect(notice(utils)).toBeNull();
        expect(setup.matchReads()).toHaveLength(0);
    });

    it.each([
        ['another person\'s order', { detail: order({}, { source: OTHER }) }],
        ['an order with an applied cancel', { cancels: [{ order_action_index: '700', source: OWN, status: 'valid' }] }],
        ['a cancelled order', { detail: order({ status: 'cancelled' }) }],
        ['an order being cancelled', { detail: order({ status: 'cancelling' }) }],
        ['a finished order', { detail: order({ status: 'complete', give_remaining: '0' }) }],
        ['an expired order', { detail: order({ status: 'expired' }) }],
        ['an order past its expiry', { detail: order({ expiry_status: 'expired' }) }],
        ['an order that buys with coin', { detail: order({}, { give_tick: '', get_tick: 'DOGESWAP' }) }],
        ['an order for another token', { detail: order({}, { get_tick: 'PEPE' }) }],
        ['an order paid to an address outside this wallet', { detail: order({}, { get_address: OTHER }) }],
    ])('on %s, and no matches are read', async (_name, options) => {
        const setup = harness(options);
        const utils = await open(setup);
        expect(utils.queryByRole('heading', { name: 'Order Detail' })).not.toBeNull();
        expect(utils.queryByRole('region', { name: 'Order' })).not.toBeNull();
        expect(notice(utils)).toBeNull();
        expect(setup.matchReads()).toHaveLength(0);
    });

    it('once a cancel of this order was sent from here', async () => {
        const setup = harness();
        // Sent cancels are kept per client, as the page receives it.
        let client;
        const Client = () => { client = useMessaging().messaging; return null; };
        const probe = render(React.createElement(MessagingProvider, { shell: 'web', messaging: setup.messaging }, React.createElement(Client)));
        probe.unmount();
        const utils = await open(setup);
        expect(notice(utils)).not.toBeNull();
        markOrderCancelBroadcast(client, orderKey(CHAIN, '700'));
        utils.rerender(tree(setup.messaging));
        await settle();
        expect(cancelRow(utils)).toBeNull();
        expect(notice(utils)).toBeNull();
    });

    it.each([
        ['the unpaid match belongs to another order', { matches: [match(810, { get_action_index: '701' })] }],
        ['only another match of this order is listed', { matches: [match(811)] }],
        ['another payment of this order is still owed', {
            payments: [payment(811, 'pending_coinpay'), payment(810, 'expired')], matches: [match(811), match(810)],
        }],
        ['the match list is cut off before this match', { methods: { getOrderLifecycle: () => page([match(811, { get_action_index: '701' })], 101) } }],
        ['the match list is cut off before an owed payment', {
            payments: [payment(810, 'expired'), payment(809, 'pending_coinpay')],
            methods: { getOrderLifecycle: () => page([match(810)], 101) },
        }],
        ['the match list cannot be read', { methods: { getOrderLifecycle: () => { throw new Error('offline'); } } }],
        ['the payment list is cut off', { methods: { getCoinpayObligationsForAddress: () => ({ ...page([payment(810, 'expired')], 2000), truncated: true }) } }],
        ['the payment list cannot be read', { methods: { getCoinpayObligationsForAddress: () => { throw new Error('offline'); } } }],
    ])('when %s, and the page still offers its actions', async (_name, options) => {
        const utils = await open(harness(options));
        expect(cancelRow(utils)).not.toBeNull();
        expect(notice(utils)).toBeNull();
    });
});

describe('a late answer', () => {
    it('leaves the page usable, then adds the notice under rows that keep their place', async () => {
        let answer;
        const utils = await open(harness({ methods: { getOrderLifecycle: () => new Promise((resolve) => { answer = resolve; }) } }));
        const before = utils.getAllByRole('button');
        expect(cancelRow(utils)).not.toBeNull();
        expect(notice(utils)).toBeNull();
        answer(page([match(810)]));
        await settle();
        expect(notice(utils)).not.toBeNull();
        expect(utils.getAllByRole('button')).toEqual(before);
    });

    it('for the order left behind says nothing on the next one', async () => {
        let answer;
        const setup = harness({
            methods: {
                getOrderDetail: ({ actionIndex }) => order({}, { action_index: actionIndex }),
                getOrderLifecycle: vi.fn()
                    .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }))
                    .mockImplementation(() => page([match(810)])),
            },
        });
        const utils = await open(setup);
        utils.rerender(tree(setup.messaging, { actionIndex: '701' }));
        await settle();
        answer(page([match(810)]));
        await settle();
        expect(cancelRow(utils)).not.toBeNull();
        expect(notice(utils)).toBeNull();
    });
});

describe('reads', () => {
    it.each([1, 60])('adds one read, the matches of the receiving address, for %i unpaid matches', async (n) => {
        const indexes = Array.from({ length: n }, (_, i) => 810 + i);
        const setup = harness({ payments: indexes.map((i) => payment(i, 'expired')), matches: indexes.map((i) => match(i)) });
        expect(notice(await open(setup))).not.toBeNull();
        expect(setup.matchReads().map((c) => c.args)).toEqual([{ chainId: CHAIN, kind: 'matches', query: OWN, type: 'address' }]);
        expect(setup.calls.filter((c) => c.method === 'getCoinpayObligationsForAddress')).toHaveLength(1);
        expect(setup.calls.filter((c) => c.method === 'getOrderDetail')).toHaveLength(1);
    });

    it('starts no payments scan of its own where the shell runs none', async () => {
        const setup = harness();
        expect(notice(await open(setup, { scan: false }))).toBeNull();
        expect(setup.calls.some((c) => c.method === 'getCoinpayObligationsForAddress')).toBe(false);
        expect(setup.matchReads()).toHaveLength(0);
    });
});
