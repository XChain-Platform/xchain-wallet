// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// A wallet that restarts right after a send, with the real send, records and
// background: it waits for that send's change instead of building on its coin.

import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom brings its own typed arrays, which the SDK's byte checks refuse.
vi.hoisted(() => { globalThis.Uint8Array = Object.getPrototypeOf(Buffer); });

import { advance, offline, PASSWORD, siteSendWorld } from '../../helpers/siteSendWorld.jsx';

let w;
beforeEach(async () => {
    offline();
    w = await siteSendWorld();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    await w.afterASend();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('a restart right after a send', () => {
    beforeEach(() => w.startBackground());

    it('waits for the change, then sends from it', async () => {
        const reply = await w.request();
        const view = await w.show();
        expect(view.waiting()).toBe(true);
        w.listChange();
        await advance(10_000);
        expect(view.waiting()).toBe(false);
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(w.sent[1].spends).toBe(w.sent[0].txid);
    });

    it('refuses an approval over the spent coin before it signs', async () => {
        const reply = await w.request();
        await w.broker.resolve(w.windows.at(-1).id, { approved: true, walletId: w.walletId, password: PASSWORD });
        await advance(1_000);
        expect(reply.answer).toMatchObject({ ok: false });
        expect(w.sent).toHaveLength(1);
    });

    it.each(['failed', 'rbf-replaced', 'indexed'])('no longer waits once the record reads %s', async (status) => {
        const [record] = await w.vault.pendingTxs.findBy('status', 'broadcast');
        await w.vault.pendingTxs.put({ ...record, status });
        await w.request();
        expect((await w.show()).waiting()).toBe(false);
    });
});
