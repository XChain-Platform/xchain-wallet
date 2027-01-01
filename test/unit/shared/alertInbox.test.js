// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createAlertInbox } from '../../../packages/core/src/shared/alertInbox.js';

function memoryStorage() {
    const values = new Map();
    return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
}

const alert = (id, at = 1) => ({ id, type: 'activity', title: `Title ${id}`, message: `Message ${id}`, at, read: false });

describe('alertInbox', () => {
    it('records, deduplicates by id, and keeps only the newest capped rows', async () => {
        const inbox = createAlertInbox(memoryStorage(), { limit: 2 });
        await inbox.record(alert('one', 1));
        await inbox.record(alert('two', 2));
        await inbox.record(alert('one', 3));
        await inbox.record(alert('three', 4));

        expect((await inbox.list()).map((row) => row.id)).toEqual(['three', 'one']);
        expect((await inbox.list()).filter((row) => row.id === 'one')).toHaveLength(1);
    });

    it('marks one or every row read and reports the unread count', async () => {
        const inbox = createAlertInbox(memoryStorage());
        await inbox.record(alert('one'));
        await inbox.record(alert('two', 2));
        expect(await inbox.unreadCount()).toBe(2);
        await inbox.markRead('one');
        expect(await inbox.unreadCount()).toBe(1);
        await inbox.markAllRead();
        expect(await inbox.unreadCount()).toBe(0);
    });

    it('records a derived alert on its first read and keeps the wording of the latest one', async () => {
        const inbox = createAlertInbox(memoryStorage());
        await inbox.markRead('unread-messages');
        expect(await inbox.list()).toEqual([]);

        const read = (message, at) => ({ id: 'unread-messages', type: 'messages', title: 'Unread messages', message, at });
        await inbox.markRead('unread-messages', read('1 conversation', 5));
        await inbox.markRead('unread-messages', read('3 conversations', 9));
        expect(await inbox.list()).toEqual([{ ...read('3 conversations', 9), read: true }]);

        // An alert named for another id never lands on this row.
        await inbox.markRead('unread-messages', { ...read('wrong', 10), id: 'other' });
        expect(await inbox.list()).toEqual([{ ...read('3 conversations', 9), read: true }]);
    });

    it('keeps a stored row\'s attention marker when the page marks it read', async () => {
        const inbox = createAlertInbox(memoryStorage());
        const pay = { ...alert('pay'), type: 'payments', attention: 'autopay-cannot-sign' };
        await inbox.record(pay);
        const { attention: _attention, ...shown } = pay;
        await inbox.markRead('pay', shown);
        expect(await inbox.list()).toEqual([{ ...pay, read: true }]);
    });

    it('round trips persisted rows through a fresh inbox instance', async () => {
        const storage = memoryStorage();
        const first = createAlertInbox(storage);
        await first.record(alert('saved', 10));
        await first.markRead('saved');

        expect(await createAlertInbox(storage).list()).toEqual([{ ...alert('saved', 10), read: true }]);
    });

    it('keeps the recognized Payment due attention marker and drops unknown markers', async () => {
        const inbox = createAlertInbox(memoryStorage());
        await inbox.record({ ...alert('pay'), type: 'payments', attention: 'autopay-cannot-sign' });
        await inbox.record({ ...alert('other'), attention: 'unknown-marker' });

        expect(await inbox.list()).toEqual([
            alert('other'),
            { ...alert('pay'), type: 'payments', attention: 'autopay-cannot-sign' },
        ]);
    });
});
