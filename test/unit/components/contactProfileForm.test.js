// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    addableKinds,
    profileFormState,
    profileFromForm,
    validateProfileForm,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';

describe('contact profile form', () => {
    it('round-trips normalized profile rows with stable form-only keys', () => {
        const contact = {
            phones: [{ label: 'mobile', value: ' +1 415 555 0100 ' }],
            emails: [{ label: 'work', value: 'ada@example.test' }],
            postalAddresses: [{
                label: 'shipping', recipient: 'Ada', street: '1 First Street',
                locality: 'London', country: 'United Kingdom', countryCode: 'gb',
            }],
            website: ' https://example.test ',
            birthday: '--04-09',
        };

        const state = profileFormState(contact);
        expect(state.phones[0].key).toBe('phone-0');
        expect(state.emails[0].key).toBe('email-0');
        expect(state.postalAddresses[0].key).toBe('postal-0');
        expect(state.website.key).toBe('website-0');
        expect(state.birthday).toEqual({ key: 'birthday-0', day: '9', month: '4', year: '' });
        expect(profileFromForm(state)).toEqual({
            phones: [{ label: 'mobile', value: '+1 415 555 0100' }],
            emails: [{ label: 'work', value: 'ada@example.test' }],
            postalAddresses: [{
                label: 'shipping', recipient: 'Ada', street: '1 First Street',
                locality: 'London', country: 'United Kingdom', countryCode: 'GB',
            }],
            website: 'https://example.test',
            birthday: '--04-09',
        });
    });

    it('maps an empty contact to empty state and removes form-only row data', () => {
        expect(profileFormState()).toEqual({
            phones: [],
            emails: [],
            postalAddresses: [],
            website: null,
            birthday: null,
        });
        expect(profileFromForm({
            phones: [{ key: 'phone-7', label: 'mobile', value: '', transient: 'private' }],
            emails: [{ key: 'email-4', label: 'work', value: ' ada@example.test ' }],
        })).toEqual({
            emails: [{ label: 'work', value: 'ada@example.test' }],
        });
    });

    it('assigns unique keys that stay stable while rows are edited', () => {
        const state = profileFormState({
            phones: [
                { label: 'mobile', value: '555 0100' },
                { label: 'work', value: '555 0101' },
            ],
            emails: [{ label: 'home', value: 'ada@example.test' }],
        });
        const keys = [...state.phones, ...state.emails].map((row) => row.key);
        const edited = state.phones.map((row, index) => (
            index === 0 ? { ...row, value: '555 0199' } : row
        ));

        expect(keys).toEqual(['phone-0', 'phone-1', 'email-0']);
        expect(new Set(keys).size).toBe(keys.length);
        expect(edited.map((row) => row.key)).toEqual(state.phones.map((row) => row.key));
    });

    it('offers only kinds that remain under their caps', () => {
        const state = profileFormState({
            phones: Array.from({ length: 10 }, () => ({ label: 'mobile', value: '5550100' })),
            website: 'https://example.test',
            birthday: '1985-04-09',
        });

        expect(addableKinds(state)).toEqual(['email', 'postal']);
    });

    it('counts every list cap and existing empty singleton row', () => {
        const state = {
            phones: Array.from({ length: 9 }, () => ({})),
            emails: Array.from({ length: 10 }, () => ({})),
            postalAddresses: Array.from({ length: 10 }, () => ({})),
            website: { key: 'website-0', value: '' },
            birthday: { key: 'birthday-0', day: '', month: '', year: '' },
        };

        expect(addableKinds(state)).toEqual(['phone']);
    });

    it('returns Design field ids and localized messages, never field values', () => {
        const secret = 'not-an-email-secret';
        const errors = validateProfileForm({
            phones: [{ label: 'mobile', value: '12' }],
            emails: [{ label: 'home', value: secret }],
            postalAddresses: [{ label: 'home' }, { street: 'x'.repeat(201) }],
            website: { value: 'ftp://example.test' },
            birthday: { day: '1', month: '1', year: '2027' },
        }, { year: 2026 });

        expect(errors).toEqual({
            'profile-phone-0': 'Enter a phone number with at least 3 digits.',
            'profile-email-0': 'Enter an email address like name@example.com.',
            'profile-postal-0-street': 'Fill in at least one line of this postal address.',
            'profile-postal-1-street': 'Keep this to 200 characters.',
            'profile-website': 'Enter a web address that starts with http:// or https://.',
            'profile-birthday': 'Pick a day and month that exist.',
        });
        expect(JSON.stringify(errors)).not.toContain(secret);
    });

    it('accepts a real yearless leap day and refuses an impossible one', () => {
        expect(validateProfileForm({
            birthday: { day: '29', month: '2', year: '' },
        }, { year: 2026 })).toEqual({});
        expect(validateProfileForm({
            birthday: { day: '30', month: '2', year: '' },
        }, { year: 2026 })).toEqual({
            'profile-birthday': 'Pick a day and month that exist.',
        });
    });
});
