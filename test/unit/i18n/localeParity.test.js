// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { compareLocale } from '../../../tools/i18n/locale-parity.mjs';
import {
    loadEnglishDictionary,
    loadLocaleDictionary,
} from '../../e2e/fixtures/localeDictionaries.js';

const localeCodes = ['es', 'zh-CN', 'ja', 'ko', 'ru', 'pt-BR', 'ar'];
const english = await loadEnglishDictionary();

describe('locale placeholder parity', () => {
    it('loads a substantial English dictionary', () => {
        expect(Object.keys(english).length).toBeGreaterThan(5000);
    });

    it.each(localeCodes)('%s preserves every English placeholder', async (code) => {
        const translated = await loadLocaleDictionary(code);

        expect(translated).not.toBeNull();
        const { placeholderGaps, unparsable } = compareLocale({ english, translated });
        expect(placeholderGaps).toEqual([]);
        expect(unparsable).toEqual([]);
    });

    it.each(localeCodes)('%s has every English key', async (code) => {
        const translated = await loadLocaleDictionary(code);

        expect(translated).not.toBeNull();
        expect(compareLocale({ english, translated }).missing).toEqual([]);
    });

    it.each(localeCodes)('%s has no key English lacks', async (code) => {
        const translated = await loadLocaleDictionary(code);

        expect(translated).not.toBeNull();
        expect(compareLocale({ english, translated }).extra).toEqual([]);
    });
});
