// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vitest';

import messages from '../../../packages/core/src/i18n/locales/en/contacts.js';

describe('English contacts namespace', () => {
    it('keeps every key in the contacts namespace', () => {
        for (const key of Object.keys(messages)) expect(key).toMatch(/^contacts\./);
    });

    it('contains valid ICU templates', () => {
        for (const [key, value] of Object.entries(messages)) {
            expect(() => new IntlMessageFormat(value, 'en').getAst(), key).not.toThrow();
        }
    });

    it('contains no em dashes', () => {
        for (const [key, value] of Object.entries(messages)) expect(value, key).not.toContain('\u2014');
    });
});
