// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { keepStoredProfiles } from '../../../../packages/core/src/shared/utils/contactReimportProfile.js';

describe('keepStoredProfiles', () => {
    it('keeps stored profile fields and look when the imported record has none', () => {
        const phones = [{ label: 'mobile', value: '555-010-0000' }];
        const emails = [{ label: 'home', value: 'alice@example.com' }];
        const look = { image: 'data:image/png;base64,AAAA' };
        const records = [{ id: 'alice', name: 'Alice' }];
        const stored = [{ id: 'alice', phones, emails, look }];

        expect(keepStoredProfiles(records, stored)).toEqual([
            { id: 'alice', name: 'Alice', phones, emails, look },
        ]);
    });

    it('leaves a record with its own profile key unchanged', () => {
        const phones = [{ label: 'work', value: '555-010-0001' }];
        const record = { id: 'alice', phones };
        const stored = [{
            id: 'alice',
            phones: [{ label: 'mobile', value: '555-010-0000' }],
            emails: [{ label: 'home', value: 'alice@example.com' }],
            look: { image: 'stored' },
        }];

        const [result] = keepStoredProfiles([record], stored);
        expect(result).toBe(record);
        expect(result).toEqual({ id: 'alice', phones });
    });

    it('keeps a record own look while restoring stored profile fields', () => {
        const look = { image: 'imported' };
        const storedPhones = [{ label: 'mobile', value: '555-010-0000' }];

        expect(keepStoredProfiles([{ id: 'alice', look }], [
            { id: 'alice', phones: storedPhones, look: { image: 'stored' } },
        ])).toEqual([{ id: 'alice', phones: storedPhones, look }]);
    });

    it('leaves an unknown id and a null entry unchanged', () => {
        const unknown = { id: 'unknown', name: 'Unknown' };
        const records = [unknown, null];
        const result = keepStoredProfiles(records, [{ id: 'alice', phones: [] }]);

        expect(result).not.toBe(records);
        expect(result[0]).toBe(unknown);
        expect(result[1]).toBeNull();
    });

    it('mutates neither input', () => {
        const records = [{ id: 'alice', name: 'Alice' }];
        const stored = [{
            id: 'alice',
            phones: [{ label: 'mobile', value: '555-010-0000' }],
            emails: [{ label: 'home', value: 'alice@example.com' }],
            look: { image: 'stored' },
        }];
        const recordsCopy = structuredClone(records);
        const storedCopy = structuredClone(stored);

        keepStoredProfiles(records, stored);

        expect(records).toEqual(recordsCopy);
        expect(stored).toEqual(storedCopy);
    });
});
