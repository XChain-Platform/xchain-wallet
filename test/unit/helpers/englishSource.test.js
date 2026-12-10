// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import {
    withDictionaryEnglishCopy,
    withEnglishCopy,
} from '../../helpers/englishSource.js';

describe('withEnglishCopy', () => {
    it('restores swept one-argument calls without hiding argument-bearing calls', () => {
        expect(withEnglishCopy("t('common.confirm'); t('test.unswept')"))
            .toBe("'Confirm'; t('test.unswept')");
        expect(withEnglishCopy("t('screen.CoinpayForm.payOrder', {}, 'Fallback')"))
            .toBe("t('screen.CoinpayForm.payOrder', {}, 'Fallback')");
        expect(withEnglishCopy("t('common.confirm', {}, 'Fallback')"))
            .toBe("t('common.confirm', {}, 'Fallback')");
    });

    it('keeps the smoke helper output compatible with its original transformer', () => {
        const dictionary = {
            'copy.label': "Owner's label",
            'copy.title': 'Say "hello"',
        };
        const source = [
            "get label() { return t('copy.label'); }",
            "label: t('copy.label')",
            " title={t('copy.title')}",
            "t('copy.label', {}, 'Fallback')",
        ].join('\n');

        expect(withDictionaryEnglishCopy(source, dictionary)).toBe([
            "get label() { return 'Owner\\'s label'; }",
            "label: 'Owner\\'s label'",
            ' title="Say &quot;hello&quot;"',
            "'Owner\\'s label'",
        ].join('\n'));
    });
});
