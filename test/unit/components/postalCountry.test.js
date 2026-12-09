// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    KEEP_COUNTRY,
    postalCountryOptions,
    postalCountryValue,
    withPostalCountry,
} from '../../../packages/core/src/shared/components/contactProfile/postalCountry.js';
import {
    COUNTRY_OPTIONS,
} from '../../../packages/core/src/shared/utils/countryCodes.js';

function postalRow(parts = {}) {
    return Object.freeze({
        key: 'postal-0',
        label: '',
        recipient: '',
        street: '',
        extended: '',
        locality: '',
        region: '',
        postalCode: '',
        country: '',
        countryCode: '',
        ...parts,
    });
}

describe('postalCountryValue and postalCountryOptions', () => {
    it('uses a known country code and the shared options', () => {
        const row = postalRow({ country: 'Germany', countryCode: 'DE' });
        const options = postalCountryOptions(row);

        expect(postalCountryValue(row)).toBe('DE');
        expect(options.map(({ value, label }) => ({ value, label }))).toEqual(COUNTRY_OPTIONS);
        expect(row).toEqual(postalRow({ country: 'Germany', countryCode: 'DE' }));
    });

    it('keeps an imported unknown country as the first option', () => {
        const row = postalRow({ country: '  Atlantis  ' });
        const options = postalCountryOptions(row);

        expect(postalCountryValue(row)).toBe(KEEP_COUNTRY);
        expect(options.map(({ value, label }) => ({ value, label }))).toEqual([
            { value: KEEP_COUNTRY, label: 'Atlantis' },
            ...COUNTRY_OPTIONS,
        ]);
        expect(options).not.toBe(COUNTRY_OPTIONS);
        expect(Object.isFrozen(options)).toBe(true);
        expect(row).toEqual(postalRow({ country: '  Atlantis  ' }));
    });

    it('uses an empty value for an empty row', () => {
        const row = postalRow();

        expect(postalCountryValue(row)).toBe('');
        expect(postalCountryOptions(row).map(({ value, label }) => ({ value, label }))).toEqual(COUNTRY_OPTIONS);
        expect(row).toEqual(postalRow());
    });

    it('gives every returned country option an icon', () => {
        const lists = [
            postalCountryOptions(postalRow()),
            postalCountryOptions(postalRow({ country: 'Atlantis' })),
        ];

        expect(lists.every((options) => options.every((option) => option.icon))).toBe(true);
    });
});

describe('withPostalCountry', () => {
    it('sets a known country code and English name', () => {
        const row = postalRow({ country: 'Atlantis', street: '1 Ocean Way' });

        expect(withPostalCountry(row, 'FR')).toEqual({
            ...row,
            countryCode: 'FR',
            country: 'France',
        });
        expect(row).toEqual(postalRow({ country: 'Atlantis', street: '1 Ocean Way' }));
    });

    it('clears both country fields', () => {
        const row = postalRow({ country: 'France', countryCode: 'FR' });

        expect(withPostalCountry(row, '')).toEqual({
            ...row,
            countryCode: '',
            country: '',
        });
        expect(row).toEqual(postalRow({ country: 'France', countryCode: 'FR' }));
    });

    it.each([KEEP_COUNTRY, 'ZZ'])('leaves the row values equal for %s', (value) => {
        const row = postalRow({ country: 'Atlantis', street: '1 Ocean Way' });
        const result = withPostalCountry(row, value);

        expect(result).toEqual(row);
        expect(result).not.toBe(row);
        expect(row).toEqual(postalRow({ country: 'Atlantis', street: '1 Ocean Way' }));
    });
});
