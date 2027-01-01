// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import { IntlMessageFormat } from 'intl-messageformat';
import { afterAll, describe, expect, it } from 'vitest';

import {
    availableLocales,
    getDirection,
    getLocale,
    setLocale,
    t,
} from '../../../packages/core/src/i18n/index.js';
import ar from '../../../packages/core/src/i18n/locales/ar/index.js';
import en from '../../../packages/core/src/i18n/locales/en/index.js';

const arNamespaces = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ar/*.js',
        '../../../packages/core/src/i18n/locales/ar/screens/*.js',
        '!../../../packages/core/src/i18n/locales/ar/index.js',
        '!../../../packages/core/src/i18n/locales/ar/screens/index.js',
    ],
);
const enNamespaces = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/*.test-only.js',
    ],
);

const PROTECTED_NAMES = new Set([
    'XChain Wallet', 'iPhone', 'FreeWallet', 'Dogewallet', 'PartyWallet', 'Counterwallet',
    'Counterparty',
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain', 'JavaScript', 'Ed25519', 'Unix', 'BBQr',
    'meta.name', 'meta.description', ' meta ', 'vCard', 'name@example.com',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
]);
const LATIN_IDENTIFIER_NAMES = new Set([
    'FreeWallet', 'Dogewallet', 'PartyWallet', 'Counterwallet', 'Counterparty',
]);
const TRANSLATED_UI_WORDS = new Set([
    'BUY', 'SELL', 'NEW', 'ALL', 'MAX', 'MIN', 'ON', 'OFF', 'OK', 'YES', 'NO',
    'LIVE', 'BETA', 'FREE', 'SOON', 'HOT', 'TOP', 'OPEN', 'CLOSED', 'PAID',
    'DUE', 'SENT', 'FAILED', 'PENDING', 'ID', 'NOT', 'BEFORE',
]);
const LOWERCASE_IDENTIFIER_TOKENS = new Set([
    'txt', 'psbt', 'base64', 'bitcoin', 'xchain',
    'asc', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'json', 'csv',
]);

function namespaceNames(modules) {
    return Object.keys(modules)
        .map((file) => file.split('/locales/').at(-1).split('/').slice(1).join('/'))
        .sort();
}

function placeholderNames(message, locale) {
    const names = [];
    const visit = (elements) => {
        for (const element of elements) {
            if (element.type >= 1 && element.type <= 6) names.push(element.value);
            for (const option of Object.values(element.options ?? {})) visit(option.value);
            if (element.children) visit(element.children);
        }
    };
    visit(new IntlMessageFormat(message, locale).getAst());
    return names.sort();
}

const PLURAL_CATEGORIES = new Set([
    ...new Intl.PluralRules('ar').resolvedOptions().pluralCategories,
    ...new Intl.PluralRules('en').resolvedOptions().pluralCategories,
]);

function branchKeys(element) {
    const keys = Object.keys(element.options);
    if (element.type !== TYPE.plural) return keys.sort().join(',');
    const exact = keys.filter((key) => key.startsWith('=')).sort();
    const named = keys.filter((key) => !key.startsWith('='));
    const valid = named.includes('other') && named.every((key) => PLURAL_CATEGORIES.has(key));
    return `plural[${exact.join(',')}]${valid ? '' : `:${named.sort().join(',')}`}`;
}

function icuContract(message) {
    const argumentsAndTypes = [];
    const selectors = [];
    const visit = (elements) => {
        for (const element of elements) {
            if (element.type >= TYPE.argument && element.type <= TYPE.plural) {
                const argumentType = element.type === TYPE.plural
                    ? `${element.type}:${element.pluralType}`
                    : element.type;
                argumentsAndTypes.push(`${element.value}:${argumentType}`);
            }
            if (element.type === TYPE.select || element.type === TYPE.plural) {
                selectors.push(`${element.value}:${branchKeys(element)}`);
                for (const option of Object.values(element.options)) visit(option.value);
            }
            if (element.children) visit(element.children);
        }
    };
    visit(parse(message, { ignoreTag: true }));
    return {
        argumentsAndTypes: argumentsAndTypes.sort(),
        selectors: selectors.sort(),
    };
}

function literalText(message) {
    const literals = [];
    const visit = (elements) => {
        for (const element of elements) {
            if (element.type === TYPE.literal) literals.push(element.value);
            for (const option of Object.values(element.options ?? {})) visit(option.value);
            if (element.children) visit(element.children);
        }
    };
    visit(parse(message, { ignoreTag: true }));
    return literals.join(' ');
}

function protectedNamesAndTokens(message) {
    const text = literalText(message);
    return [...new Set([
        ...[...PROTECTED_NAMES]
            .filter((name) => !LATIN_IDENTIFIER_NAMES.has(name) && text.includes(name)),
        ...(text.match(/\b(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}\b/g) ?? [])
            .filter((word) => !TRANSLATED_UI_WORDS.has(word)),
    ])].sort();
}

function withoutAllowedNames(text, english = text) {
    let rest = text;
    for (const name of [...PROTECTED_NAMES].sort((a, b) => b.length - a.length)) {
        rest = rest.replaceAll(name, ' ');
    }
    rest = rest
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]*/giu, ' ')
        .replace(/\bwww\.[^\s]+/giu, ' ')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu, ' ');
    const englishText = literalText(english);
    rest = rest.replace(/[A-Za-z][A-Za-z0-9]*/gu, (word) => {
        const identifierLike = /\d/u.test(word)
            || /[A-Z]/u.test(word.slice(1))
            || /^[a-f0-9]+$/iu.test(word)
            || LOWERCASE_IDENTIFIER_TOKENS.has(word);
        return englishText.includes(word) && identifierLike ? ' ' : word;
    });
    const allowedTokens = new Set(protectedNamesAndTokens(english));
    return rest.replace(/\b(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}\b/gu, (word) => (
        allowedTokens.has(word) || TRANSLATED_UI_WORDS.has(word) ? ' ' : word
    ));
}

