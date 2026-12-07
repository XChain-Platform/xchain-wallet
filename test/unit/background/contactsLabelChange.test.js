// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

const AT = '2026-11-01T00:00:00.000Z';

function contact(id, name, entries = [], profile = {}) {
    return {
        schemaVersion: 1,
        id,
        name,
        notes: '',
        entries,
        avatarSeed: entries[0]?.address ?? '',
        createdAt: AT,
        updatedAt: AT,
        ...profile,
    };
}

function entry(address) {
    return { chain: 'bitcoin', address, label: '' };
}

function hostWithContacts(initial = []) {
    const rows = new Map(initial.map((record) => [record.id, structuredClone(record)]));
    const contacts = {
        get: vi.fn(async (id) => (rows.has(id) ? structuredClone(rows.get(id)) : null)),
        list: vi.fn(async () => [...rows.values()].map((record) => structuredClone(record))),
        put: vi.fn(async (record) => { rows.set(record.id, structuredClone(record)); }),
        putMany: vi.fn(async (records) => {
            for (const record of records) rows.set(record.id, structuredClone(record));
        }),
    };
    const vault = {
        contacts,
        settings: { get: vi.fn(async () => ({ privacy: { labelsSurviveRestore: false } })) },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {},
        sdkRegistry: {},
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return { host, contacts };
}

async function request(host, type, request) {
    const response = await host.handle({ type, request });
    expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
    return response.result;
}

async function changeCount(host) {
    const status = await request(host, 'wallet.labelSyncStatus', {});
    return status.changeCount;
}

afterEach(() => {
    vi.useRealTimers();
});

describe('contact label-sync projection changes', () => {
    it('does not note a phone-only edit', async () => {
        vi.useFakeTimers();
        const stored = contact('ada', 'Ada', [entry('bc1qada')]);
        const { host, contacts } = hostWithContacts([stored]);

        await request(host, 'contacts.save', {
            record: { ...stored, phones: [{ label: 'mobile', value: '555-0100' }] },
        });

        expect(await changeCount(host)).toBe(0);
        expect(contacts.get).toHaveBeenCalledWith('ada');
    });

    it('notes a rename once', async () => {
        vi.useFakeTimers();
        const stored = contact('ada', 'Ada', [entry('bc1qada')]);
        const { host } = hostWithContacts([stored]);

        await request(host, 'contacts.save', { record: { ...stored, name: 'Ada Lovelace' } });

        expect(await changeCount(host)).toBe(1);
    });

    it('does not note a new phone-only contact', async () => {
        vi.useFakeTimers();
        const { host } = hostWithContacts();

        await request(host, 'contacts.save', {
            record: contact('grace', 'Grace', [], {
                phones: [{ label: 'work', value: '555-0101' }],
            }),
        });

        expect(await changeCount(host)).toBe(0);
    });

    it('notes one renamed contact in a 20-record import with one list read', async () => {
        vi.useFakeTimers();
        const stored = contact('stored', 'Stored', [entry('bc1qstored')]);
        const { host, contacts } = hostWithContacts([stored]);
        const records = [
            { ...stored, name: 'Stored Renamed' },
            ...Array.from({ length: 19 }, (_, index) => contact(`phone-${index}`, `Phone ${index}`, [], {
                phones: [{ label: 'mobile', value: `555-${String(index).padStart(4, '0')}` }],
            })),
        ];

        const result = await request(host, 'contacts.saveMany', { records });

        expect(result.saved).toHaveLength(20);
        expect(result).not.toHaveProperty('previous');
        expect(await changeCount(host)).toBe(1);
        expect(contacts.list).toHaveBeenCalledTimes(1);
    });
});
