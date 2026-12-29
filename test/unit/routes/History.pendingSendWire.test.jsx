// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pending SENDs exactly as the SDK writes them. The writer drops every empty
// field at the end of an action, so a SEND without a last memo is one field
// shorter than its format. History, its detail, the Cancel warning and the
// notice must read both lengths, and must agree on what they refuse.

import { createRequire } from 'node:module';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { History } from '../../../packages/core/src/shared/routes/History.jsx';
import { describePendingAction } from '../../../packages/core/src/shared/routes/HistoryShared.jsx';
import { NotificationService } from '../../../packages/core/src/notifications/NotificationService.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });

const CHAIN = 'bitcoin-regtest';
const OURS = 'bcrt1qzyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3lgth6c';
const THEIRS = 'bcrt1qyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zs4w3j0';
const OTHER = 'mtkx2FQ7QhPPZmVyLKVWMkfmYmvQRUXCmi';
const TX = 'aa11bb22cc33dd44ee55ff6677889900aabbccddeeff00112233445566778899';

/** The action text the SDK writes for a SEND of `version`. */
const written = (version, params) => sdk.actions.createAction({
    action: 'SEND', params: { VERSION: version, ...params },
}).actionString;

const ONE = { TICK: 'XCHAIN', AMOUNT: '25', DESTINATION: OURS };
const SAME_TICK = [{ AMOUNT: '25', DESTINATION: OURS }, { AMOUNT: '7', DESTINATION: THEIRS }];
const TWO_TICKS = [ONE, { TICK: 'PEPE', AMOUNT: '7', DESTINATION: THEIRS }];
const legs = (memos) => TWO_TICKS.map((leg, i) => ({ ...leg, MEMO: memos[i] }));

const first = (memo = '') => ({ tick: 'XCHAIN', amount: '25', destination: OURS, memo });
const second = (tick, memo = '') => ({ tick, amount: '7', destination: THEIRS, memo });

// label, what the SDK writes, the text expected of it, the outputs it means.
const SENDS = [
    ['v0 without a memo', () => written('0', ONE),
        `SEND|0|XCHAIN|25|${OURS}`, [first()]],
    ['v0 with a memo', () => written('0', { ...ONE, MEMO: 'hi' }),
        `SEND|0|XCHAIN|25|${OURS}|hi`, [first('hi')]],
    ['v1 without a memo', () => written('1', { TICK: 'XCHAIN', LEGS: SAME_TICK }),
        `SEND|1|XCHAIN|25|${OURS}|7|${THEIRS}`, [first(), second('XCHAIN')]],
    ['v1 with a memo', () => written('1', { TICK: 'XCHAIN', LEGS: SAME_TICK, MEMO: 'hi' }),
        `SEND|1|XCHAIN|25|${OURS}|7|${THEIRS}|hi`, [first('hi'), second('XCHAIN', 'hi')]],
    ['v2 without a memo', () => written('2', { LEGS: TWO_TICKS }),
        `SEND|2|XCHAIN|25|${OURS}|PEPE|7|${THEIRS}`, [first(), second('PEPE')]],
    ['v2 with a memo', () => written('2', { LEGS: TWO_TICKS, MEMO: 'hi' }),
        `SEND|2|XCHAIN|25|${OURS}|PEPE|7|${THEIRS}|hi`, [first('hi'), second('PEPE', 'hi')]],
    ['v3 without memos', () => written('3', { LEGS: legs(['', '']) }),
        `SEND|3|XCHAIN|25|${OURS}||PEPE|7|${THEIRS}`, [first(), second('PEPE')]],
    ['v3 with the first memo only', () => written('3', { LEGS: legs(['one', '']) }),
        `SEND|3|XCHAIN|25|${OURS}|one|PEPE|7|${THEIRS}`, [first('one'), second('PEPE')]],
    ['v3 with the last memo only', () => written('3', { LEGS: legs(['', 'two']) }),
        `SEND|3|XCHAIN|25|${OURS}||PEPE|7|${THEIRS}|two`, [first(), second('PEPE', 'two')]],
    ['v3 with both memos', () => written('3', { LEGS: legs(['one', 'two']) }),
        `SEND|3|XCHAIN|25|${OURS}|one|PEPE|7|${THEIRS}|two`, [first('one'), second('PEPE', 'two')]],
];

