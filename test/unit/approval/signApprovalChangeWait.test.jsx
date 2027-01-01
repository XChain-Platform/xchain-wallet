// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// A site asks for a transaction right after the wallet's last one, while the
// change of that one is not listed yet.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';

// jsdom brings its own typed arrays, which the SDK's byte checks refuse.
vi.hoisted(() => { globalThis.Uint8Array = Object.getPrototypeOf(Buffer); });

import { setLocale } from '../../../packages/core/src/i18n/index.js';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { createWebApprovalAdapter } from '../../../packages/web/src/approvalAdapter.js';
import { isMessageAllowedFromSender } from '../../../packages/extension/src/bridge/publicSurface.js';
import {
    advance, CHAIN, offline, ONE, payee, siteSendWorld, TWO,
} from '../../helpers/siteSendWorld.jsx';

const GAVE_UP = "Your last transaction was sent, but its change isn't ready to spend yet. Wait a minute and try again. Nothing was signed or sent.";
const REJECTED = { ok: false, error: { code: 'USER_REJECTED' } };
const decisions = (w) => w.messages.filter((message) => message.type === 'approval.resolve');

let w;
beforeEach(async () => {
    offline();
    w = await siteSendWorld();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    await w.afterASend();
    w.messages.length = 0;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('control: an approval given while the change is missing signs nothing and leaves the request open', async () => {
    const reply = await w.request();
    const { id } = w.windows.at(-1);
    const result = { approved: true, walletId: w.walletId, password: 'site-change-password', shownNetworkFeeSats: '1000' };
    expect(await w.call('approval.resolve', { id, result })).toMatchObject({ ok: false, error: { name: 'RequestChangedError' } });
    await advance(1_000);
    expect(reply.answer).toBeUndefined();
    expect(w.broker.fetch(id)).not.toBeNull();
    expect(w.sent).toHaveLength(1);
});

describe('a site request while the change is missing', () => {
    it('waits in the window, asks for the approval afterwards and sends once', async () => {
        const reply = await w.request();
        const view = await w.show();
        expect(view.waiting()).toBe(true);
        await advance(58_000);
        expect(view.waiting()).toBe(true);
        expect(reply.answer).toBeUndefined();

        w.listChange();
        await advance(10_000);
        expect(view.waiting()).toBe(false);
        expect(decisions(w)).toEqual([]);
        expect(w.sent).toHaveLength(1);
        expect(view.screen.getByTestId('confirm-reject')).toHaveFocus();

        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true, result: { ok: true, txid: w.sent[1].txid } });
        expect(w.sent).toHaveLength(2);
        expect(w.sent[1].spends).toBe(w.sent[0].txid);
    });

    it('gives up after about 75 s, tells the person only, and a new tap waits again', async () => {
        const reply = await w.request();
        const view = await w.show();
        await advance(74_000);
        expect(view.waiting()).toBe(true);
        await advance(3_000);
        expect(view.waiting()).toBe(false);
        expect(view.screen.getByTestId('change-not-ready')).toHaveTextContent(GAVE_UP);
        expect(reply.answer).toBeUndefined();

        await view.approve();
        expect(view.waiting()).toBe(true);
        expect(decisions(w)).toEqual([]);
        fireEvent.click(view.screen.getByTestId('change-wait').querySelector('button'));
        await advance();
        expect(reply.answer).toMatchObject(REJECTED);
        expect(w.sent).toHaveLength(1);
    });
});

it.each([
    ['SWEEP', { VERSION: '0', DESTINATION: payee(3) }],
    ['ISSUE', { VERSION: '0', TICK: 'GOLD', DESCRIPTION: 'gold' }],
    ['BROADCAST', { VERSION: '0', MESSAGE: 'hello' }],
])('a %s from a site waits too', async (action, params) => {
    const before = w.windows.length;
    const reply = await w.ask(action, params);
    expect(reply.answer).toBeUndefined();
    expect(w.windows).toHaveLength(before + 1);
    expect((await w.show()).waiting()).toBe(true);
});

it('the window says it in the language of the wallet', async () => {
    await setLocale('es');
    try {
        await w.request();
        const view = await w.show();
        expect(view.text()).toContain('Esperando el cambio de tu última transacción. Suele tardar menos de un minuto.');
        await advance(77_000);
        expect(view.screen.getByTestId('change-not-ready')).toHaveTextContent('Tu última transacción se envió, pero su cambio aún no se puede gastar.');
    } finally {
        await setLocale('en');
    }
});

