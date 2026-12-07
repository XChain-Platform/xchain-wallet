// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    CONTACT_PROFILE_KEYS,
    CONTACT_PROFILE_LIMITS,
    EMAIL_LABELS,
    PHONE_LABELS,
    POSTAL_ADDRESS_LABELS,
    POSTAL_LABELS,
    cleanProfileText,
    isBirthday,
    isEmail,
    isPhone,
    isPostalAddress,
    isWebsite,
    normalizeContactProfile,
    validateContactProfile,
} from '../../../packages/core/src/schemas/contactProfile.js';

const repeated = (length) => 'a'.repeat(length);

describe('contact profile constants', () => {
    it('publishes the profile keys and every label list', () => {
        expect(CONTACT_PROFILE_KEYS).toEqual(['postalAddresses', 'phones', 'emails', 'website', 'birthday']);
        expect(POSTAL_ADDRESS_LABELS).toEqual(['home', 'shipping', 'billing', 'other']);
        expect(POSTAL_LABELS).toBe(POSTAL_ADDRESS_LABELS);
        expect(PHONE_LABELS).toEqual(['mobile', 'home', 'work', 'other']);
        expect(EMAIL_LABELS).toEqual(['home', 'work', 'other']);
    });
});

describe('contact profile validators', () => {
    it.each([
        ['recipient', 100], ['street', 200], ['extended', 200], ['locality', 100],
        ['region', 100], ['postalCode', 20], ['country', 100],
    ])('checks the %s cap', (key, cap) => {
        expect(isPostalAddress({ label: 'home', [key]: repeated(cap) })).toBe(true);
        expect(isPostalAddress({ label: 'home', [key]: repeated(cap + 1) })).toBe(false);
    });

    it('checks postal labels, content and country codes', () => {
        for (const label of POSTAL_ADDRESS_LABELS) {
            expect(isPostalAddress({ label, countryCode: 'US' })).toBe(true);
        }
        expect(isPostalAddress({ label: 'work', street: 'Main' })).toBe(false);
        expect(isPostalAddress({ label: 'home' })).toBe(false);
        expect(isPostalAddress({ label: 'home', countryCode: 'us' })).toBe(false);
    });

    it('checks phone syntax, digit count, labels and cap', () => {
        for (const label of PHONE_LABELS) expect(isPhone({ label, value: '+1 (23) ext 4' })).toBe(true);
        expect(isPhone({ label: 'mobile', value: repeated(CONTACT_PROFILE_LIMITS.phone) })).toBe(false);
        expect(isPhone({ label: 'mobile', value: '1'.repeat(CONTACT_PROFILE_LIMITS.phone) })).toBe(true);
        expect(isPhone({ label: 'mobile', value: '1'.repeat(CONTACT_PROFILE_LIMITS.phone + 1) })).toBe(false);
        expect(isPhone({ label: 'mobile', value: '12' })).toBe(false);
        expect(isPhone({ label: 'mobile', value: '123 call' })).toBe(false);
    });

    it('checks email shape, labels and cap', () => {
        for (const label of EMAIL_LABELS) expect(isEmail({ label, value: 'a@b.co' })).toBe(true);
        const atCap = `${repeated(CONTACT_PROFILE_LIMITS.email - 5)}@b.co`;
        expect(isEmail({ label: 'home', value: atCap })).toBe(true);
        expect(isEmail({ label: 'home', value: `x${atCap}` })).toBe(false);
        expect(isEmail({ label: 'home', value: 'a@@b.co' })).toBe(false);
        expect(isEmail({ label: 'home', value: 'a@b' })).toBe(false);
    });

    it('checks website protocol and cap', () => {
        const atCap = `https://x.test/${repeated(CONTACT_PROFILE_LIMITS.website - 15)}`;
        expect(atCap).toHaveLength(CONTACT_PROFILE_LIMITS.website);
        expect(isWebsite(atCap)).toBe(true);
        expect(isWebsite(`${atCap}x`)).toBe(false);
        expect(isWebsite('ftp://x.test')).toBe(false);
    });

    it('checks real birthdays with optional years from 1900 onward', () => {
        for (const birthday of ['--02-29', '--12-31', '1900-01-01', '2000-02-29', '10000-02-29']) {
            expect(isBirthday(birthday)).toBe(true);
        }
        for (const birthday of ['--02-30', '1899-12-31', '1900-02-29', '2100-02-29', '10001-02-29', '2001-13-01']) {
            expect(isBirthday(birthday)).toBe(false);
        }
    });

    it('reports paths without exposing malformed values', () => {
        const secret = 'not-a-phone-secret';
        const errors = [];
        validateContactProfile({ phones: [
            { label: 'home', value: '123' },
            { label: 'work', value: '456' },
            { label: 'home', value: secret },
        ] }, errors);
        expect(errors).toEqual(['phones[2]: malformed']);
        expect(errors.join(' ')).not.toContain(secret);
    });

    it.each([['postalAddresses', isPostalAddress], ['phones', isPhone], ['emails', isEmail]])(
        'checks the %s item cap', (key) => {
            const item = key === 'postalAddresses'
                ? { label: 'home', street: 'Main' }
                : { label: key === 'phones' ? 'home' : 'work', value: key === 'phones' ? '123' : 'a@b.co' };
            const atCapErrors = [];
            validateContactProfile({ [key]: Array(CONTACT_PROFILE_LIMITS[key]).fill(item) }, atCapErrors);
            expect(atCapErrors).toEqual([]);
            const errors = [];
            validateContactProfile({ [key]: Array(CONTACT_PROFILE_LIMITS[key] + 1).fill(item) }, errors);
            expect(errors).toEqual([`${key}: too many`]);
        },
    );
});

describe('normalizeContactProfile', () => {
    it('cleans, caps and drops empty profile data without mutating input', () => {
        const input = {
            id: 'contact-1',
            phones: [{ label: 'mobile', value: `  +1\u202e 23\u200b4 ${repeated(50)}  ` }, { label: 'home', value: ' \u200b ' }],
            emails: [],
            postalAddresses: [{ label: 'shipping', street: '  1\u202e  Main\u200b  St  ', countryCode: ' us ' }],
            website: '  https://example.test  ',
            birthday: ' --02-29 ',
        };
        const normalized = normalizeContactProfile(input);
        expect(normalized).toEqual({
            id: 'contact-1',
            phones: [{ label: 'mobile', value: '+1 234 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
            postalAddresses: [{ label: 'shipping', street: '1 Main St', countryCode: 'US' }],
            website: 'https://example.test',
            birthday: '--02-29',
        });
        expect(input.phones).toHaveLength(2);
    });

    it('uses contact-name cleaning before applying a cap', () => {
        expect(cleanProfileText('  ab\u202ecd\u200bef  ', 5)).toBe('abcde');
    });

    it('returns a new deep-equal record when it has no profile keys', () => {
        const record = { id: 'contact-1', name: 'Ada', entries: [] };
        const normalized = normalizeContactProfile(record);
        expect(normalized).toEqual(record);
        expect(normalized).not.toBe(record);
    });
});
