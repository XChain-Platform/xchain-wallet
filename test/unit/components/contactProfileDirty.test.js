// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import { profileFormState } from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';
import { profileFormDirty } from '../../../packages/core/src/shared/components/contactProfile/contactProfileRecord.js';
import {
    addProfileRow,
    removeProfileRow,
    updateProfileRow,
} from '../../../packages/core/src/shared/components/contactProfile/profileFormRows.js';

function expectDirty(initialState, state, expected) {
    const initialBefore = structuredClone(initialState);
    const stateBefore = structuredClone(state);

    expect(profileFormDirty(initialState, state)).toBe(expected);
    expect(initialState).toEqual(initialBefore);
    expect(state).toEqual(stateBefore);
}

describe('profileFormDirty', () => {
    it('ignores blank rows for a new contact', () => {
        const empty = profileFormState({});
        expectDirty(null, empty, false);

        const addedPhone = addProfileRow(empty, 'phone');
        expectDirty(null, addedPhone.state, false);
        expectDirty(null, updateProfileRow(
            addedPhone.state, 'phone', addedPhone.key, { value: '   ' },
        ), false);
        expectDirty(null, updateProfileRow(
            addedPhone.state, 'phone', addedPhone.key, { value: '+1 555 0100' },
        ), true);

        const addedBirthday = addProfileRow(empty, 'birthday');
        expectDirty(null, updateProfileRow(
            addedBirthday.state, 'birthday', addedBirthday.key, { day: '3' },
        ), true);
    });

    it('compares normalized rows from a stored contact', () => {
        const initial = profileFormState({
            phones: [
                { label: 'mobile', value: '+1 555 0100' },
                { label: 'home', value: '+1 555 0101' },
            ],
            postalAddresses: [{
                label: 'home',
                recipient: 'Ada Lovelace',
                street: '1 First Street',
                locality: 'London',
                country: 'United Kingdom',
                countryCode: 'GB',
            }],
            website: 'https://example.test',
            birthday: '--02-03',
        });

        expectDirty(initial, structuredClone(initial), false);

        const addedEmail = addProfileRow(structuredClone(initial), 'email');
        expectDirty(initial, addedEmail.state, false);
        expectDirty(initial, updateProfileRow(
            structuredClone(initial), 'phone', 'phone-0', { value: '+1 555 0100   ' },
        ), false);
        expectDirty(initial, updateProfileRow(
            structuredClone(initial), 'phone', 'phone-0', { label: 'work' },
        ), true);
        expectDirty(initial, updateProfileRow(
            structuredClone(initial), 'postal', 'postal-0', { locality: 'Oxford' },
        ), true);
        expectDirty(initial, removeProfileRow(
            structuredClone(initial), 'website', 'website-0',
        ), true);
        expectDirty(initial, updateProfileRow(
            structuredClone(initial), 'birthday', 'birthday-0', { year: '1815' },
        ), true);
        expectDirty(initial, removeProfileRow(
            structuredClone(initial), 'phone', 'phone-1',
        ), true);
    });
});
