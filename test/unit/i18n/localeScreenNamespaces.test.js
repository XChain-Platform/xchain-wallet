// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

const screenModules = import.meta.glob(
    '../../../packages/core/src/i18n/locales/{ar,es,ja,ko,pt-BR,ru,zh-CN}/screens/*.js',
    { eager: true, import: 'default' },
);
const precedenceKey = 'screen.localeScreenNamespaces.precedence';

function mockedMessages(value) {
    return { default: { [precedenceKey]: value } };
}

const locales = [
    {
        code: 'es',
        load: () => import(
            '../../../packages/core/src/i18n/locales/es/index.js?screen-namespaces-es'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/es/common.js',
                () => mockedMessages('es top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/es/screens/g05.js',
                () => mockedMessages('es screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/es/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/es/screens/g05.js');
        },
    },
    {
        code: 'zh-CN',
        load: () => import(
            '../../../packages/core/src/i18n/locales/zh-CN/index.js?screen-namespaces-zh-CN'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/zh-CN/common.js',
                () => mockedMessages('zh-CN top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/zh-CN/screens/g05.js',
                () => mockedMessages('zh-CN screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/zh-CN/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/zh-CN/screens/g05.js');
        },
    },
    {
        code: 'ja',
        load: () => import(
            '../../../packages/core/src/i18n/locales/ja/index.js?screen-namespaces-ja'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ja/common.js',
                () => mockedMessages('ja top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ja/screens/g05.js',
                () => mockedMessages('ja screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/ja/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/ja/screens/g05.js');
        },
    },
    {
        code: 'ko',
        load: () => import(
            '../../../packages/core/src/i18n/locales/ko/index.js?screen-namespaces-ko'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ko/common.js',
                () => mockedMessages('ko top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ko/screens/g05.js',
                () => mockedMessages('ko screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/ko/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/ko/screens/g05.js');
        },
    },
    {
        code: 'ru',
        load: () => import(
            '../../../packages/core/src/i18n/locales/ru/index.js?screen-namespaces-ru'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ru/common.js',
                () => mockedMessages('ru top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ru/screens/g05.js',
                () => mockedMessages('ru screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/ru/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/ru/screens/g05.js');
        },
    },
    {
        code: 'pt-BR',
        load: () => import(
            '../../../packages/core/src/i18n/locales/pt-BR/index.js?screen-namespaces-pt-BR'
        ),
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/pt-BR/common.js',
                () => mockedMessages('pt-BR top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/pt-BR/screens/g05.js',
                () => mockedMessages('pt-BR screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/pt-BR/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/pt-BR/screens/g05.js');
        },
    },
    {
        code: 'ar',
        load: () => import(
            '../../../packages/core/src/i18n/locales/ar/index.js?screen-namespaces-ar'
        ),
        namedExport: 'ar',
        mockPrecedence: () => {
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ar/common.js',
                () => mockedMessages('ar top-level'),
            );
            vi.doMock(
                '../../../packages/core/src/i18n/locales/ar/screens/g05.js',
                () => mockedMessages('ar screen'),
            );
        },
        unmockPrecedence: () => {
            vi.doUnmock('../../../packages/core/src/i18n/locales/ar/common.js');
            vi.doUnmock('../../../packages/core/src/i18n/locales/ar/screens/g05.js');
        },
    },
];

function screensFor(code) {
    return Object.entries(screenModules)
        .filter(([path]) => path.includes(`/locales/${code}/screens/`))
        .sort(([left], [right]) => left.localeCompare(right));
}

async function loadFresh(locale) {
    vi.resetModules();
    return locale.load();
}

describe('locale screen namespaces', () => {
    it.each(locales)(
        'merges $code screen messages after top-level messages',
        async (locale) => {
            locale.mockPrecedence();
            try {
                const module = await loadFresh(locale);

                expect(module.default[precedenceKey]).toBe(`${locale.code} screen`);
                if (locale.namedExport) {
                    expect(module[locale.namedExport][precedenceKey]).toBe(
                        `${locale.code} screen`,
                    );
                }
            } finally {
                locale.unmockPrecedence();
                vi.resetModules();
            }
        },
    );

    it.each(locales)(
        'loads a real $code screen file through its Vite index glob',
        async (locale) => {
            const [[, messages]] = screensFor(locale.code);
            const [key] = Object.keys(messages);
            const module = await loadFresh(locale);

            expect(module.default[key]).toBe(messages[key]);
            if (locale.namedExport) {
                expect(module[locale.namedExport][key]).toBe(messages[key]);
            }
        },
    );

    it('includes every key from every real locale screen file', async () => {
        for (const locale of locales) {
            const module = await loadFresh(locale);
            for (const [, messages] of screensFor(locale.code)) {
                for (const [key, value] of Object.entries(messages)) {
                    expect(module.default[key]).toBe(value);
                }
            }
        }
    });
});
