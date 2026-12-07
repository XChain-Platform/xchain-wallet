// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import { afterEach, describe, expect, it } from 'vitest';

import {
    availableLocales,
    getLocale,
    setLocale,
    t,
} from '../../../packages/core/src/i18n/index.js';
import en from '../../../packages/core/src/i18n/locales/en/index.js';
import es from '../../../packages/core/src/i18n/locales/es/index.js';

const localeUnderTest = 'es';
const actionNames = new Set([
    'ADDRESS', 'AIRDROP', 'BATCH', 'BET', 'BROADCAST', 'CALLBACK', 'COINPAY',
    'COLLECT', 'DELEGATE', 'DEPLOY', 'DEPOSIT', 'DESTROY', 'DISPENSER',
    'DIVIDEND', 'EXECUTE', 'FILE', 'ISSUE', 'LINK', 'LIST', 'MESSAGE', 'MINT',
    'ORDER', 'PRICE', 'SEND', 'SLEEP', 'STAKE', 'SWAP', 'SWEEP', 'UNSTAKE',
    'VOTE', 'WITHDRAW', 'XBRIDGE',
]);
const brandNames = ['CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor', 'Cloudflare', 'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard', 'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano', 'WebHID', 'WebUSB', 'MetaMask', 'XChain'];
const staticTickers = new Set(['BTC', 'MYTOKEN', 'TICK1', 'TICK2', 'XCHAIN']);
const translatedUiLabels = new Set([
    'BUY', 'SELL', 'NEW', 'ALL', 'MAX', 'MIN', 'ON', 'OFF', 'OK', 'YES', 'NO',
    'LIVE', 'BETA', 'FREE', 'SOON', 'HOT', 'TOP', 'OPEN', 'CLOSED', 'PAID',
    'DUE', 'SENT', 'FAILED', 'PENDING', 'ID', 'NOT',
]);

const englishNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/*.test-only.js',
    ],
    { eager: true },
);
const spanishNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/es/*.js',
        '../../../packages/core/src/i18n/locales/es/screens/*.js',
        '!../../../packages/core/src/i18n/locales/es/index.js',
        '!../../../packages/core/src/i18n/locales/es/screens/index.js',
    ],
    { eager: true },
);

function namespaceName(path) {
    return path.split('/locales/').at(-1).split('/').slice(1).join('/');
}

function modulesByName(modules) {
    return Object.fromEntries(
        Object.entries(modules).map(([path, module]) => [namespaceName(path), module.default]),
    );
}

const englishByName = modulesByName(englishNamespaceModules);
const spanishByName = modulesByName(spanishNamespaceModules);
const presentNamespaces = Object.keys(spanishByName).sort();
const topLevelNamespaces = presentNamespaces.filter((name) => (
    !name.includes('/') && Object.keys(englishByName[name] ?? {}).length > 0
));
const translationEntries = presentNamespaces.flatMap((name) =>
    Object.entries(spanishByName[name] ?? {}).flatMap(([key, spanish]) => (
        typeof en[key] === 'string'
            ? [{ english: en[key], key, spanish }]
            : []
    )),
);

function icuStructure(message) {
    const canonicalize = (nodes) =>
        nodes
            .flatMap((node) => {
                if (node.type === TYPE.literal) return [];
                if (node.type === TYPE.pound) return [{ type: node.type }];
                if (node.type === TYPE.tag) {
                    return [{
                        type: node.type,
                        value: node.value,
                        children: canonicalize(node.children),
                    }];
                }

                const entry = { type: node.type, value: node.value };
                if (node.type === TYPE.select || node.type === TYPE.plural) {
                    entry.branches = Object.fromEntries(
                        Object.keys(node.options)
                            .sort()
                            .map((branch) => [branch, canonicalize(node.options[branch].value)]),
                    );
                    if (node.type === TYPE.plural) {
                        entry.offset = node.offset;
                        entry.pluralType = node.pluralType;
                    }
                }
                return [entry];
            })
            .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));

    return canonicalize(parse(message));
}

function literalText(message) {
    const literals = [];
    const visit = (nodes) => {
        for (const node of nodes) {
            if (node.type === TYPE.literal) literals.push(node.value);
            if (node.type === TYPE.tag) visit(node.children);
            for (const option of Object.values(node.options ?? {})) visit(option.value);
        }
    };

    visit(parse(message));
    return literals.join(' ');
}

function withoutAllowedLiterals(message) {
    return literalText(message)
        .replace(/(?:https?|chrome):\/\/\S*/g, ' ')
        .replace(/(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi, ' ')
        .replace(/XChain Wallet|XChain/g, ' ')
        .replace(/[A-Z][A-Z0-9]*/g, (word) => (
            actionNames.has(word) || staticTickers.has(word) ? ' ' : word
        ));
}