const REFUSED = [
    ['v0, a memo holding a pipe', `SEND|0|XCHAIN|25|${OURS}|a|b`],
    ['v0, a pipe after the memo', `SEND|0|XCHAIN|25|${OURS}|hi|`],
    ['v0, two pipes at the end', `SEND|0|XCHAIN|25|${OURS}||`],
    ['v0, no destination', 'SEND|0|XCHAIN|25'],
    ['v0, an empty destination', 'SEND|0|XCHAIN|25|'],
    ['v0, an empty destination before a memo', 'SEND|0|XCHAIN|25||hi'],
    ['v0, an empty amount', `SEND|0|XCHAIN||${OURS}`],
    ['v0, the amount left out', `SEND|0|XCHAIN|${OURS}`],
    ['v0, an empty tick', `SEND|0||25|${OURS}`],
    ['v0, an empty tick before a memo', `SEND|0||25|${OURS}|hi`],
    ['v0, the tick left out', `SEND|0|25|${OURS}|hi`],
    ['v1, a memo holding a pipe', `SEND|1|XCHAIN|25|${OURS}|7|${THEIRS}|a|b`],
    ['v1, the last destination left out', `SEND|1|XCHAIN|25|${OURS}|7`],
    ['v1, an empty last destination', `SEND|1|XCHAIN|25|${OURS}|7|`],
    ['v1, an empty last destination before a memo', `SEND|1|XCHAIN|25|${OURS}|7||hi`],
    ['v2, a memo holding a pipe', `SEND|2|XCHAIN|25|${OURS}|PEPE|7|${THEIRS}|a|b`],
    ['v2, the last destination left out', `SEND|2|XCHAIN|25|${OURS}|PEPE|7`],
    ['v2, an empty second tick', `SEND|2|XCHAIN|25|${OURS}||7|${THEIRS}`],
    ['v2, one output only', `SEND|2|XCHAIN|25|${OURS}`],
    ['v3, a first memo holding a pipe', `SEND|3|XCHAIN|25|${OURS}|a|b|PEPE|7|${THEIRS}`],
    ['v3, a last memo holding a pipe', `SEND|3|XCHAIN|25|${OURS}|one|PEPE|7|${THEIRS}|a|b`],
    ['v3, the first memo left out', `SEND|3|XCHAIN|25|${OURS}|PEPE|7|${THEIRS}`],
    ['v3, the first memo left out before a last memo', `SEND|3|XCHAIN|25|${OURS}|PEPE|7|${THEIRS}|two`],
    ['an unknown version', `SEND|4|XCHAIN|25|${OURS}`],
];

const describeData = (data) => describePendingAction({ action: 'SEND', pending: { data } });

/** Every notice raised for one frame about OURS. */
async function noticesFor(frame, address = OURS) {
    let emit;
    const notify = vi.fn(async () => true);
    const service = new NotificationService({
        getActiveAddresses: async () => [{ address, chainId: CHAIN, label: 'Bitcoin', network: 'regtest' }],
        getSdkForChain: () => ({
            connectWs: async () => {},
            disconnectWs: () => {},
            onAddress: (_address, callback) => { emit = callback; return () => {}; },
        }),
        getSettings: async () => ({ notifications: { incomingReceipts: true, txConfirmations: true } }),
        notify,
    });
    await service.start();
    emit({ timestamp: Date.now(), ...frame });
    await new Promise((resolve) => setTimeout(resolve, 0));
    service.stop();
    return notify.mock.calls.map(([notice]) => notice);
}

const incomingFrame = (data) => ({
    type: 'MEMPOOL_ACTION',
    data: { tx_hash: TX, source: THEIRS, action: 'SEND', data, destinations: [OURS] },
});

