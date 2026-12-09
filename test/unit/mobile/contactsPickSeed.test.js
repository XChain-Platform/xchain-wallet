// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import {
    dataInsertArgs,
    rawContactDeleteArgs,
    rawContactInsertArgs,
    rawContactQueryArgs,
    removePickContact,
    seedPickContact,
} from '../../../packages/mobile/scripts/contacts-pick-fixture.js';

function queryOutput(...ids) {
    return ids.map((id, index) => `Row: ${index} _id=${id}`).join('\n');
}

function scriptedRun(queryOutputs) {
    const outputs = [...queryOutputs];
    return vi.fn(async (args) => (
        args[2] === 'query' ? outputs.shift() : ''
    ));
}

describe('contacts pick fixture lifecycle', () => {
    it('identifies and populates the one raw contact added by the insert', async () => {
        const run = scriptedRun([
            queryOutput(3, 7),
            queryOutput(3, 7, 12),
        ]);

        await expect(seedPickContact(run)).resolves.toBe(12);
        expect(run.mock.calls.map(([args]) => args)).toEqual([
            rawContactQueryArgs(),
            rawContactInsertArgs(),
            rawContactQueryArgs(),
            ...dataInsertArgs(12),
        ]);
        expect(run).toHaveBeenCalledTimes(7);
        for (const args of run.mock.calls.slice(3).map(([args]) => args)) {
            expect(args).toContain('raw_contact_id:i:12');
        }
    });

    it.each([
        ['no new id', queryOutput(3, 7), []],
        ['two new ids', queryOutput(3, 7, 12, 15), [12, 15]],
    ])('rejects when the second query finds %s', async (_label, secondQuery, newIds) => {
        const run = scriptedRun([queryOutput(3, 7), secondQuery]);

        await expect(seedPickContact(run)).rejects.toThrow(`[${newIds.join(', ')}]`);
        expect(run.mock.calls.map(([args]) => args)).toEqual([
            rawContactQueryArgs(),
            rawContactInsertArgs(),
            rawContactQueryArgs(),
        ]);
    });

    it('deletes the identified raw contact when a data insert rejects', async () => {
        const insertError = new Error('third data insert failed');
        const expectedDataArgs = dataInsertArgs(12);
        let dataInsertCount = 0;
        const run = vi.fn(async (args) => {
            if (args[2] === 'query') {
                return run.mock.calls.filter(([callArgs]) => callArgs[2] === 'query').length === 1
                    ? queryOutput(3, 7)
                    : queryOutput(3, 7, 12);
            }
            if (args.includes('raw_contact_id:i:12') && ++dataInsertCount === 3) {
                throw insertError;
            }
            return '';
        });

        await expect(seedPickContact(run)).rejects.toBe(insertError);
        expect(run.mock.calls.map(([args]) => args)).toEqual([
            rawContactQueryArgs(),
            rawContactInsertArgs(),
            rawContactQueryArgs(),
            expectedDataArgs[0],
            expectedDataArgs[1],
            expectedDataArgs[2],
            rawContactDeleteArgs(12),
        ]);
        expect(run.mock.calls.at(-1)[0]).toContain("'_id=12'");
    });

    it('removes one validated raw contact', async () => {
        const run = vi.fn(async () => '');

        await expect(removePickContact(run, 12)).resolves.toBeUndefined();
        expect(run).toHaveBeenCalledOnce();
        expect(run).toHaveBeenCalledWith(rawContactDeleteArgs(12));
        expect(run.mock.calls[0][0]).toContain("'_id=12'");
    });

    it('rejects an unsafe raw contact id before calling the runner', async () => {
        const run = vi.fn(async () => '');

        await expect(removePickContact(run, '12 OR 1=1')).rejects.toThrow(TypeError);
        expect(run).not.toHaveBeenCalled();
    });
});
