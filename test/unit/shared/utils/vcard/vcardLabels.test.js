// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import {
    emailLabelFrom,
    emailTypeFor,
    phoneLabelFrom,
    phoneTypeFor,
    postalLabelFrom,
    postalTypeFor,
} from '../../../../../packages/core/src/shared/utils/vcard/vcardLabels.js';

describe('vCard labels', () => {
    it.each([
        [['CELL'], null, 'mobile'],
        [['iphone'], null, 'mobile'],
        [[], '_$!<Mobile>!$_', 'mobile'],
        [[], 'CNLabelPhoneNumberiPhone', 'mobile'],
        [[], 'CNLabelPhoneNumberMobile', 'mobile'],
        [[], 'mobile', 'mobile'],
        [[], 'home', 'home'],
        [[], '_$!<Home>!$_', 'home'],
        [['WORK', 'VOICE', 'pref'], null, 'work'],
        [[], '_$!<Work>!$_', 'work'],
        [[], 'work', 'work'],
        [[], '_$!<Other>!$_', 'other'],
        [[], 'custom Android label', 'other'],
        [['home'], 'custom label', 'other'],
        [[], null, 'other'],
    ])('maps phone types %j and label %j to %s', (types, label, expected) => {
        expect(phoneLabelFrom(types, label)).toBe(expected);
    });

    it.each([
        [['HOME'], null, 'home'],
        [[], '_$!<Home>!$_', 'home'],
        [[], 'home', 'home'],
        [['work', 'internet', 'PREF'], null, 'work'],
        [[], 'CNLabelWork', 'work'],
        [[], 'work', 'work'],
        [[], '_$!<Other>!$_', 'other'],
        [[], null, 'other'],
    ])('maps email types %j and label %j to %s', (types, label, expected) => {
        expect(emailLabelFrom(types, label)).toBe(expected);
    });

    it.each([
        [['HOME'], null, 'home'],
        [[], '_$!<Home>!$_', 'home'],
        [[], 'home', 'home'],
        [['x-shipping'], null, 'shipping'],
        [[], 'Shipping', 'shipping'],
        [['X-BILLING'], null, 'billing'],
        [[], 'Billing', 'billing'],
        [['work', 'pref'], null, 'other'],
        [[], 'work', 'other'],
        [[], '_$!<Other>!$_', 'other'],
        [[], null, 'other'],
    ])('maps postal types %j and label %j to %s', (types, label, expected) => {
        expect(postalLabelFrom(types, label)).toBe(expected);
    });

    it('maps stored labels to writer types', () => {
        expect(['mobile', 'home', 'work', 'other'].map(phoneTypeFor))
            .toEqual(['cell', 'home', 'work', null]);
        expect(['home', 'work', 'other'].map(emailTypeFor)).toEqual(['home', 'work', null]);
        expect(['home', 'shipping', 'billing', 'other'].map(postalTypeFor))
            .toEqual(['home', 'x-shipping', 'x-billing', null]);
        expect(phoneTypeFor('__proto__')).toBeNull();
    });

    it('reads comma-separated TYPE values case-insensitively', () => {
        expect(phoneLabelFrom('WORK,VOICE,pref')).toBe('work');
    });
});