describe('nothing is signed that the person has not seen', () => {
    it('a tap that runs into the wait approves nothing: the new values need a new password and a new tap', async () => {
        // The window opens over a free coin, and another send takes it.
        w.listChange();
        w.balance = '0.98';
        const reply = await w.request();
        const view = await w.show();
        expect(view.waiting()).toBe(false);
        const before = view.balanceAfter();
        expect(before).toMatch(/^0\.9/);
        const other = await w.request(payee(4), TWO);
        await (await w.show()).approve();
        expect(other.answer).toMatchObject({ ok: true });
        w.messages.length = 0;

        await view.approve();
        expect(view.waiting()).toBe(true);
        expect(decisions(w)).toEqual([]);
        w.balance = '0.5';
        w.listChange();
        await advance(20_000);
        expect(view.waiting()).toBe(false);
        expect(view.balanceAfter()).toMatch(/^0\.4/);
        expect(view.password()).toBe('');
        view.press();
        await advance(5_000);
        expect(decisions(w)).toEqual([]);
        expect(reply.answer).toBeUndefined();

        await view.approve();
        expect(decisions(w)).toHaveLength(1);
        expect(reply.answer).toMatchObject({ ok: true });
        expect(w.sent).toHaveLength(3);
    });
});

describe('each request is sent at most once', () => {
    it('pressing again and again after the wait', async () => {
        await w.request();
        const view = await w.show();
        w.listChange();
        await advance(10_000);
        view.type();
        for (let i = 0; i < 5; i += 1) view.press();
        await advance(5_000);
        expect(decisions(w)).toHaveLength(1);
        expect(w.sent).toHaveLength(2);
    });

    it('a closed window ends the wait, and nothing is built later', async () => {
        const reply = await w.request();
        const view = await w.show();
        view.entry.close();
        w.closedByPerson(view.entry.windowId);
        w.listChange();
        const built = w.builds.length;
        await advance(120_000);
        expect(reply.answer).toMatchObject(REJECTED);
        expect(w.builds).toHaveLength(built);
        expect(w.sent).toHaveLength(1);
    });

    it('a background that starts again knows no request, so an approval sends nothing', async () => {
        await w.request();
        const view = await w.show();
        w.startBackground();
        w.listChange();
        await advance(20_000);
        expect(view.waiting()).toBe(false);
        await view.approve();
        expect(w.sent).toHaveLength(1);
        expect(view.text()).toMatch(/interrupted|expired|again/i);
    });

    it('a page that asks twice gets two windows, and the second payment goes out only after two approvals', async () => {
        const [one, two] = [await w.request(), await w.request()];
        const [first, second] = [await w.show(w.windows.at(-2)), await w.show(w.windows.at(-1))];
        expect([first.waiting(), second.waiting()]).toEqual([true, true]);
        w.listChange();
        await advance(10_000);
        await first.approve();
        expect(one.answer).toMatchObject({ ok: true });
        expect(two.answer).toBeUndefined();
        await second.approve();
        expect(second.waiting()).toBe(true);
        expect(w.sent).toHaveLength(2);
        w.listChange();
        await advance(10_000);
        expect(w.sent).toHaveLength(2);
        await second.approve();
        expect(w.sent).toHaveLength(2);
        expect(two.answer).toBeUndefined();
        expect(second.screen.getByTestId('approval-paid-before')).toHaveTextContent('The same payment already went out');
        await second.approve();
        expect(two.answer).toMatchObject({ ok: true });
        expect(w.sent.map((tx) => tx.spends)).toEqual(['aa'.repeat(32), w.sent[0].txid, w.sent[1].txid]);
    });

    it('two sites approved at the same moment spend the change once', async () => {
        const replies = [await w.request(payee(5), ONE), await w.request(payee(6), TWO)];
        const views = [await w.show(w.windows.at(-2)), await w.show(w.windows.at(-1))];
        w.listChange();
        await advance(10_000);
        views.forEach((view) => view.type());
        views.forEach((view) => view.press());
        await advance(5_000);
        expect(w.sent).toHaveLength(2);
        expect(replies.filter((reply) => reply.answer?.ok)).toHaveLength(1);
    });

    it('a device that slept past the limit approves nothing on waking', async () => {
        const reply = await w.request();
        const view = await w.show();
        w.listChange();
        vi.setSystemTime(Date.now() + 3_600_000);
        await advance(10_000);
        expect(view.waiting()).toBe(false);
        expect(view.screen.getByTestId('change-not-ready')).toBeInTheDocument();
        expect(decisions(w)).toEqual([]);
        expect(reply.answer).toBeUndefined();
        expect(w.sent).toHaveLength(1);
    });
});

