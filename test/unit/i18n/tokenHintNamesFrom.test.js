// Copyright © 2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The token list sends the user to the From section, so in every language it
// must use a name that section really shows: its title or its address label.

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import '../../../packages/core/src/i18n/locales/en/screens/g15.js';
import '../../../packages/core/src/i18n/locales/en/send.js';
import '../../../packages/core/src/i18n/locales/ar/screens/g15.js';
import '../../../packages/core/src/i18n/locales/ar/send.js';
import '../../../packages/core/src/i18n/locales/es/screens/g15.js';
import '../../../packages/core/src/i18n/locales/es/send.js';
import '../../../packages/core/src/i18n/locales/ja/screens/g15.js';
import '../../../packages/core/src/i18n/locales/ja/send.js';
import '../../../packages/core/src/i18n/locales/ko/screens/g15.js';
import '../../../packages/core/src/i18n/locales/ko/send.js';
import '../../../packages/core/src/i18n/locales/pt-BR/screens/g15.js';
import '../../../packages/core/src/i18n/locales/pt-BR/send.js';
import '../../../packages/core/src/i18n/locales/ru/screens/g15.js';
import '../../../packages/core/src/i18n/locales/ru/send.js';
import '../../../packages/core/src/i18n/locales/zh-CN/screens/g15.js';
import '../../../packages/core/src/i18n/locales/zh-CN/send.js';

const LOCALES = ['en', 'ar', 'es', 'ja', 'ko', 'pt-BR', 'ru', 'zh-CN'];
const SPACED = new Set(['en', 'ar', 'es', 'pt-BR', 'ru']);

afterEach(async () => setLocale('en'));

describe('the token list hint', () => {
    it.each(LOCALES)('names the From section as it is called in %s', async (locale) => {
        await setLocale(locale);
        const hint = t('screen.TokenPicker.heldElsewhereFrom', { tokens: 'PLUMS' });
        expect(hint).toContain('PLUMS');
        const advice = hint.slice(hint.indexOf('PLUMS') + 'PLUMS'.length);
        const named = [t('send.fields.from'), t('send.fromSection.addressLabel')].some((name) => (SPACED.has(locale)
            ? new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u').test(advice)
            : advice.includes(name)));
        expect(named, advice).toBe(true);
    });
});
