// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import ar from '../../../packages/core/src/i18n/locales/ar/screens/g02b.js';
import en from '../../../packages/core/src/i18n/locales/en/screens/g02b.js';
import es from '../../../packages/core/src/i18n/locales/es/screens/g02b.js';
import ja from '../../../packages/core/src/i18n/locales/ja/screens/g02b.js';
import ko from '../../../packages/core/src/i18n/locales/ko/screens/g02b.js';
import ptBR from '../../../packages/core/src/i18n/locales/pt-BR/screens/g02b.js';
import ru from '../../../packages/core/src/i18n/locales/ru/screens/g02b.js';
import zhCN from '../../../packages/core/src/i18n/locales/zh-CN/screens/g02b.js';

const translations = {
    ar: ['غير موقّع', 'مخرج الحامل'],
    en: ['Unsigned', 'Carrier output'],
    es: ['Sin firmar', 'Salida portadora'],
    ja: ['未署名', 'キャリア出力'],
    ko: ['서명되지 않음', '캐리어 출력'],
    'pt-BR': ['Não assinado', 'Saída portadora'],
    ru: ['Не подписано', 'Выход-носитель'],
    'zh-CN': ['未签名', '载体输出'],
};

const messages = { ar, en, es, ja, ko, 'pt-BR': ptBR, ru, 'zh-CN': zhCN };

describe('watcher bundle status strings', () => {
    it.each(Object.keys(messages))('%s translates unsigned and carrier output', (locale) => {
        expect([
            messages[locale]['screen.WatcherBundleSummary.unsigned'],
            messages[locale]['screen.WatcherBundleSummary.carrierOutput'],
        ]).toEqual(translations[locale]);
    });

    it.each(['ar', 'ja', 'ko', 'ru', 'zh-CN'])('%s contains no English words', (locale) => {
        const values = translations[locale];
        expect(values.join(' ')).not.toMatch(/[A-Za-z]+/);
    });
});