describe('a change of state during the wait ends the request as before', () => {
    it.each([
        ['the site is disconnected', async () => w.call('sites.delete', { id: (await w.vault.connectedSites.list()).find((site) => site.origin === ONE).id })],
        ['the site is blocked', () => w.call('sites.block', { origin: ONE })],
        ['the network is switched', () => w.call('settings.update', { patch: { activeNetwork: 'testnet' } })],
        ['another wallet is selected', async () => {
            await w.vault.wallets.put({ ...await w.vault.wallets.get(w.walletId), id: 'second-wallet', name: 'Second' });
            expect(await w.call('wallet.setActive', { walletId: 'second-wallet' })).toMatchObject({ ok: true });
        }],
        ['the wallet is locked, which cancels every open request', () => w.broker.cancelAll()],
    ])('%s', async (_name, change) => {
        const reply = await w.request();
        const view = await w.show();
        expect(view.waiting()).toBe(true);
        await change();
        await advance();
        expect(reply.answer).toMatchObject(REJECTED);
        expect(view.entry.open).toBe(false);
        w.listChange();
        await advance(120_000);
        expect(w.sent).toHaveLength(1);
    });

    it('the account is removed', async () => {
        const reply = await w.request();
        const view = await w.show();
        expect(view.waiting()).toBe(true);
        for (const row of await w.vault.addresses.list()) await w.vault.addresses.delete(row.id);
        w.listChange();
        await advance(10_000);
        expect(reply.answer).toMatchObject(REJECTED);
        expect(view.entry.open).toBe(false);
        expect(w.sent).toHaveLength(1);
    });
});

describe('a site request that waits', () => {
    it('the window still ends after five minutes, whatever is pressed', async () => {
        const reply = await w.request();
        const view = await w.show();
        for (let i = 0; i < 3; i += 1) {
            await advance(80_000);
            await view.approve();
            expect(view.waiting()).toBe(true);
        }
        await advance(60_000);
        expect(reply.answer).toMatchObject(REJECTED);
        expect(view.entry.open).toBe(false);
        expect(w.sent).toHaveLength(1);
    });

    it('opens no window beyond the request limit while others wait', async () => {
        const before = w.windows.length;
        const replies = [];
        for (let i = 0; i < 7; i += 1) replies.push(await w.request());
        expect(w.windows.length - before).toBe(5);
        for (const entry of w.windows.slice(before)) expect((await w.show(entry)).waiting()).toBe(true);
        await advance(70_000);
        expect(w.windows.length - before).toBe(5);
        expect(replies.slice(5).map((reply) => reply.answer?.error?.code)).toEqual(['THROTTLED', 'THROTTLED']);
    });

    it('cannot ask whether change is missing, and the window learns yes or no for its own request only', async () => {
        const page = { origin: ONE, url: `${ONE}/` };
        expect(isMessageAllowedFromSender('utxos.changePending', page, 'wallet-id')).toBe(false);
        await w.request();
        const { id } = w.windows.at(-1);
        expect(await w.call('utxos.changePending', { id })).toEqual({ ok: true, result: { changePending: true } });
        for (const request of [{}, { id: 'unknown' }, { chainId: CHAIN, address: w.own }]) {
            expect(await w.call('utxos.changePending', request)).toEqual({ ok: true, result: { changePending: false } });
        }
    });
});

it('the second action of one batch waits in its own window and is sent on its own approval', async () => {
    w.listChange();
    const action = (to) => ({
        chainId: CHAIN, from: w.own, action: 'SEND', params: { TICK: 'BTC', AMOUNT: '0.01', DESTINATION: to },
    });
    const reply = await w.page('bridge.parallel', { actions: [action(payee(7)), action(payee(8))] });
    const first = await w.show();
    expect(first.waiting()).toBe(false);
    await first.approve();
    expect(w.sent).toHaveLength(2);

    const second = await w.show();
    expect(second.entry).not.toBe(first.entry);
    expect(second.waiting()).toBe(true);
    await advance(20_000);
    expect(w.sent).toHaveLength(2);
    w.listChange();
    await advance(10_000);
    expect(w.sent).toHaveLength(2);
    await second.approve();
    expect(reply.answer.result.map((row) => row.ok)).toEqual([true, true]);
    expect(w.sent.map((tx) => tx.spends)).toEqual(['aa'.repeat(32), w.sent[0].txid, w.sent[1].txid]);
});

// Last, because it puts the web wallet's approval messages in place of the extension's.
it('the approval messages of the web wallet wait the same way', async () => {
    const send = async (type, request) => {
        w.messages.push({ type });
        const answer = await w.call(type, request);
        if (!answer.ok) throw Object.assign(new Error(answer.error.message), answer.error);
        return answer.result;
    };
    injectApprovalAdapter(createWebApprovalAdapter(send));
    const reply = await w.request();
    const view = await w.show();
    expect(view.waiting()).toBe(true);
    w.listChange();
    await advance(10_000);
    expect(view.waiting()).toBe(false);
    expect(decisions(w)).toEqual([]);
    await view.approve();
    expect(reply.answer).toMatchObject({ ok: true });
    expect(w.sent).toHaveLength(2);
});
