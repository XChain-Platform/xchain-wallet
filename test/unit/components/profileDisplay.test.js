// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    formatProfileBirthday,
    postalAddressLines,
} from '../../../packages/core/src/shared/components/contactProfile/profileDisplay.js';

describe('profile display birthday', () => {
    it.each([
        ['1985-04-12', '12 April 1985'],
        ['--04-12', '12 April'],
        ['--02-29', '29 February'],
    ])('formats %s', (birthday, expected) => {
        expect(formatProfileBirthday(birthday)).toBe(expected);
    });

    it.each(['1985-02-30', '1850-01-01', ''])('drops invalid value %j', (birthday) => {
        expect(formatProfileBirthday(birthday)).toBe('');
    });
});

describe('profile display postal address', () => {
    it('formats a full address as four lines', () => {
        expect(postalAddressLines({
            street: '1 First Street',
            extended: 'Suite 2',
            postalCode: '10115',
            locality: 'Berlin',
            region: 'Berlin',
            country: 'Germany',
            countryCode: 'DE',
        })).toEqual([
            '1 First Street, Suite 2',
            '10115 Berlin',
            'Berlin',
            'Germany',
        ]);
    });

    it('formats only a street and country as two lines', () => {
        expect(postalAddressLines({
            street: '1 First Street',
            country: 'Germany',
        })).toEqual(['1 First Street', 'Germany']);
    });

    it('uses the country code name when country text is empty', () => {
        expect(postalAddressLines({ country: '', countryCode: 'DE' })).toEqual(['Germany']);
    });

    it('omits an unknown country code without country text', () => {
        expect(postalAddressLines({ countryCode: 'ZZ' })).toEqual([]);
    });

    it('never returns an empty line', () => {
        const lines = postalAddressLines({
            extended: 'Suite 2',
            locality: 'Berlin',
            region: '',
            country: '',
            countryCode: 'ZZ',
        });

        expect(lines).toEqual(['Suite 2', 'Berlin']);
        expect(lines).not.toContain('');
    });
});
