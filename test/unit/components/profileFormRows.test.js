// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import { CONTACT_PROFILE_LIMITS } from '../../../packages/core/src/schemas/contactProfile.js';
import {
    profileFormState,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';
import {
    addProfileRow,
    removeProfileRow,
    updateProfileRow,
} from '../../../packages/core/src/shared/components/contactProfile/profileFormRows.js';

function withoutMutation(state, operation) {
    const before = structuredClone(state);
    const result = operation();
    expect(state).toEqual(before);
    return result;
}

describe('profile form rows', () => {
    it('adds empty phone, email, and postal rows', () => {
        const empty = profileFormState({});
        const phone = withoutMutation(empty, () => addProfileRow(empty, 'phone'));
        const email = withoutMutation(empty, () => addProfileRow(empty, 'email'));
        const postal = withoutMutation(empty, () => addProfileRow(empty, 'postal'));

        expect(phone.key).toBe('phone-0');
        expect(phone.state.phones).toEqual([
            { key: 'phone-0', label: 'mobile', value: '' },
        ]);
        expect(email.key).toBe('email-0');
        expect(email.state.emails).toEqual([
            { key: 'email-0', label: 'home', value: '' },
        ]);
        expect(postal.key).toBe('postal-0');
        expect(postal.state.postalAddresses).toEqual([{
            key: 'postal-0', label: 'home', recipient: '', street: '', extended: '',
            locality: '', region: '', postalCode: '', country: '', countryCode: '',
        }]);
    });

    it.each([
        ['website', { key: 'website-0', value: '' }],
        ['birthday', { key: 'birthday-0', day: '', month: '', year: '' }],
    ])('adds %s once', (kind, row) => {
        const empty = profileFormState({});
        const added = withoutMutation(empty, () => addProfileRow(empty, kind));
        const second = withoutMutation(added.state, () => addProfileRow(added.state, kind));

        expect(added).toEqual({ state: { ...empty, [kind]: row }, key: row.key });
        expect(second).toEqual({ state: added.state, key: null });
        expect(second.state).toBe(added.state);
    });

    it('stops adding phones at the profile limit', () => {
        let state = profileFormState({});
        for (let index = 0; index < CONTACT_PROFILE_LIMITS.phones; index += 1) {
            const added = withoutMutation(state, () => addProfileRow(state, 'phone'));
            expect(added.key).toBe(`phone-${index}`);
            state = added.state;
        }

        const capped = withoutMutation(state, () => addProfileRow(state, 'phone'));
        expect(capped).toEqual({ state, key: null });
        expect(capped.state).toBe(state);
    });

    it('does not reuse a removed list key', () => {
        const state = profileFormState({
            phones: [
                { label: 'mobile', value: '555 0100' },
                { label: 'work', value: '555 0101' },
            ],
        });
        const removed = withoutMutation(state, () => removeProfileRow(state, 'phone', 'phone-0'));
        const added = withoutMutation(removed, () => addProfileRow(removed, 'phone'));

        expect(removed.phones.map((row) => row.key)).toEqual(['phone-1']);
        expect(added.key).toBe('phone-2');
        expect(added.state.phones.map((row) => row.key)).toEqual(['phone-1', 'phone-2']);
    });

    it('removes the website and birthday', () => {
        const state = profileFormState({
            website: 'https://example.test',
            birthday: '1815-12-10',
        });
        const withoutWebsite = withoutMutation(
            state,
            () => removeProfileRow(state, 'website', 'website-0'),
        );
        const withoutBirthday = withoutMutation(
            state,
            () => removeProfileRow(state, 'birthday', 'birthday-0'),
        );

        expect(withoutWebsite.website).toBeNull();
        expect(withoutBirthday.birthday).toBeNull();
    });

    it('updates a row without accepting a replacement key', () => {
        const state = profileFormState({
            emails: [{ label: 'home', value: 'ada@example.test' }],
        });
        const updated = withoutMutation(state, () => updateProfileRow(
            state,
            'email',
            'email-0',
            { key: 'email-99', label: 'work', value: 'grace@example.test' },
        ));

        expect(updated.emails).toEqual([
            { key: 'email-0', label: 'work', value: 'grace@example.test' },
        ]);
    });

    it('returns the same state for unknown kinds and keys', () => {
        const state = profileFormState({
            phones: [{ label: 'mobile', value: '555 0100' }],
        });
        const unknownAdd = withoutMutation(state, () => addProfileRow(state, 'pager'));
        const unknownRemoveKind = withoutMutation(
            state,
            () => removeProfileRow(state, 'pager', 'pager-0'),
        );
        const unknownUpdateKind = withoutMutation(
            state,
            () => updateProfileRow(state, 'pager', 'pager-0', { value: '555 0199' }),
        );
        const unknownRemoveKey = withoutMutation(
            state,
            () => removeProfileRow(state, 'phone', 'phone-99'),
        );
        const unknownUpdateKey = withoutMutation(
            state,
            () => updateProfileRow(state, 'phone', 'phone-99', { value: '555 0199' }),
        );

        expect(unknownAdd).toEqual({ state, key: null });
        expect(unknownAdd.state).toBe(state);
        expect(unknownRemoveKind).toBe(state);
        expect(unknownUpdateKind).toBe(state);
        expect(unknownRemoveKey).toBe(state);
        expect(unknownUpdateKey).toBe(state);
    });
});