function mountHistory({ data, incoming, replaceTx, own = [OURS], record = {} }) {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: own.map((address) => ({ address })) }),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        getLinksForAddress: vi.fn().mockResolvedValue([]),
        getAddressMempool: vi.fn(async ({ address }) => [{
            tx_hash: TX,
            source: incoming ? THEIRS : OURS,
            action: 'SEND',
            data,
            first_seen: Math.floor(Date.now() / 1000) - 30,
            destinations: [incoming ? address : THEIRS],
        }]),
        getPendingTxsForAddress: vi.fn().mockResolvedValue(incoming ? [] : [{
            id: 'ptx-1',
            chain: 'BTC',
            network: 'regtest',
            fromAddress: OURS,
            toAddress: THEIRS,
            action: 'SEND',
            actionSummary: 'Send 25 XCHAIN',
            txid: TX,
            status: 'broadcast',
            createdAt: new Date(Date.now() - 60000).toISOString(),
            broadcastAt: new Date(Date.now() - 50000).toISOString(),
            mempoolSeenAt: null,
            rbfReplacement: null,
            rbf: true,
            hasStoredPlan: true,
            tick: 'XCHAIN',
            amount: '25',
            ...record,
        }]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
        getMultisigReceiveAddress: vi.fn().mockRejectedValue(new Error('none')),
        getSettings: vi.fn().mockResolvedValue({}),
        listContacts: vi.fn().mockResolvedValue([]),
        getActionByIndex: vi.fn().mockResolvedValue(null),
        ...(replaceTx ? { replaceTx } : {}),
    };
    return render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(History, { walletId: 'w1', accountId: 'a1' }),
        ),
    );
}

async function seenRow(view) {
    await waitFor(() => expect(view.container.querySelector('[data-pending-state="seen"]')).toBeTruthy());
    return view.container.querySelector('[data-pending-state="seen"]').closest('button');
}

/** The row's amount and the detail's decoded lines, as read on screen. */
async function screenTextOf(options) {
    const view = mountHistory(options);
    const row = await seenRow(view);
    const amount = view.container.querySelector('[data-pending-amount]')?.textContent ?? null;
    fireEvent.click(row);
    const panel = within(screen.getByRole('region', { name: 'Transaction details' }))
        .getByRole('region', { name: 'Pending transaction' });
    const lines = within(panel).queryAllByRole('listitem').map((line) => line.textContent.split(' to ')[0]);
    return { amount, panel: panel.textContent, lines };
}

afterEach(() => {
    cleanup();
    try { window.localStorage.clear(); } catch { /* jsdom without storage */ }
});

describe('a pending SEND as the SDK writes it', () => {
    it.each(SENDS)('%s: the SDK writes this text', (_label, write, text) => {
        expect(write()).toBe(text);
    });

    it.each(SENDS)('%s: History reads every output', (_label, write, _text, outputs) => {
        const described = describeData(write());
        expect(described.kind).toBe('send');
        expect(described.outputs).toEqual(outputs);
    });

    it.each(SENDS)('%s: the notice names what was paid to us', async (_label, write) => {
        const [notice, ...more] = await noticesFor(incomingFrame(write()));
        expect(more).toEqual([]);
        expect(notice.title).toBe('25 XCHAIN pending');
    });

    it('means the same with the empty last memo written out', () => {
        for (const [, write, , outputs] of SENDS.filter(([label]) => label.includes('without'))) {
            expect(describeData(`${write()}|`).outputs).toEqual(outputs);
        }
    });

    it('names our own confirmed send when the frame carries the action text', async () => {
        const [notice] = await noticesFor({
            type: 'NEW_ACTION',
            data: {
                action_index: 9, tx_hash: TX, source: OURS, action: 'SEND',
                data: written('0', { ...ONE, DESTINATION: THEIRS }), destinations: [THEIRS],
            },
        });
        expect(notice.title).toBe('25 XCHAIN confirmed');
    });
});