function isTranslationExempt(message) {
    if (!/\p{L}/u.test(message)) return true;
    return !/[\p{L}\p{N}]/u.test(withoutAllowedLiterals(message));
}

function protectedIdentifiers(message) {
    return (literalText(message).match(/\b[A-Z][A-Z0-9]*\b/g) ?? [])
        .filter((word) => actionNames.has(word) || staticTickers.has(word))
        .sort();
}

function latinWords(message) {
    return withoutAllowedLiterals(message).match(/\p{Script=Latin}{3,}/gu) ?? [];
}

describe('Spanish locale', () => {
    afterEach(async () => {
        await setLocale('en');
    });

    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(es['common.back']);
    });

    it('has no extra keys in any present namespace', () => {
        const extra = presentNamespaces.flatMap((name) => {
            const englishKeys = new Set(Object.keys(englishByName[name] ?? {}));
            return Object.keys(spanishByName[name] ?? {})
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });

        expect(extra).toEqual([]);
    });

    it('reads every screens file Spanish has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/es/screens'),
            )
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        expect(presentNamespaces.filter((name) => name.startsWith('screens/')))
            .toEqual(screenFiles);
    });

    it('keeps every ICU argument type, selector, and branch key', () => {
        const mismatches = translationEntries.flatMap(({ english, key, spanish }) => (
            JSON.stringify(icuStructure(spanish)) === JSON.stringify(icuStructure(english))
                ? []
                : [key]
        ));

        expect(mismatches).toEqual([]);
    });

    it('keeps tickers and SDK action identifiers unchanged', () => {
        const mismatches = translationEntries.flatMap(({ english, key, spanish }) => (
            JSON.stringify(protectedIdentifiers(spanish))
                === JSON.stringify(protectedIdentifiers(english))
                ? []
                : [key]
        ));

        expect(mismatches).toEqual([]);
    });

    it('has no empty translation for non-empty English copy', () => {
        const empty = translationEntries.flatMap(({ english, key, spanish }) => (
            english.trim() !== '' && (typeof spanish !== 'string' || spanish.trim() === '')
                ? [key]
                : []
        ));

        expect(empty).toEqual([]);
    });

    it('is translated rather than copied from English', () => {
        const eligible = translationEntries.filter(({ english }) => !isTranslationExempt(english));
        const unchanged = eligible.filter(({ english, spanish }) => spanish === english);
        const unchangedRatio = unchanged.length / eligible.length;
        const examples = unchanged.slice(0, 20).map(({ key }) => key).join(', ');

        expect(
            unchangedRatio,
            `${unchanged.length}/${eligible.length} unchanged eligible values; examples: ${examples}`,
        ).toBeLessThan(0.05);
    });

    it('tests every top-level namespace file Spanish has', () => {
        const namespaceFiles = readdirSync(
            resolve('packages/core/src/i18n/locales/es'),
        )
            .filter((name) => name.endsWith('.js') && name !== 'index.js')
            .filter((name) => Object.keys(englishByName[name] ?? {}).length > 0)
            .sort();

        expect(topLevelNamespaces).toEqual(namespaceFiles);
    });

    it("has a non-empty namespace file for every non-empty English namespace of this part", () => {
        const missing = topLevelNamespaces.filter((name) => (
            Object.keys(spanishByName[name] ?? {}).length === 0
        ));

        expect(missing).toEqual([]);
    });

    it("keeps brand names, product names and all-capital tokens unchanged in Latin letters", () => {
        const lost = translationEntries.flatMap(({ english, key, spanish }) => {
            const tokens = [
                ...brandNames.filter((name) => english.includes(name)),
                ...(english.includes("XChain Wallet") ? ["XChain Wallet"] : []),
                ...(english.match(/\b[A-Z][A-Z0-9]+\b/g) ?? [])
                    .filter((token) => !translatedUiLabels.has(token)),
            ];
            const absent = [...new Set(tokens)].filter((token) => !spanish.includes(token));
            return absent.length === 0 ? [] : [key + ": " + absent.join(", ")];
        });

        expect(lost).toEqual([]);
    });
});
