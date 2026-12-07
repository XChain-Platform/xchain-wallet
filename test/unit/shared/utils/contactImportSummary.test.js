// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { planContactImport } from '../../../../packages/core/src/shared/utils/contactImportPlan.js';
import {
    importPlanSummary,
    importSaveCounts,
} from '../../../../packages/core/src/shared/utils/contactImportSummary.js';

const NOW = '2026-12-01T12:00:00.000Z';
const saved = (id, name, extra = {}) => ({
    schemaVersion: 1, id, name, notes: '', entries: [], avatarSeed: id, createdAt: NOW, updatedAt: NOW, ...extra,
});
const card = (name, extra = {}) => ({ name, notes: '', entries: [], kept: 0, dropped: 0, ...extra });
const summarize = (plan) => {
    const before = structuredClone(plan);
    const summary = importPlanSummary(plan);
    expect(structuredClone(plan)).toEqual(before);
    return summary;
};
const saveCounts = (result, options) => {
    const before = structuredClone(result);
    const summary = importSaveCounts(result, options);
    expect(result).toEqual(before);
    return summary;
};

describe('contact import summary', () => {
    it('counts planned statuses and fields', () => {
        const existing = [
            saved('ada', 'Ada'),
            saved('grace', 'Grace', { phones: [{ label: 'home', value: '555 0100' }] }),
        ];
        const plan = planContactImport(existing, [
            card('Katherine', { kept: 2, dropped: 1 }),
            card('Ada', { phones: [{ label: 'work', value: '555 0101' }], kept: 1 }),
            card('Grace', { phones: [{ label: 'mobile', value: '(555) 0100' }], kept: 1 }),
        ]);
        const expected = {
            found: 3,
            added: 1,
            merged: 1,
            saved: 1,
            kept: plan.reduce((total, row) => total + row.kept, 0),
            dropped: plan.reduce((total, row) => total + row.dropped, 0),
        };
        expect(summarize(plan)).toEqual(expected);

        const excluded = structuredClone(plan);
        excluded[0].include = false;
        expect(summarize(excluded)).toEqual(expected);
    });

    it('includes a birthday conflict in dropped fields', () => {
        const existing = [saved('ada', 'Ada', { birthday: '1815-12-10' })];
        const withoutBirthday = planContactImport(existing, [card('Ada', { kept: 1 })]);
        const withBirthday = planContactImport(existing, [card('Ada', { birthday: '1816-12-10', kept: 1 })]);
        expect(summarize(withBirthday).dropped).toBe(summarize(withoutBirthday).dropped + 1);
    });

    it.each([
        planContactImport([], []),
        null,
        undefined,
    ])('answers zeros for an absent plan', (plan) => {
        expect(summarize(plan)).toEqual({ found: 0, added: 0, merged: 0, saved: 0, kept: 0, dropped: 0 });
    });

    it('counts saved records, failures and dropped photos', () => {
        const result = { saved: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], failures: [{ index: 3 }] };
        expect(saveCounts(result, { photosDropped: 2 })).toEqual({ imported: 3, failed: 1, dropped: 2 });
    });

    it.each([-1, 1.5, 'x'])('rejects an invalid dropped-photo count', (photosDropped) => {
        expect(saveCounts({ saved: [], failures: [] }, { photosDropped })).toEqual({
            imported: 0,
            failed: 0,
            dropped: 0,
        });
    });

    it('answers zeros for a null save result', () => {
        expect(saveCounts(null)).toEqual({ imported: 0, failed: 0, dropped: 0 });
    });
});
