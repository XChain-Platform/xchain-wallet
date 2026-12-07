// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import { profileFormErrorCodes } from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';

function validState() {
    return {
        phones: [
            { label: 'mobile', value: '+1 415 555 0100' },
            { label: 'home', value: '+44 20 7946 0958' },
        ],
        emails: [{ label: 'home', value: 'ann@example.org' }],
        postalAddresses: [{
            label: 'home',
            recipient: 'Ann Example',
            street: '1 First Street',
            extended: '',
            locality: 'London',
            region: '',
            postalCode: 'SW1A 1AA',
            country: 'United Kingdom',
        }],
        website: { value: 'https://example.org' },
        birthday: { day: '29', month: '2', year: '' },
    };
}

function errorsFor(changes, options) {
    return profileFormErrorCodes({ ...validState(), ...changes }, options);
}

describe('contact profile form error codes', () => {
    it('accepts a valid profile and an empty state', () => {
        expect(profileFormErrorCodes(validState())).toEqual({});
        expect(profileFormErrorCodes({})).toEqual({});
    });

    it('reports an invalid phone by its row position', () => {
        const phones = [...validState().phones];
        phones[1] = { ...phones[1], value: '12' };

        expect(errorsFor({ phones })).toEqual({
            'profile-phone-1': { code: 'phone' },
        });
    });

    it('reports a phone over its cap before its format', () => {
        expect(errorsFor({ phones: [{ value: '1'.repeat(41) }] })).toEqual({
            'profile-phone-0': { code: 'tooLong', max: 40 },
        });
    });

    it('reports an invalid email', () => {
        expect(errorsFor({ emails: [{ value: 'ann@example' }] })).toEqual({
            'profile-email-0': { code: 'email' },
        });
    });

    it.each(['ftp://x.org', 'example.org'])('reports an invalid website', (value) => {
        expect(errorsFor({ website: { value } })).toEqual({
            'profile-website': { code: 'website' },
        });
    });

    it('reports an empty postal address on its street field', () => {
        expect(errorsFor({ postalAddresses: [{}] })).toEqual({
            'profile-postal-0-street': { code: 'postalEmpty' },
        });
    });

    it('reports a postal part over its cap', () => {
        expect(errorsFor({ postalAddresses: [{ street: 'x'.repeat(201) }] })).toEqual({
            'profile-postal-0-street': { code: 'tooLong', max: 200 },
        });
    });

    it.each([
        [{ day: '30', month: '2', year: '' }, undefined],
        [{ day: '1', month: '13', year: '' }, undefined],
        [{ day: '1', month: '1', year: '1899' }, undefined],
        [{ day: '1', month: '1', year: '2027' }, { year: 2026 }],
    ])('reports an invalid birthday', (birthday, options) => {
        expect(errorsFor({ birthday }, options)).toEqual({
            'profile-birthday': { code: 'birthday' },
        });
    });

    it.each([
        { day: '29', month: '2', year: '2024' },
        { day: '29', month: '2', year: '' },
    ])('accepts a leap-day birthday', (birthday) => {
        expect(errorsFor({ birthday }, { year: 2026 })).toEqual({});
    });

    it('reports an added empty phone row', () => {
        expect(errorsFor({ phones: [{ value: '' }] })).toEqual({
            'profile-phone-0': { code: 'phone' },
        });
    });

    it('returns errors containing only code and optional max', () => {
        const errors = profileFormErrorCodes({
            phones: [{ value: '12' }, { value: '1'.repeat(41) }],
            emails: [{ value: 'ann@example' }],
            postalAddresses: [{}, { street: 'x'.repeat(201) }],
            website: { value: 'ftp://x.org' },
            birthday: { day: '30', month: '2', year: '' },
        });

        Object.values(errors).forEach((error) => {
            expect(Object.keys(error).sort()).toEqual(
                error.code === 'tooLong' ? ['code', 'max'] : ['code'],
            );
        });
    });
});
