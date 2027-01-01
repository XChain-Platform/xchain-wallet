// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Only the first addresses of a wallet are checked, so no language may say that
// a wallet, or an address of it, is unused.

import { describe, expect, it } from 'vitest';

const locales = import.meta.glob('../../../packages/core/src/i18n/locales/*/importWallet.js', { eager: true });

const NO_USE_FOUND = {
    ar: ['لم نجد أي استخدام', 'العناوين الأولى'],
    en: ['No use found', 'no use on the first addresses'],
    es: ['No se encontró uso', 'primeras direcciones'],
    ja: ['使用履歴は見つかりません', '最初のほうのアドレス'],
    ko: ['사용 기록을 찾지 못함', '처음 몇 개 주소'],
    'pt-BR': ['Nenhum uso encontrado', 'primeiros endereços'],
    ru: ['Использование не найдено', 'первых адресов'],
    'zh-CN': ['未发现使用记录', '前几个地址'],
};

describe('the "Which wallet?" texts', () => {
    it('are checked in every language that has them', () => {
        expect(Object.keys(locales).map((file) => file.split('/').at(-2)).sort()).toEqual(Object.keys(NO_USE_FOUND).sort());
    });

    it.each(Object.entries(NO_USE_FOUND))('say in %s that no use was found, on the first addresses only', (locale, [row, scope]) => {
        const messages = locales[`../../../packages/core/src/i18n/locales/${locale}/importWallet.js`].default;

        expect(messages['importWallet.which.unused'].startsWith(row)).toBe(true);
        expect(messages['importWallet.which.noneUsed']).toContain(scope);
    });
});