function requiresTranslation(value) {
    const rest = withoutAllowedNames(value)
        .replace(/\{[^{}]+\}/gu, ' ')
        .replace(/\b[A-Z][A-Z0-9]*\b/gu, ' ');
    return /\p{L}/u.test(rest);
}

const translationKeys = Object.keys(ar).filter((key) => typeof en[key] === 'string');

afterAll(async () => {
    await setLocale('en');
});

describe('Arabic locale', () => {
    it('loads through locale discovery as right-to-left copy', async () => {
        expect(availableLocales()).toContain('ar');
        await expect(setLocale('ar')).resolves.toBe('ar');
        expect(getLocale()).toBe('ar');
        expect(getDirection()).toBe('rtl');
        expect(t('common.cancel')).toBe(ar['common.cancel']);
    });

    it('has no namespace file absent from English', () => {
        const englishNamespaces = new Set(namespaceNames(enNamespaces));
        const extra = namespaceNames(arNamespaces).filter((name) => !englishNamespaces.has(name));
        expect(extra).toEqual([]);
    });

    it('has no empty namespace file where English has keys', async () => {
        const englishNamespaces = new Map(Object.entries(enNamespaces).map(([file, load]) => (
            [file.split('/locales/').at(-1).split('/').slice(1).join('/'), load]
        )));
        const empty = await Promise.all(Object.entries(arNamespaces).map(async ([file, load]) => {
            const name = file.split('/locales/').at(-1).split('/').slice(1).join('/');
            const [arabicModule, englishModule] = await Promise.all([
                load(),
                englishNamespaces.get(name)(),
            ]);
            return Object.keys(arabicModule.default).length === 0
                && Object.keys(englishModule.default).length > 0
                ? name
                : null;
        }));
        expect(empty.filter(Boolean)).toEqual([]);
    });

    it('merges every Arabic namespace file into the dictionary', async () => {
        const missing = (await Promise.all(Object.entries(arNamespaces).map(async ([file, load]) => {
            const messages = (await load()).default;
            return Object.keys(messages)
                .filter((key) => !Object.hasOwn(ar, key))
                .map((key) => `${file.split('/locales/ar/').at(-1)}: ${key}`);
        }))).flat();
        expect(missing).toEqual([]);
    });

    it('reads every screens file Arabic has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/ar/screens'),
            )
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        expect(namespaceNames(arNamespaces).filter((name) => name.startsWith('screens/')))
            .toEqual(screenFiles);
    });

    it('has no extra keys against the current English dictionary', () => {
        const extra = Object.keys(ar).filter((key) => typeof en[key] !== 'string');
        expect(extra).toEqual([]);
    });

    it('keeps every ICU placeholder', () => {
        const mismatches = translationKeys.filter((key) => (
            JSON.stringify(placeholderNames(ar[key], 'ar'))
            !== JSON.stringify(placeholderNames(en[key], 'en'))
        ));
        expect(mismatches).toEqual([]);
    });

    it('keeps the ICU argument types, selectors and branch keys', () => {
        const ordinaryTypes = [
            '{value}',
            '{value, number}',
            '{value, date}',
            '{value, time}',
        ].map((message) => JSON.stringify(icuContract(message).argumentsAndTypes));
        expect(new Set(ordinaryTypes).size).toBe(ordinaryTypes.length);

        const mismatches = translationKeys.filter((key) => (
            JSON.stringify(icuContract(ar[key])) !== JSON.stringify(icuContract(en[key]))
        ));
        expect(mismatches).toEqual([]);
    });

    it('keeps brand names and English all-capital tokens unchanged', () => {
        const mismatches = translationKeys.flatMap((key) => {
            const missing = protectedNamesAndTokens(en[key])
                .filter((name) => !literalText(ar[key]).includes(name));
            return missing.length === 0 ? [] : [`${key}: ${missing.join(', ')}`];
        });
        expect(mismatches).toEqual([]);
    });

    it('has no empty value where English has text', () => {
        const empty = translationKeys.filter((key) => en[key].trim() && !ar[key].trim());
        expect(empty).toEqual([]);
    });

    it('leaves under 5 percent of values equal to English', () => {
        const translatedValues = translationKeys.filter((key) => requiresTranslation(en[key]));
        const equalValues = translatedValues.filter((key) => ar[key] === en[key]);
        expect(equalValues.length / translatedValues.length).toBeLessThan(0.05);
    });

    it('allows copied identifier-like words but rejects ordinary English words', () => {
        const english = 'Use bc1q releaseFunds cHNid abcdef txt psbt base64 bitcoin xchain wallet.';
        const identifiers = 'bc1q releaseFunds cHNid abcdef txt psbt base64 bitcoin xchain';

        expect(withoutAllowedNames(identifiers, english).trim()).toBe('');
        expect(withoutAllowedNames('wallet', english)).toBe('wallet');
    });

    it('leaves no Latin-letter word outside the allowed identifiers', () => {
        const problems = translationKeys.flatMap((key) => {
            const words = withoutAllowedNames(literalText(ar[key]), en[key])
                .match(/[A-Za-z][A-Za-z0-9]*/gu) ?? [];
            return words
                .filter((word) => word.length >= 3)
                .map((word) => `${key}: ${word}`);
        });
        expect(problems).toEqual([]);
    });
});
