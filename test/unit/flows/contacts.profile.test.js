// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    listContacts,
    saveContact,
    saveContacts,
} from '../../../packages/core/src/flows/contacts.js';

const AT = '2026-11-01T12:00:00.000Z';

function contact(id, overrides = {}) {
    return {
        schemaVersion: 1,
        id,
        name: `Contact ${id}`,
        notes: '',
        entries: [],
        avatarSeed: id,
        createdAt: AT,
        updatedAt: AT,
        ...overrides,
    };
}

function makeVault(initial = []) {
    let rows = initial;
    return {
        contacts: {
            list: vi.fn(async () => rows),
            put: vi.fn(async (record) => {
                rows = [...rows.filter(({ id }) => id !== record.id), record];
            }),
            putMany: vi.fn(async (records) => {
                const ids = new Set(records.map(({ id }) => id));
                rows = [...rows.filter(({ id }) => !ids.has(id)), ...records];
            }),
        },
    };
}

describe('contact profile flows', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-01T12:00:00.000Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('saves and lists a phone-only contact', async () => {
        const vault = makeVault();

        const saved = await saveContact({
            vault,
            input: { name: 'Ada', phones: [{ label: 'mobile', value: ' +1 555 0100 ' }] },
        });

        expect(saved.entries).toEqual([]);
        expect(saved.phones).toEqual([{ label: 'mobile', value: '+1 555 0100' }]);
        await expect(listContacts({ vault })).resolves.toEqual([saved]);
    });

    it('drops only a damaged profile kind when listing', async () => {
        const stored = contact('damaged', {
            phones: [{ label: 'mobile', value: 'x' }],
            emails: [{ label: 'home', value: 'ada@example.com' }],
        });

        await expect(listContacts({ vault: makeVault([stored]) })).resolves.toEqual([contact('damaged', {
            emails: [{ label: 'home', value: 'ada@example.com' }],
        })]);
    });

    it('does not store an empty profile array', async () => {
        const vault = makeVault();
        const saved = await saveContact({
            vault,
            record: contact('empty', {
                entries: [{ chain: 'bitcoin', address: 'bc1qempty', label: '' }],
                phones: [],
            }),
        });

        expect(saved).not.toHaveProperty('phones');
        expect(vault.contacts.put).toHaveBeenCalledWith(saved);
    });

    it('fails only the batch index with a stale expected timestamp', async () => {
        const first = contact('first');
        const second = contact('second');
        const vault = makeVault([first, second]);

        const result = await saveContacts({
            vault,
            records: [
                { ...first, phones: [{ label: 'home', value: '555-0101' }] },
                { ...second, phones: [{ label: 'work', value: '555-0102' }] },
            ],
            expectedUpdatedAt: ['2025-01-01T00:00:00.000Z', AT],
        });

        expect(result.saved.map(({ id }) => id)).toEqual(['second']);
        expect(result.failures).toEqual([{
            index: 0,
            message: 'Contact changed since this screen loaded. Reopen it and try again.',
        }]);
        expect(vault.contacts.putMany).toHaveBeenCalledWith(result.saved);
    });

    it('returns each saved id previous stored record or null', async () => {
        const stored = contact('stored');
        const vault = makeVault([stored]);
        const added = contact('added', { phones: [{ label: 'mobile', value: '555-0103' }] });

        const result = await saveContacts({
            vault,
            records: [{ ...stored, website: 'https://example.com' }, added],
        });

        expect(result.previous).toEqual([stored, null]);
    });

    it('saves 500 profiled records with one putMany', async () => {
        const vault = makeVault();
        const records = Array.from({ length: 500 }, (_, index) => contact(`profile-${index}`, {
            phones: [{ label: 'mobile', value: `555-${String(index).padStart(4, '0')}` }],
        }));

        const result = await saveContacts({ vault, records });

        expect(result.failures).toEqual([]);
        expect(result.saved).toHaveLength(500);
        expect(result.previous).toEqual(Array(500).fill(null));
        expect(vault.contacts.list).toHaveBeenCalledTimes(1);
        expect(vault.contacts.putMany).toHaveBeenCalledTimes(1);
    });
});
