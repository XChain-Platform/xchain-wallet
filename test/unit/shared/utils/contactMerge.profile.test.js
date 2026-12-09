// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    emailKey,
    mergeContactGroup,
    phoneKey,
    postalKey,
    withProfileAdded,
} from '../../../../packages/core/src/shared/utils/contactMerge.js';

const base = { id: 'a', name: 'Alice', notes: '', entries: [] };

describe('profile keys', () => {
    it('normalises phone, email and postal identity', () => {
        expect(phoneKey({ value: '+1 (555) 010-0000' })).toBe('15550100000');
        expect(emailKey({ value: ' A@B.Com ' })).toBe('a@b.com');
        expect(postalKey({ label: 'home', recipient: 'X', street: ' 1  Main ST ', country: 'US' }))
            .toBe(postalKey({ label: 'work', recipient: 'Y', street: '1 main st', country: 'us' }));
    });
});

describe('withProfileAdded', () => {
    it('never overwrites website, birthday or a non-empty note, and names each conflict', () => {
        const contact = { ...base, website: 'https://a.example', birthday: '1990-01-02', notes: 'mine' };
        const { record, conflicts, added } = withProfileAdded(contact, {
            website: 'https://b.example', birthday: '1991-03-04', notes: 'theirs',
        });
        expect(record).toMatchObject({ website: 'https://a.example', birthday: '1990-01-02', notes: 'mine' });
        expect(conflicts).toEqual(['website', 'birthday', 'notes']);
        expect(added).toMatchObject({ website: false, birthday: false, notes: false });
    });

    it('fills missing scalars and the photo without conflict', () => {
        const image = 'data:image/png;base64,AAAA';
        const { record, conflicts, added } = withProfileAdded(base, {
            website: 'https://b.example', birthday: '--03-04', notes: 'hi', look: { image },
        });
        expect(record).toMatchObject({ website: 'https://b.example', birthday: '--03-04', notes: 'hi', look: { image } });
        expect(conflicts).toEqual([]);
        expect(added).toMatchObject({ website: true, birthday: true, notes: true, photo: true });
    });

    it('does not add the same phone twice in another format', () => {
        const contact = { ...base, phones: [{ label: 'mobile', value: '555-010-0000' }] };
        const { record, added } = withProfileAdded(contact, {
            phones: [{ label: 'work', value: '(555) 010 0000' }, { label: 'home', value: '555 010 0001' }],
        });
        expect(record.phones).toHaveLength(2);
        expect(added.phones).toBe(1);
    });

    it('stops a list at its cap and counts the rest', () => {
        const emails = Array.from({ length: 9 }, (_, i) => ({ label: 'home', value: `e${i}@x.io` }));
        const incoming = Array.from({ length: 4 }, (_, i) => ({ label: 'work', value: `n${i}@x.io` }));
        const { record, added } = withProfileAdded({ ...base, emails }, { emails: incoming });
        expect(record.emails).toHaveLength(10);
        expect(added.emails).toBe(1);
        expect(added.overCap).toBe(3);
    });

    it('reports added crypto entries', () => {
        const { added } = withProfileAdded(base, { entries: [{ chain: 'btc', address: 'bc1q', label: '' }] });
        expect(added.entries).toEqual([{ chain: 'btc', address: 'bc1q', label: '' }]);
    });
});

describe('mergeContactGroup', () => {
    it('keeps the only phone held by a newer duplicate', () => {
        const { keep } = mergeContactGroup([
            { ...base, id: 'old', createdAt: '2026-01-01' },
            { ...base, id: 'new', createdAt: '2026-02-01', phones: [{ label: 'mobile', value: '555-010-0000' }] },
        ]);
        expect(keep.phones).toEqual([{ label: 'mobile', value: '555-010-0000' }]);
    });
});
