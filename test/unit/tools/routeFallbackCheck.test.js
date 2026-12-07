// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';

import {
    findEnglishFallbacks,
    isAllowedText,
} from '../../../tools/i18n/route-fallback-check.mjs';

describe('route fallback check', () => {
    it('flags English-only text with every sorted key and reports it once', () => {
        expect(findEnglishFallbacks({
            texts: ['Send now', 'Send now'],
            english: { secondary: 'Send now', primary: 'Send now' },
            translated: {},
        })).toEqual([{ text: 'Send now', keys: ['primary', 'secondary'] }]);
    });

    it('passes text that is also a translated value', () => {
        expect(findEnglishFallbacks({
            texts: ['History'],
            english: { history: 'History' },
            translated: { borrowed: 'History' },
        })).toEqual([]);
    });

    it('never matches an English value containing a placeholder', () => {
        expect(findEnglishFallbacks({
            texts: ['Send 2 XCP', 'Send {amount} XCP'],
            english: { send: 'Send {amount} XCP' },
            translated: {},
        })).toEqual([]);
    });

    it('normalizes whitespace before matching and reporting', () => {
        expect(findEnglishFallbacks({
            texts: ['  Confirm   transfer  '],
            english: { confirm: 'Confirm transfer' },
            translated: {},
        })).toEqual([{ text: 'Confirm transfer', keys: ['confirm'] }]);
    });

    it('allows non-copy values and brands while keeping NEW as UI copy', () => {
        const allowed = [
            'XCP',
            '1,234.50',
            'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            'XChain Wallet',
            'Counterparty',
        ];
        for (const text of allowed) expect(isAllowedText(text)).toBe(true);
        expect(findEnglishFallbacks({
            texts: [...allowed, 'NEW'],
            english: Object.fromEntries([...allowed, 'NEW'].map((text) => [text, text])),
            translated: {},
        })).toEqual([{ text: 'NEW', keys: ['NEW'] }]);
    });
});
