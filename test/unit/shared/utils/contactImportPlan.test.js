// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { saveContacts } from '../../../../packages/core/src/flows/contacts.js';
import {
    planContactImport,
    recordsForImport,
} from '../../../../packages/core/src/shared/utils/contactImportPlan.js';

const entry = (address) => ({ chain: 'bitcoin', address, label: '' });
const NOW = '2026-12-01T12:00:00.000Z';
const saved = (id, name, extra = {}) => ({
    schemaVersion: 1, id, name, notes: '', entries: [], avatarSeed: id, createdAt: NOW, updatedAt: NOW, ...extra,
});
const card = (name, extra = {}) => ({ name, notes: '', entries: [], kept: 0, dropped: 0, ...extra });
const ids = () => {
    let next = 0;
    return () => `new-${++next}`;
};
const vaultWith = (initial) => {
    let rows = initial;
    return {
        contacts: {
            list: vi.fn(async () => rows),
            putMany: vi.fn(async (records) => {
                const replaced = new Set(records.map(({ id }) => id));
                rows = [...rows.filter(({ id }) => !replaced.has(id)), ...records];
            }),
        },
    };
};

describe('planContactImport', () => {
    it('plans New, Merge and Duplicate rows', () => {
        const ada = saved('ada', 'Ada', { phones: [{ label: 'home', value: '555 0100' }] });
        const plan = planContactImport([ada], [
            card('Grace'),
            card('Ada', { emails: [{ label: 'work', value: 'ada@example.com' }], kept: 1 }),
            card('Ada', { phones: [{ label: 'mobile', value: '(555) 0100' }], kept: 1 }),
        ]);
        expect(plan.map((row) => row.status)).toEqual(['New', 'Merge', 'Duplicate']);
        expect(plan.map((row) => row.include)).toEqual([true, true, false]);
    });

    it('lets a crypto match beat a name match and offers Keep both only by name', () => {
        const alice = saved('alice', 'Alice');
        const bob = saved('bob', 'Bob', { entries: [entry('held')] });
        const [row] = planContactImport([alice, bob], [card('Alice', { entries: [entry('held')], kept: 1 })]);
        expect(row).toMatchObject({ target: bob, matchedBy: 'address', choice: 'merge', canKeepBoth: false });
        expect(planContactImport([alice], [card('Alice')])[0].canKeepBoth).toBe(true);
    });

    it('merges a second card for one person into the first card', () => {
        const first = card('Ada', { phones: [{ label: 'home', value: '555 0100' }], kept: 1 });
        const [, second] = planContactImport([], [first, card('Ada', {
            emails: [{ label: 'home', value: 'ada@example.com' }], kept: 1,
        })]);
        expect(second).toMatchObject({ status: 'Merge', target: first, matchedBy: 'name', include: true });
        expect(second.added.emails).toBe(1);
    });

    it('drops an address held by another contact', () => {
        const ada = saved('ada', 'Ada', { entries: [entry('primary')] });
        const owner = saved('owner', 'Owner', { entries: [entry('held')] });
        const candidate = card('Ada', { entries: [entry('primary'), entry('held')], kept: 2 });
        const [row] = planContactImport([ada, owner], [candidate]);
        expect(row).toMatchObject({ status: 'Merge', target: ada, droppedAddresses: 1, kept: 1, dropped: 1 });
        expect(row.added.entries).toEqual([]);
    });

    it('does not match two people by postal address', () => {
        const postalAddresses = [{ label: 'home', street: '1 Main St' }];
        const plan = planContactImport([], [card('Ada', { postalAddresses }), card('Grace', { postalAddresses })]);
        expect(plan.map((row) => row.status)).toEqual(['New', 'New']);
    });

    it('matches NFKC names after removing blank glyphs and joiners', () => {
        const [row] = planContactImport([saved('ada', 'Ada')], [card(`A\u200C\u2800da`)]);
        expect(row).toMatchObject({ status: 'Duplicate', matchedBy: 'name' });
    });

    it('makes a differing birthday a Merge with one dropped', () => {
        const [row] = planContactImport([saved('ada', 'Ada', { birthday: '1815-12-10' })], [
            card('Ada', { birthday: '1816-12-10', kept: 1 }),
        ]);
        expect(row).toMatchObject({ status: 'Merge', conflicts: ['birthday'], kept: 0, dropped: 1 });
    });

    it('starts an address-adding saved-contact Merge excluded', () => {
        const [row] = planContactImport([saved('ada', 'Ada')], [card('Ada', { entries: [entry('new')], kept: 1 })]);
        expect(row).toMatchObject({ status: 'Merge', addsAddress: true, include: false });
    });

    it('plans 500 candidates against 1,000 contacts in under 200 ms', () => {
        const existing = Array.from({ length: 1_000 }, (_, i) => saved(String(i), `Person ${i}`, { entries: [entry(`a${i}`)] }));
        const candidates = Array.from({ length: 500 }, (_, i) => card(`Person ${i}`, { phones: [{ label: 'home', value: `555${i}` }] }));
        const started = performance.now();
        expect(planContactImport(existing, candidates)).toHaveLength(500);
        expect(performance.now() - started).toBeLessThan(200);
    });

    it('builds records that save Keep both and a within-file merge', async () => {
        const existing = [saved('ada', 'Ada'), saved('ada-2', 'Ada (2)')];
        const plan = planContactImport(existing, [
            card('Grace', { phones: [{ label: 'home', value: '555 0100' }] }),
            card('Grace', { emails: [{ label: 'work', value: 'grace@example.com' }] }),
            card('Ada', { emails: [{ label: 'home', value: 'ada@example.com' }] }),
        ]);
        plan[2].choice = 'new';
        const prepared = recordsForImport(plan, { now: NOW, makeId: ids(), photos: [] });
        const result = await saveContacts({ vault: vaultWith(existing), ...prepared });
        expect(result.failures).toEqual([]);
        expect(result.saved.at(-2)).toMatchObject({
            name: 'Grace', phones: [{ value: '555 0100' }], emails: [{ value: 'grace@example.com' }],
        });
        expect(result.saved.at(-1).name).toBe('Ada (3)');
    });

    it('folds two saved-target merges cumulatively', async () => {
        const existing = [saved('ada', 'Ada')];
        const plan = planContactImport(existing, [
            card('Ada', { phones: [{ label: 'home', value: '555 0100' }] }),
            card('Ada', { emails: [{ label: 'home', value: 'ada@example.com' }] }),
        ]);
        const prepared = recordsForImport(plan, { now: NOW, makeId: ids() });
        const result = await saveContacts({ vault: vaultWith(existing), ...prepared });
        expect(result.failures).toEqual([]);
        expect(result.saved.at(-1)).toMatchObject({
            id: 'ada', phones: [{ value: '555 0100' }], emails: [{ value: 'ada@example.com' }],
        });
        expect(prepared.expectedUpdatedAt).toEqual([NOW, NOW]);
    });

    it('turns a follower New when its in-file target is excluded', async () => {
        const plan = planContactImport([], [
            card('Ada', { phones: [{ label: 'home', value: '555 0100' }] }),
            card('Ada', { emails: [{ label: 'home', value: 'ada@example.com' }] }),
        ]);
        plan[0].include = false;
        const prepared = recordsForImport(plan, { now: NOW, makeId: ids() });
        const result = await saveContacts({ vault: vaultWith([]), ...prepared });
        expect(result.failures).toEqual([]);
        expect(result.saved).toHaveLength(1);
        expect(result.saved[0]).toMatchObject({ name: 'Ada', emails: [{ value: 'ada@example.com' }] });
        expect(result.saved[0]).not.toHaveProperty('phones');
    });

    it('carries the planned version into a saved-target conflict check', async () => {
        const original = saved('ada', 'Ada');
        const plan = planContactImport([original], [card('Ada', {
            emails: [{ label: 'home', value: 'ada@example.com' }],
        })]);
        const prepared = recordsForImport(plan, { now: NOW, makeId: ids() });
        const edited = { ...original, updatedAt: '2026-12-01T12:01:00.000Z' };
        const result = await saveContacts({ vault: vaultWith([edited]), ...prepared });
        expect(result.failures).toEqual([{
            index: 0,
            message: 'Contact changed since this screen loaded. Reopen it and try again.',
        }]);
    });

    it('stops adding photos at 3 MB of text', () => {
        const candidates = Array.from({ length: 49 }, (_, index) => card(`Person ${index}`, {
            photo: { type: 'image/png', base64: 'source' },
        }));
        const photo = `data:image/png;base64,${'A'.repeat(65_512)}`;
        const result = recordsForImport(planContactImport([], candidates), {
            now: NOW, makeId: ids(), photos: Array(49).fill(photo),
        });
        expect(result.records.filter((record) => record.look?.image)).toHaveLength(48);
        expect(result.photosDropped).toBe(1);
    });

    it('throws a typed error when record JSON passes 6 MB', () => {
        const candidates = Array.from({ length: 3_100 }, (_, index) => card(`Person ${index}`, {
            notes: 'n'.repeat(2_000),
        }));
        expect(() => recordsForImport(planContactImport([], candidates), {
            now: NOW, makeId: ids(),
        })).toThrow(expect.objectContaining({ code: 'tooLarge' }));
    });
});
