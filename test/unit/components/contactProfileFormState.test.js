// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    PROFILE_KINDS,
    addableKinds,
    profileFormState,
    profileFromForm,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';

const PROFILE = {
    phones: [
        { label: 'mobile', value: '+1 415 555 0100' },
        { label: 'work', value: '+1 415 555 0101' },
    ],
    emails: [{ label: 'home', value: 'ada@example.test' }],
    postalAddresses: [
        {
            label: 'home', recipient: 'Ada Lovelace', street: '1 First Street',
            locality: 'London', region: 'Greater London', postalCode: 'SW1A 1AA',
            country: 'United Kingdom', countryCode: 'GB',
        },
        {
            label: 'shipping', street: '2 Second Street', extended: 'Suite 3',
            locality: 'Paris', postalCode: '75001', country: 'France', countryCode: 'FR',
        },
    ],
    website: 'https://example.test',
    birthday: '--04-09',
};

describe('contact profile form state', () => {
    it('reads all profile kinds and writes equal profile keys', () => {
        const state = profileFormState({ id: 'contact-1', ...PROFILE });

        expect(state.phones).toHaveLength(2);
        expect(state.emails).toHaveLength(1);
        expect(state.postalAddresses).toHaveLength(2);
        expect(state.postalAddresses[0]).toEqual({
            key: 'postal-0', label: 'home', recipient: 'Ada Lovelace',
            street: '1 First Street', extended: '', locality: 'London',
            region: 'Greater London', postalCode: 'SW1A 1AA',
            country: 'United Kingdom', countryCode: 'GB',
        });
        expect(state.website).toEqual({ key: 'website-0', value: 'https://example.test' });
        expect(state.birthday).toEqual({ key: 'birthday-0', day: '9', month: '4', year: '' });
        expect(profileFromForm(state)).toEqual(PROFILE);
    });

    it('represents a contact without profile keys as an empty form', () => {
        const state = profileFormState({ id: 'contact-1', name: 'Ada' });

        expect(state).toEqual({
            phones: [], emails: [], postalAddresses: [], website: null, birthday: null,
        });
        expect(profileFromForm(state)).toEqual({});
    });

    it('drops an emptied phone row', () => {
        const state = profileFormState({ phones: [{ label: 'mobile', value: '555 0100' }] });
        state.phones[0].value = '';

        expect(profileFromForm(state)).toEqual({});
    });

    it('uses unique keys that edits keep', () => {
        const state = profileFormState(PROFILE);
        const keys = [
            ...state.phones, ...state.emails, ...state.postalAddresses,
            state.website, state.birthday,
        ].map((row) => row.key);
        const edited = {
            ...state,
            phones: state.phones.map((row, index) => (
                index === 0 ? { ...row, value: '+1 415 555 0199' } : row
            )),
        };

        expect(new Set(keys).size).toBe(keys.length);
        expect(edited.phones.map((row) => row.key)).toEqual(state.phones.map((row) => row.key));
    });

    it('removes phone from addable kinds at its cap', () => {
        const state = profileFormState({
            phones: Array.from({ length: 10 }, (_, index) => ({
                label: 'mobile', value: `555 01${String(index).padStart(2, '0')}`,
            })),
        });

        expect(PROFILE_KINDS).toEqual(['phone', 'email', 'postal', 'website', 'birthday']);
        expect(Object.isFrozen(PROFILE_KINDS)).toBe(true);
        expect(addableKinds(state)).toEqual(['email', 'postal', 'website', 'birthday']);
    });

    it('removes website from addable kinds when it is set', () => {
        const state = profileFormState({ website: 'https://example.test' });

        expect(addableKinds(state)).toEqual(['phone', 'email', 'postal', 'birthday']);
    });
});
