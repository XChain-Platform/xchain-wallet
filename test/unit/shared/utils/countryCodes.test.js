// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    COUNTRY_OPTIONS,
    countryCodeFor,
    countryNameFor,
} from '../../../../packages/core/src/shared/utils/countryCodes.js';

describe('country codes', () => {
    it.each([
        ['US', 'United States'],
        ['GB', 'United Kingdom'],
        ['DE', 'Germany'],
    ])('round-trips %s', (code, name) => {
        expect(countryNameFor(code)).toBe(name);
        expect(countryCodeFor(name)).toBe(code);
        expect(countryCodeFor(code.toLowerCase())).toBe(code);
    });

    it('accepts English names and common aliases only', () => {
        expect(countryCodeFor('United States')).toBe('US');
        expect(countryCodeFor('usa')).toBe('US');
        expect(countryCodeFor('U.S.')).toBe('US');
        expect(countryCodeFor('uk')).toBe('GB');
        expect(countryCodeFor('U.K.')).toBe('GB');
        expect(countryCodeFor('reunion')).toBe('RE');
        expect(countryCodeFor('Deutschland')).toBeNull();
    });

    it('builds the sorted country option catalog without pseudo codes', () => {
        expect(COUNTRY_OPTIONS.length).toBeGreaterThanOrEqual(245);
        expect(COUNTRY_OPTIONS.length).toBeLessThanOrEqual(255);
        expect(COUNTRY_OPTIONS).toEqual([...COUNTRY_OPTIONS]
            .sort((left, right) => left.label.localeCompare(right.label, 'en')));
        expect(COUNTRY_OPTIONS).toContainEqual({ value: 'US', label: 'United States' });
        expect(COUNTRY_OPTIONS.some(({ value }) => ['EU', 'ZZ', 'UK'].includes(value))).toBe(false);
    });
});
