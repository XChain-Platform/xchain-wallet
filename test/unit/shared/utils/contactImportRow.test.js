// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    planContactImport,
    recordsForImport,
} from '../../../../packages/core/src/shared/utils/contactImportPlan.js';
import {
    importRowAddedCount,
    importRowChoices,
    withImportRowChange,
} from '../../../../packages/core/src/shared/utils/contactImportRow.js';

const NOW = '2026-12-01T12:00:00.000Z';
const entry = (address) => ({ chain: 'bitcoin', address, label: '' });
const saved = (id, name, extra = {}) => ({
    schemaVersion: 1, id, name, notes: '', entries: [], avatarSeed: id, createdAt: NOW, updatedAt: NOW, ...extra,
});
const card = (name, extra = {}) => ({ name, notes: '', entries: [], kept: 0, dropped: 0, ...extra });

describe('contactImportRow', () => {
    it('counts added profile fields without addresses or a photo', () => {
        const [row] = planContactImport([], [card('Ada', {
            entries: [entry('bc1ada')],
            phones: [
                { label: 'home', value: '555 0100' },
                { label: 'work', value: '555 0101' },
            ],
            emails: [{ label: 'home', value: 'ada@example.com' }],
            website: 'https://example.com',
            photo: { type: 'image/png', base64: 'AA==' },
        })]);

        expect(importRowAddedCount(row)).toBe(4);
        expect(importRowAddedCount()).toBe(0);
    });

    it('offers choices according to the match kind', () => {
        const ada = saved('ada', 'Ada', { entries: [entry('bc1ada')] });
        const [nameMatch] = planContactImport([ada], [card('Ada')]);
        const [addressMatch] = planContactImport([ada], [card('Grace', { entries: [entry('bc1ada')] })]);
        const [newCard] = planContactImport([ada], [card('Katherine')]);

        expect(importRowChoices(nameMatch)).toEqual(['merge', 'new']);
        expect(importRowChoices(addressMatch)).toEqual(['merge']);
        expect(importRowChoices(newCard)).toEqual([]);
    });

    it('turns on a Duplicate row without mutating the plan or its rows', () => {
        const ada = saved('ada', 'Ada', { phones: [{ label: 'home', value: '555 0100' }] });
        const plan = planContactImport([ada], [
            card('Ada', { phones: [{ label: 'mobile', value: '(555) 0100' }] }),
            card('Grace'),
        ]);
        const originalRow = plan[0];
        const otherRow = plan[1];
        Object.freeze(originalRow);
        Object.freeze(otherRow);
        Object.freeze(plan);

        const changed = withImportRowChange(plan, 0, { include: true });

        expect(changed).not.toBe(plan);
        expect(changed[0]).not.toBe(originalRow);
        expect(changed[0]).toMatchObject({ status: 'Duplicate', include: true });
        expect(changed[1]).toBe(otherRow);
        expect(plan[0]).toBe(originalRow);
        expect(originalRow.include).toBe(false);
    });

    it('keeps private planning metadata when choosing a new contact', () => {
        const existing = [saved('ada', 'Ada Lovelace'), saved('ada-2', 'Ada Lovelace (2)')];
        const plan = planContactImport(existing, [card('Ada Lovelace', {
            phones: [{ label: 'home', value: '555 0100' }],
        })]);

        const changed = withImportRowChange(plan, 0, { choice: 'new' });
        const prepared = recordsForImport(changed, { now: NOW, makeId: () => 'new-1' });

        expect(changed[0]).toMatchObject({ status: 'Merge', include: true, choice: 'new' });
        expect(prepared.records[0].name).toBe('Ada Lovelace (3)');
    });

    it('returns the original plan for invalid changes', () => {
        const ada = saved('ada', 'Ada', { entries: [entry('bc1ada')] });
        const namePlan = planContactImport([ada], [card('Ada')]);
        const addressPlan = planContactImport([ada], [card('Grace', { entries: [entry('bc1ada')] })]);

        expect(withImportRowChange(addressPlan, 0, { choice: 'new' })).toBe(addressPlan);
        expect(withImportRowChange(namePlan, 0, { choice: 'keepBoth' })).toBe(namePlan);
        expect(withImportRowChange(namePlan, 0, { include: 'yes' })).toBe(namePlan);
        expect(withImportRowChange(namePlan, 9, { include: true })).toBe(namePlan);
        expect(withImportRowChange(namePlan, 0, { status: 'New' })).toBe(namePlan);
    });
});
