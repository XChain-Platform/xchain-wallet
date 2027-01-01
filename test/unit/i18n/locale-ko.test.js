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
import ko from '../../../packages/core/src/i18n/locales/ko/index.js';

const localeUnderTest = 'ko';
const latinFreeLocales = new Set(['ar', 'ja', 'ko', 'ru', 'zh-CN']);
const actionNames = new Set([
    'ADDRESS', 'AIRDROP', 'BATCH', 'BET', 'BROADCAST', 'CALLBACK', 'COINPAY',
    'COLLECT', 'DELEGATE', 'DEPLOY', 'DEPOSIT', 'DESTROY', 'DISPENSER',
    'DIVIDEND', 'EXECUTE', 'FILE', 'ISSUE', 'LINK', 'LIST', 'MESSAGE', 'MINT',
    'ORDER', 'PRICE', 'SEND', 'SLEEP', 'STAKE', 'SWAP', 'SWEEP', 'UNSTAKE',
    'VOTE', 'WITHDRAW', 'XBRIDGE',
]);
const staticTickers = new Set(['BTC', 'MYTOKEN', 'TICK1', 'TICK2', 'XCHAIN']);
const PROTECTED_NAMES = new Set([
    'XChain Wallet', 'XChain Platform', 'iPhone',
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain', 'DeFi', 'NFT', 'FreeWallet',
    'Dogewallet', 'PartyWallet', 'Counterparty', 'Counterwallet', 'Taproot', 'dApp', 'JavaScript',
    'Discord', 'Facebook', 'GitHub', 'Instagram', 'LinkedIn', 'Medium', 'Reddit', 'Telegram', 'Twitter', 'YouTube',
    'Unix', 'meta',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
]);
// A common noun here, not the Counterparty protocol name.
const translatedNameKeys = new Map([
    ['screen.MessagingInbox.counterpartyPublicKey', new Set(['Counterparty'])],
]);
const TRANSLATED_UI_WORDS = new Set([
    'BUY', 'SELL', 'NEW', 'ALL', 'MAX', 'MIN', 'ON', 'OFF', 'OK', 'YES', 'NO',
    'LIVE', 'BETA', 'FREE', 'SOON', 'HOT', 'TOP', 'OPEN', 'CLOSED', 'PAID',
    'DUE', 'SENT', 'FAILED', 'PENDING', 'NOT',
]);
const COPIED_IDENTIFIER_LOWERCASE_TOKENS = new Set([
    'txt', 'psbt', 'base64', 'bitcoin', 'xchain',
    'asc', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'json', 'csv',
]);
const LATIN_IDENTIFIER_EXEMPTIONS = new Map([
    ['contacts.exportCard.actionLine', {
        identifiers: ['vCard'],
        reason: 'vCard is the English source file format name.',
    }],
    ['contacts.profile.error.email', {
        identifiers: ['name'],
        reason: 'name is part of the English source email-address example.',
    }],
    ['contacts.settings.csvAddressesOnly', {
        identifiers: ['vCard'],
        reason: 'vCard is the English source file format name.',
    }],
    ['contacts.settings.exportRowLine', {
        identifiers: ['vCard'],
        reason: 'vCard is the English source file format name.',
    }],
    ['contacts.settings.importRowLine', {
        identifiers: ['vCard'],
        reason: 'vCard is the English source file format name.',
    }],
    ['contacts.settings.vcardFile', {
        identifiers: ['vCard'],
        reason: 'vCard is the English source file format name.',
    }],
    ['screen.WatcherExport.bbqrCompatibleWallets', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.WatcherExport.bbqrHex', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.CoSignerProvision.agentPublicKeyPlaceholder', {
        identifiers: ['02abcdef'],
        reason: '02abcdef is the English source public-key example.',
    }],
    ['screen.psbtSignForm.bbqrIncomplete', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.psbtSignForm.pasteOrImport', {
        identifiers: ['psbt'],
        reason: 'psbt is the English source file extension.',
    }],
    ['screen.psbtSignForm.bbqrReadFailed', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.psbtSignForm.bbqrMixed', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.psbtSignForm.bbqrAssemblyFailed', {
        identifiers: ['BBQr'],
        reason: 'BBQr is the English source format name.',
    }],
    ['screen.psbtSignForm.fileTooLarge', {
        identifiers: ['psbt'],
        reason: 'psbt is the English source file extension.',
    }],
    ['screen.psbtSignForm.fileReadFailed', {
        identifiers: ['psbt'],
        reason: 'psbt is the English source file extension.',
    }],
    ['screen.psbtSignForm.codeRequired', {
        identifiers: ['psbt'],
        reason: 'psbt is the English source file extension.',
    }],
    ['screen.psbtSignForm.codeHelp', {
        identifiers: ['cHNid', 'psbt'],
        reason: 'cHNid and psbt are English source code and extension examples.',
    }],
    ['screen.psbtSignForm.codePlaceholder', {
        identifiers: ['cHNid', 'psbt'],
        reason: 'cHNid and psbt are English source code and extension examples.',
    }],
    ['screen.psbtSignForm.filePlaceholder', {
        identifiers: ['psbt'],
        reason: 'psbt is the English source file extension.',
    }],
]);

const englishNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
    ],
    { eager: true },
);
const koreanNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ko/*.js',
        '!../../../packages/core/src/i18n/locales/ko/index.js',
    ],
    { eager: true },
);
const englishScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/*.test-only.js',
    ],
    { eager: true },
);
const koreanScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ko/screens/*.js',
        '!../../../packages/core/src/i18n/locales/ko/screens/index.js',
    ],
    { eager: true },
);

function namespaceName(path) {
    return path.split('/').at(-1);
}

function screenName(path) {
    return `screens/${namespaceName(path)}`;
}

function modulesByName(modules, nameFromPath = namespaceName) {
    return Object.fromEntries(
        Object.entries(modules).map(([path, module]) => [nameFromPath(path), module.default]),
    );
}

const englishByName = modulesByName(englishNamespaceModules);
const koreanByName = modulesByName(koreanNamespaceModules);
const englishScreensByName = modulesByName(englishScreenModules, screenName);
const koreanScreensByName = modulesByName(koreanScreenModules, screenName);
const presentNamespaces = Object.keys(koreanByName).sort();
const presentScreens = Object.keys(koreanScreensByName).sort();
const namespaceTranslationEntries = presentNamespaces.flatMap((name) =>
    Object.entries(koreanByName[name] ?? {}).flatMap(([key, korean]) => (
        typeof en[key] === 'string'
            ? [{ english: en[key], key, korean }]
            : []
    )),
);
const screenTranslationEntries = presentScreens.flatMap((name) =>
    Object.entries(koreanScreensByName[name] ?? {}).flatMap(([key, korean]) => {
        const english = englishScreensByName[name]?.[key];
        return typeof english === 'string' ? [{ english, key, korean }] : [];
    }),
);
const translationEntries = [...namespaceTranslationEntries, ...screenTranslationEntries];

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

function protectedNamesAndTokens(message) {
    const text = literalText(message);
    return [...new Set([
        ...[...PROTECTED_NAMES].filter((name) => (
            name === 'meta'
                ? /(?<![\p{L}\p{N}_])meta(?![\p{L}\p{N}_])/u.test(text)
                : text.includes(name)
        )),
        ...(text.match(/\b(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}\b/g) ?? [])
            .filter((word) => !TRANSLATED_UI_WORDS.has(word)),
    ])].sort();
}

function withoutAllowedLiterals(message, english = message) {
    let text = literalText(message)
        .replace(/\b[a-z][a-z0-9+.-]*:(?:\/\/)?\S*/gi, ' ')
        .replace(/(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi, ' ');
    for (const name of [...PROTECTED_NAMES].sort((a, b) => b.length - a.length)) {
        text = name === 'meta'
            ? text.replace(/(?<![\p{L}\p{N}_])meta(?![\p{L}\p{N}_])/gu, ' ')
            : text.replaceAll(name, ' ');
    }
    const allowedTokens = new Set(protectedNamesAndTokens(english));
    return text
        .replace(/\b(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,}\b/g, (word) => (
            allowedTokens.has(word) || TRANSLATED_UI_WORDS.has(word) ? ' ' : word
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

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function removeCopiedLatinIdentifiers(text, english) {
    const englishText = literalText(english);
    const words = text.match(/[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*/gu) ?? [];
    let result = text;
    for (const word of new Set(words)) {
        const identifierLike = /\d/u.test(word)
            || /[A-Z]/u.test(word.slice(1))
            || /^[a-f\d]+$/u.test(word)
            || COPIED_IDENTIFIER_LOWERCASE_TOKENS.has(word);
        const pattern = `(?<![A-Za-z0-9])${escapeRegExp(word)}(?![A-Za-z0-9])`;
        if (identifierLike && new RegExp(pattern, 'u').test(englishText)) {
            result = result.replace(new RegExp(pattern, 'gu'), ' ');
        }
    }
    return result;
}

function latinWords(message, english, key) {
    let text = withoutAllowedLiterals(message, english);
    const englishText = literalText(english);
    const exemption = LATIN_IDENTIFIER_EXEMPTIONS.get(key);
    for (const identifier of exemption?.identifiers ?? []) {
        if (englishText.includes(identifier)) text = text.replaceAll(identifier, ' ');
    }
    return removeCopiedLatinIdentifiers(text, english)
        .match(/\p{Script=Latin}{3,}/gu) ?? [];
}

describe('Korean locale', () => {
    afterEach(async () => {
        await setLocale('en');
    });

    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(ko['common.back']);
    });

    it('has no extra keys in any present namespace', () => {
        const extraNamespaces = presentNamespaces.flatMap((name) => {
            const englishKeys = new Set(Object.keys(englishByName[name] ?? {}));
            return Object.keys(koreanByName[name] ?? {})
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });
        const extraScreens = presentScreens.flatMap((name) => {
            const englishKeys = new Set(Object.keys(englishScreensByName[name] ?? {}));
            return Object.keys(koreanScreensByName[name] ?? {})
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });

        expect([...extraNamespaces, ...extraScreens]).toEqual([]);
    });

    it('has no empty namespace file where English has keys', () => {
        const empty = presentNamespaces.filter((name) => (
            Object.keys(englishByName[name] ?? {}).length > 0
            && Object.keys(koreanByName[name] ?? {}).length === 0
        ));

        expect(empty).toEqual([]);
    });

    it('reads every screens file Korean has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/ko/screens'),
            )
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        expect(presentScreens).toEqual(screenFiles);
    });

    it('keeps every ICU argument type, selector, and branch key', () => {
        const mismatches = translationEntries.flatMap(({ english, key, korean }) => (
            JSON.stringify(icuStructure(korean)) === JSON.stringify(icuStructure(english))
                ? []
                : [key]
        ));

        expect(mismatches).toEqual([]);
    });

    it('keeps tickers and SDK action identifiers unchanged', () => {
        const mismatches = translationEntries.flatMap(({ english, key, korean }) => (
            JSON.stringify(protectedIdentifiers(korean))
                === JSON.stringify(protectedIdentifiers(english))
                ? []
                : [key]
        ));

        expect(mismatches).toEqual([]);
    });

    it('keeps brand names and English all-capital tokens unchanged', () => {
        const mismatches = translationEntries.flatMap(({ english, key, korean }) => {
            const missing = protectedNamesAndTokens(english)
                .filter((name) => !literalText(korean).includes(name))
                .filter((name) => !(translatedNameKeys.get(key)?.has(name)));
            return missing.length === 0 ? [] : [`${key}: ${missing.join(', ')}`];
        });

        expect(mismatches).toEqual([]);
    });

    it('has no empty translation for non-empty English copy', () => {
        const empty = translationEntries.flatMap(({ english, key, korean }) => (
            english.trim() !== '' && (typeof korean !== 'string' || korean.trim() === '')
                ? [key]
                : []
        ));

        expect(empty).toEqual([]);
    });

    it('is translated rather than copied from English', () => {
        const eligible = translationEntries.filter(({ english }) => !isTranslationExempt(english));
        const unchanged = eligible.filter(({ english, korean }) => korean === english);
        const unchangedRatio = unchanged.length / eligible.length;
        const examples = unchanged.slice(0, 20).map(({ key }) => key).join(', ');

        expect(
            unchangedRatio,
            `${unchanged.length}/${eligible.length} unchanged eligible values; examples: ${examples}`,
        ).toBeLessThan(0.05);
    });

    it('limits Latin identifier exemptions to documented English source tokens', () => {
        const entriesByKey = new Map(translationEntries.map((entry) => [entry.key, entry]));
        const invalid = [...LATIN_IDENTIFIER_EXEMPTIONS].flatMap(([
            key,
            { identifiers, reason },
        ]) => {
            const entry = entriesByKey.get(key);
            if (!entry) return [`${key}: missing translation entry`];
            if (reason.trim() === '') return [`${key}: missing reason`];
            const englishText = literalText(entry.english);
            const koreanText = literalText(entry.korean);
            return identifiers.flatMap((identifier) => (
                englishText.includes(identifier) && koreanText.includes(identifier)
                    ? []
                    : [`${key}: ${identifier}`]
            ));
        });

        expect(invalid).toEqual([]);
    });

    it('rejects Latin-letter words for every locale that requires a non-Latin script', () => {
        expect([...latinFreeLocales].sort()).toEqual(['ar', 'ja', 'ko', 'ru', 'zh-CN']);
        if (!latinFreeLocales.has(localeUnderTest)) return;

        const untranslated = translationEntries.flatMap(({ english, key, korean }) => {
            const words = latinWords(korean, english, key);
            return words.length === 0 ? [] : [`${key}: ${words.join(', ')}`];
        });

        expect(untranslated).toEqual([]);
    });

    it('allows copied technical identifiers but rejects ordinary English words', () => {
        const english = 'Keep token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        const korean = 'token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        expect(latinWords(korean, english, 'fixture')).toEqual(['wallet']);
    });
});
