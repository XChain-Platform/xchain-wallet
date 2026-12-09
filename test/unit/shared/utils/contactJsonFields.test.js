// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CONTACT_PROFILE_KEYS } from '../../../../packages/core/src/schemas/contactProfile.js';
import {
    CONTACT_JSON_FIELDS,
    unknownContactJsonField,
} from '../../../../packages/core/src/shared/utils/contactJsonFields.js';

describe('contact JSON fields', () => {
    it('lists the contact and profile fields in order and is frozen', () => {
        expect(CONTACT_JSON_FIELDS).toEqual([
            'schemaVersion', 'id', 'name', 'notes', 'entries', 'avatarSeed', 'look', 'createdAt', 'updatedAt',
            ...CONTACT_PROFILE_KEYS,
        ]);
        expect(Object.isFrozen(CONTACT_JSON_FIELDS)).toBe(true);
    });

    it('allows a complete contact profile', () => {
        const record = {
            schemaVersion: 1,
            id: 'contact-example',
            name: 'Example Person',
            notes: 'Fictional contact',
            entries: [],
            avatarSeed: 'example-seed',
            look: { color: 'blue' },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
            postalAddresses: [
                { label: 'Home', street: '100 Example Lane', locality: 'Exampleville' },
                { label: 'Shipping', street: '200 Sample Street', locality: 'Sample City' },
            ],
            phones: [
                { label: 'mobile', value: '+1 555 010 1000' },
                { label: 'work', value: '+1 555 010 2000' },
            ],
            emails: [{ label: 'home', value: 'person@example.com' }],
            website: 'https://profile.example.com',
            birthday: '--04-12',
        };

        expect(unknownContactJsonField(record)).toBeNull();
    });

    it('returns the first unknown field', () => {
        expect(unknownContactJsonField({ phones: [], nickname: 'Example' })).toBe('nickname');
    });

    it('ignores values that are not plain objects', () => {
        expect(unknownContactJsonField(null)).toBeNull();
        expect(unknownContactJsonField([])).toBeNull();
        expect(unknownContactJsonField('contact')).toBeNull();
    });
});