describe('a pending SEND the wallet must not read', () => {
    it.each(REFUSED)('%s: History shows the plain segments', (_label, data) => {
        const described = describeData(data);
        expect(described.kind).toBe('segments');
        expect(described.outputs).toEqual([]);
        expect(described.segments).toEqual(data.split('|'));
    });

    it.each(REFUSED)('%s: the notice names no amount', async (_label, data) => {
        const [notice] = await noticesFor(incomingFrame(data));
        expect(notice.title).toBe('Payment pending');
    });
});

describe('a SEND without a memo on screen', () => {
    it('shows an incoming payment as it shows one with a memo', async () => {
        const plain = await screenTextOf({ data: written('0', ONE), incoming: true });
        cleanup();
        const withMemo = await screenTextOf({ data: written('0', { ...ONE, MEMO: 'hi' }), incoming: true });
        expect(plain.amount).toBe('receiving +25 XCHAIN');
        expect(plain.amount).toBe(withMemo.amount);
        expect(plain.panel).toContain('+25 XCHAIN to ');
        expect(withMemo.panel).toContain('hi');
        expect(plain.panel).not.toContain("doesn't read Send data");
    });

    it('shows our own send, and what Cancel would drop, once the network reports it', async () => {
        const replaceTx = vi.fn(async () => ({
            originalFee: '0.00001', replacementFee: '0.00003', feeIncrease: '0.00002',
        }));
        const { amount } = await screenTextOf({
            data: written('0', { ...ONE, DESTINATION: THEIRS }), incoming: false, replaceTx,
        });
        expect(amount).toBe('sending -25 XCHAIN');

        fireEvent.click(screen.getByRole('button', { name: /^Cancel transaction/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Cancel this transaction?' });
        expect(dialog.textContent).toContain(`Cancel drops this XChain send of 25 XCHAIN to ${THEIRS.slice(0, 6)}…${THEIRS.slice(-6)}.`);
        expect(replaceTx).toHaveBeenCalledTimes(1);
        expect(replaceTx.mock.calls[0][0]).toMatchObject({ strategy: 'cancel', preview: true });
    });
});

/** A SEND of 25, then 7, to the two given addresses, in version `v`. */
const pays = (v, [a, b], memo) => {
    const tail = memo ? `|${memo}` : '';
    if (v === 1) return `SEND|1|XCHAIN|25|${a}|7|${b}${tail}`;
    if (v === 2) return `SEND|2|XCHAIN|25|${a}|PEPE|7|${b}${tail}`;
    return `SEND|3|XCHAIN|25|${a}|${memo}|PEPE|7|${b}${tail}`;
};

// version, memo, the token of the second output
const FORMS = [1, 2, 3].flatMap((v) => ['', 'hi'].map((memo) => [v, memo, v === 1 ? 'XCHAIN' : 'PEPE']));

describe('a payment to us among other recipients', () => {
    describe.each(FORMS)('SEND v%i, memo "%s"', (v, memo, second) => {
        it.each([
            ['first', [OURS, THEIRS], 'receiving +25 XCHAIN', ['+25 XCHAIN', `7 ${second}`], '25 XCHAIN pending'],
            ['last', [THEIRS, OURS], `receiving +7 ${second}`, ['25 XCHAIN', `+7 ${second}`], `7 ${second} pending`],
            ['twice', [OURS, OURS], `receiving +25 XCHAIN, +7 ${second}`, ['+25 XCHAIN', `+7 ${second}`], `25 XCHAIN and 7 ${second} pending`],
            ['not at all', [THEIRS, OTHER], null, ['25 XCHAIN', `7 ${second}`], 'Payment pending'],
        ])('names only our amounts when we are paid %s', async (_who, to, row, lines, title) => {
            const data = pays(v, to, memo);
            const seen = await screenTextOf({ data, incoming: true });
            expect(seen.amount).toBe(row);
            expect(seen.lines.map((line) => line.trim())).toEqual(lines);
            const [notice] = await noticesFor(incomingFrame(data));
            expect(notice.title).toBe(title);
        });

        it('shows every output of our own send, also one that pays ourselves', async () => {
            for (const to of [[THEIRS, OTHER], [OURS, THEIRS], [OURS, OURS]]) {
                const seen = await screenTextOf({ data: pays(v, to, memo), incoming: false });
                expect(seen.amount).toBe(`sending -25 XCHAIN, -7 ${second}`);
                expect(seen.lines.map((line) => line.trim())).toEqual(['-25 XCHAIN', `-7 ${second}`]);
                cleanup();
            }
        });
    });

    it('counts both amounts when two of our addresses are paid', async () => {
        const seen = await screenTextOf({ data: pays(1, [OURS, OTHER], ''), incoming: true, own: [OURS, OTHER] });
        expect(seen.amount).toBe('receiving +25 XCHAIN, +7 XCHAIN');
        expect(seen.lines.map((line) => line.trim())).toEqual(['+25 XCHAIN', '+7 XCHAIN']);
    });

    it('knows our segwit address in capitals, and tells older addresses apart by case', async () => {
        const upper = await screenTextOf({ data: pays(1, [THEIRS, OURS.toUpperCase()], ''), incoming: true });
        expect(upper.amount).toBe('receiving +7 XCHAIN');
        cleanup();
        const twin = await screenTextOf({
            data: pays(1, [OTHER, OTHER.toLowerCase()], ''), incoming: true, own: [OTHER],
        });
        expect(twin.amount).toBe('receiving +25 XCHAIN');
        expect(twin.lines.map((line) => line.trim())).toEqual(['+25 XCHAIN', '7 XCHAIN']);
        const [notice] = await noticesFor({
            type: 'MEMPOOL_ACTION',
            data: {
                tx_hash: TX, source: THEIRS, action: 'SEND',
                data: pays(1, [OTHER.toLowerCase(), OTHER], ''), destinations: [OTHER],
            },
        }, OTHER);
        expect(notice.title).toBe('7 XCHAIN pending');
    });

    // No SEND format has three outputs, so nothing may be read out of the text.
    it.each([
        ['first', [OURS, THEIRS, OTHER]], ['last', [THEIRS, OTHER, OURS]],
        ['twice', [OURS, THEIRS, OURS]], ['not at all', [THEIRS, OTHER, THEIRS]],
    ].flatMap(([who, to]) => ['', '|hi'].map((memo) => [who, memo, to])))(
        'names no amount in a three-output text that pays us %s (memo "%s")', async (_who, memo, to) => {
            const data = `SEND|1|XCHAIN|25|${to[0]}|7|${to[1]}|9|${to[2]}${memo}`;
            const seen = await screenTextOf({ data, incoming: true });
            expect(seen.amount).toBeNull();
            expect(seen.panel).not.toContain('+');
            const [notice] = await noticesFor(incomingFrame(data));
            expect(notice.title).toBe('Payment pending');
        },
    );
});

describe('a token whose name only looks like another', () => {
    it.each(['PEPE\u212a', 'T\u0131P', 'CA\u017fH', '\ufb01X'])('%s keeps its own characters everywhere', async (tick) => {
        const data = `SEND|0|${tick}|25|${OURS}`;
        const seen = await screenTextOf({ data, incoming: true });
        expect(seen.amount).toBe(`receiving +25 ${tick}`);
        expect(seen.lines.map((line) => line.trim())).toEqual([`+25 ${tick}`]);
        const [notice] = await noticesFor(incomingFrame(data));
        expect(notice.title).toBe(`25 ${tick} pending`);
    });
});

describe('the Cancel warning for a send to several recipients', () => {
    it.each(FORMS)('SEND v%i, memo "%s": uses the general sentence, not the first pair', async (v, memo) => {
        const replaceTx = vi.fn(async () => ({
            originalFee: '0.00001', replacementFee: '0.00003', feeIncrease: '0.00002',
        }));
        await screenTextOf({ data: pays(v, [THEIRS, OTHER], memo), incoming: false, replaceTx });
        fireEvent.click(screen.getByRole('button', { name: /^Cancel transaction/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Cancel this transaction?' });
        expect(dialog.textContent).toContain('Cancel drops this XChain send.');
        expect(dialog.textContent).not.toContain('25 XCHAIN');
        expect(dialog.textContent).not.toContain(THEIRS.slice(-6));
    });
});
