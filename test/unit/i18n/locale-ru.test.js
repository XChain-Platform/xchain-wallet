// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
    availableLocales,
    getLocale,
    setLocale,
    t,
} from '../../../packages/core/src/i18n/index.js';
import en from '../../../packages/core/src/i18n/locales/en/index.js';
import ru from '../../../packages/core/src/i18n/locales/ru/index.js';

const localeUnderTest = 'ru';
const require = createRequire(import.meta.url);
const sdkActionNames = new Set(Object.keys(require('xchain-sdk/src/protocol/formats.js')));
const translatedUiLabels = new Set([
    'BUY', 'SELL', 'NEW', 'ALL', 'MAX', 'MIN', 'ON', 'OFF', 'OK', 'YES', 'NO',
    'LIVE', 'BETA', 'FREE', 'SOON', 'HOT', 'TOP', 'OPEN', 'CLOSED', 'PAID',
    'DUE', 'SENT', 'FAILED', 'PENDING', 'ID', 'MB', 'US', 'NOT', 'ONLY',
]);
const copiedIdentifierLowercaseTokens = new Set([
    'txt', 'psbt', 'base64', 'bitcoin', 'xchain',
    'asc', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'json', 'csv',
]);
const protectedIdentifiersByKey = new Map([
    ['contacts.exportCard.actionLine', {
        identifiers: ['vCard'],
        reason: 'vCard is a file format name.',
    }],
    ['contacts.profile.error.email', {
        identifiers: ['name'],
        reason: 'name is the local part of an example email address.',
    }],
    ['contacts.settings.csvAddressesOnly', {
        identifiers: ['vCard'],
        reason: 'vCard is a file format name.',
    }],
    ['contacts.settings.exportRowLine', {
        identifiers: ['vCard'],
        reason: 'vCard is a file format name.',
    }],
    ['contacts.settings.importRowLine', {
        identifiers: ['vCard'],
        reason: 'vCard is a file format name.',
    }],
    ['contacts.settings.vcardFile', {
        identifiers: ['vCard'],
        reason: 'vCard is a file format name.',
    }],
    ['screen.CoSignerAccountList.resizeHint', {
        identifiers: ['Enter'],
        reason: 'Enter is a keyboard key label.',
    }],
    ['screen.CoSignerProvision.agentPublicKeyPlaceholder', {
        identifiers: ['02abcdef'],
        reason: '02abcdef is a hexadecimal public key example.',
    }],
    ['screen.CreateOrderForm.fromHelp', {
        identifiers: ['Cross-Chain Order'],
        reason: 'Cross-Chain Order is the feature name shown in the app.',
    }],
    ['screen.CreatePollForm.extraArgumentsHelp', {
        identifiers: ['treasury'],
        reason: 'treasury is a string in a code example.',
    }],
    ['screen.CreatePollForm.methodToRunHelp', {
        identifiers: ['releaseFunds'],
        reason: 'releaseFunds is a contract method name in a code example.',
    }],
    ['screen.ExecuteContractForm.boolPlaceholder', {
        identifiers: ['true', 'false'],
        reason: 'true and false are boolean code literals.',
    }],
    ['screen.ExecuteContractForm.trueOrFalse', {
        identifiers: ['true', 'false'],
        reason: 'true and false are boolean code literals.',
    }],
    ['screen.Settings.regtestFaucet', {
        identifiers: ['regtest'],
        reason: 'regtest is a network identifier.',
    }],
]);
const translatedProtectedNamesByKey = new Map([
    ['screen.HistoryDetailCard.counterparty', {
        names: ['Counterparty'],
        reason: 'Counterparty is an ordinary field label in this context.',
    }],
    ['screen.MessagingInbox.counterpartyPublicKey', {
        names: ['Counterparty'],
        reason: 'Counterparty means the other person in a conversation here.',
    }],
]);
const russianPluralCategoryKeys = new Set([
    'coSigner.pause.minutes',
    'coSigner.pause.hours',
    'coSigner.pause.days',
    'contacts.import.addsFields',
    'contacts.import.couldNotSave',
    'contacts.import.done',
    'contacts.import.fields',
    'contacts.import.refused',
    'contacts.import.summary',
    'shell.queuedBroadcastBanner.retryAfter',
    'shell.queuedBroadcastBanner.transactionsReady',
    'screen.CoSignerPolicyEditor.addressCount',
    'screen.CoSignerPolicyEditor.limitCount',
    'screen.CoSignerPolicyEditor.outputCount',
    'screen.CoSignerPolicyEditor.thresholdCount',
    'screen.CreateBetFeedForm.dayCount',
    'screen.CreateOrderForm.memberCount',
    'screen.OracleRecordHero.identity',
    'screen.OracleRecordHero.identityOnNetwork',
    'screen.OracleRecordHero.identityOnNetworkSince',
    'screen.OracleRecordHero.identitySince',
    'screen.LargeMultiSend.alreadyPaid',
    'screen.LargeMultiSend.confirmDetail',
    'screen.LargeMultiSend.confirmManyTokens',
    'screen.LargeMultiSend.confirmOneToken',
    'screen.LargeMultiSend.group.payments',
    'screen.LargeMultiSend.leftOutCount',
    'screen.LargeMultiSend.othersUnpaid',
    'screen.LargeMultiSend.pausedCheck',
    'screen.LargeMultiSend.recorded',
    'screen.LargeMultiSend.sendManyTokens',
    'screen.LargeMultiSend.sendOneToken',
    'screen.LargeMultiSend.transaction.sendPeople',
    'screen.LargeMultiSend.unclearPaid',
    'screen.LargeMultiSend.waitingElsewhere',
    'screen.LargeMultiSend.waitingForRecords',
    'screen.Settings.accountCountActive',
    'screen.Settings.walletCountActive',
    'screen.SharedListDirectory.value0MemberValue1',
]);
const protectedNames = [
    'Apple Watch', 'BarcodeDetector', 'Counterparty', 'Counterwallet', 'DevTools',
    'FreeWallet', 'Dogewallet', 'PartyWallet', 'Replace-by-Fee', 'getUserMedia',
    'Android', 'Chromium', 'Forkcoin', 'Mainnet', 'Regtest', 'Taproot', 'Testnet',
    'DeFi', 'iOS', 'localhost', 'Tile', 'xchain-wallet',
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'Safe 3', 'Safe 5', 'Model T', 'Model One', 'Nano S Plus', 'Nano X', 'Flex',
    'Trezor Suite', 'Ledger Live', 'Trezor Connect',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain Platform', 'XChain Wallet', 'XChain', 'BBQr',
    'Punycode', 'JavaScript', 'Unix', 'meta',
    'Discord', 'Facebook', 'GitHub', 'Instagram', 'LinkedIn', 'Medium', 'Reddit', 'Telegram', 'Twitter', 'YouTube',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
].sort((left, right) => right.length - left.length);

const englishNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
    ],
    { eager: true, import: 'default' },
);
const russianNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ru/*.js',
        '!../../../packages/core/src/i18n/locales/ru/index.js',
    ],
    { eager: true, import: 'default' },
);
const englishScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/*.test-only.js',
    ],
    { eager: true, import: 'default' },
);
const russianScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ru/screens/*.js',
        '!../../../packages/core/src/i18n/locales/ru/screens/index.js',
    ],
    { eager: true, import: 'default' },
);

function namespaceName(path) {
    return path.split('/').at(-1);
}

function screenNamespaceName(path) {
    return `screens/${namespaceName(path)}`;
}

function modulesByName(modules, nameFromPath = namespaceName) {
    return Object.fromEntries(
        Object.entries(modules).map(([path, messages]) => [nameFromPath(path), messages]),
    );
}

const englishByName = modulesByName(englishNamespaceModules);
const russianByName = modulesByName(russianNamespaceModules);
const englishScreensByName = modulesByName(englishScreenModules, screenNamespaceName);
const russianScreensByName = modulesByName(russianScreenModules, screenNamespaceName);
const allEnglishByName = { ...englishByName, ...englishScreensByName };
const allRussianByName = { ...russianByName, ...russianScreensByName };
const translationEntries = Object.entries(allRussianByName).flatMap(([name, messages]) =>
    Object.entries(messages).flatMap(([key, russian]) => (
        typeof allEnglishByName[name]?.[key] === 'string'
            ? [{ english: allEnglishByName[name][key], russian, key }]
            : []
    )),
);
const englishPluralCategories = new Intl.PluralRules('en').resolvedOptions().pluralCategories;
const russianPluralCategories = new Intl.PluralRules('ru').resolvedOptions().pluralCategories;

function branchKeys(node, expectedPluralCategories) {
    const keys = Object.keys(node.options);
    if (node.type !== TYPE.plural) return keys.sort().join(',');
    const exact = keys.filter((key) => key.startsWith('=')).sort();
    const named = keys.filter((key) => !key.startsWith('=')).sort();
    const expected = expectedPluralCategories
        && JSON.stringify(named) === JSON.stringify([...englishPluralCategories].sort())
        ? [...expectedPluralCategories].sort()
        : named;
    return `plural[${exact.join(',')}]:${expected.join(',')}`;
}

function icuContract(message, expectedPluralCategories) {
    const argumentsAndTypes = [];
    const selectors = [];
    const visit = (nodes) => {
        for (const node of nodes) {
            if (node.type >= TYPE.argument && node.type <= TYPE.plural) {
                const type = node.type === TYPE.plural
                    ? `${node.type}:${node.pluralType}`
                    : String(node.type);
                argumentsAndTypes.push(`${node.value}:${type}`);
            }
            if (node.type === TYPE.select || node.type === TYPE.plural) {
                selectors.push(`${node.value}:${branchKeys(node, expectedPluralCategories)}`);
                for (const option of Object.values(node.options)) visit(option.value);
            }
            if (node.children) visit(node.children);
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
    const visit = (nodes) => {
        for (const node of nodes) {
            if (node.type === TYPE.literal) literals.push(node.value);
            for (const option of Object.values(node.options ?? {})) visit(option.value);
            if (node.children) visit(node.children);
        }
    };
    visit(parse(message, { ignoreTag: true }));
    return literals.join(' ');
}

function allCapitalTokens(message) {
    return (literalText(message).match(/\b[A-Z][A-Z0-9]{1,}\b/gu) ?? [])
        .filter((token) => !translatedUiLabels.has(token));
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
            || copiedIdentifierLowercaseTokens.has(word);
        const pattern = `(?<![A-Za-z0-9])${escapeRegExp(word)}(?![A-Za-z0-9])`;
        if (identifierLike && new RegExp(pattern, 'u').test(englishText)) {
            result = result.replace(new RegExp(pattern, 'gu'), ' ');
        }
    }
    return result;
}

function containsProtectedName(text, name) {
    return new RegExp(`\\b${escapeRegExp(name)}\\b`, 'gu').test(text);
}

function protectedIdentifiersForKey(key, english) {
    return (protectedIdentifiersByKey.get(key)?.identifiers ?? [])
        .filter((identifier) => english.toLowerCase().includes(identifier.toLowerCase()));
}

function removeAllowedLatin(russian, english, key) {
    const englishCaps = new Set(allCapitalTokens(english));
    let text = literalText(russian)
        .replace(/\b[a-z][a-z0-9+.-]*:(?:\/\/)?[^\s]*/giu, ' ')
        .replace(/\bwww\.[^\s]+/giu, ' ')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu, ' ')
        .replace(/#[A-F0-9]{3,8}\b/gu, ' ');
    for (const name of protectedNames) {
        text = text.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'giu'), ' ');
    }
    for (const identifier of protectedIdentifiersForKey(key, english)) {
        text = text.replace(new RegExp(escapeRegExp(identifier), 'gu'), ' ');
    }
    text = text.replace(/\b[A-Z][A-Z0-9]*\b/gu, (token) => (
        sdkActionNames.has(token)
        || /^[A-Z][A-Z0-9]{1,5}$/u.test(token)
        || englishCaps.has(token)
            ? ' '
            : token
    ));
    return removeCopiedLatinIdentifiers(text, english);
}

function requiresTranslation(message) {
    let text = literalText(message)
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]*/giu, ' ')
        .replace(/\bwww\.[^\s]+/giu, ' ')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu, ' ');
    for (const name of protectedNames) {
        text = text.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'gu'), ' ');
    }
    text = text.replace(/\b[A-Z][A-Z0-9]*\b/gu, (token) => (
        sdkActionNames.has(token) || /^[A-Z0-9]{2,}$/u.test(token) ? ' ' : token
    ));
    return /\p{L}/u.test(text);
}

afterAll(async () => {
    await setLocale('en');
});

describe('Russian locale', () => {
    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(ru['common.back']);
    });

    it('has no extra keys or empty namespace files', () => {
        const topLevelProblems = Object.entries(russianByName).flatMap(([name, messages]) => {
            const englishMessages = englishByName[name];
            if (!englishMessages || Object.keys(englishMessages).length === 0) {
                return [`${name}: missing or empty English namespace`];
            }
            if (!messages || Object.keys(messages).length === 0) {
                return [`${name}: empty Russian namespace`];
            }
            const englishKeys = new Set(Object.keys(englishMessages));
            return Object.keys(messages)
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });
        const screenProblems = Object.entries(russianScreensByName)
            .flatMap(([name, messages]) => {
                const englishKeys = new Set(Object.keys(englishScreensByName[name] ?? {}));
                return Object.keys(messages)
                    .filter((key) => !englishKeys.has(key))
                    .map((key) => `${name}: ${key}`);
            });
        const problems = [...topLevelProblems, ...screenProblems];
        expect(problems).toEqual([]);
    });

    it('reads every screens file Russian has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/ru/screens'),
            )
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        expect(Object.keys(russianScreensByName).sort()).toEqual(screenFiles);
    });

    it('keeps every ICU argument type, selector and branch key', () => {
        const mismatches = translationEntries
            .filter(({ english, russian, key }) => (
                JSON.stringify(icuContract(
                    english,
                    russianPluralCategoryKeys.has(key) ? russianPluralCategories : undefined,
                )) !== JSON.stringify(icuContract(russian))
            ))
            .map(({ key }) => key);
        expect(mismatches).toEqual([]);
    });

    it('has no empty value where English has text', () => {
        const empty = translationEntries
            .filter(({ english, russian }) => english.trim() && !russian.trim())
            .map(({ key }) => key);
        expect(empty).toEqual([]);
    });

    it('leaves fewer than 5 percent of eligible values equal to English', () => {
        const eligible = translationEntries.filter(({ english }) => requiresTranslation(english));
        const equal = eligible.filter(({ english, russian }) => english === russian);
        expect(equal.length / eligible.length).toBeLessThan(0.05);
    });

    it('contains no unapproved Latin-letter word', () => {
        const problems = translationEntries.flatMap(({ english, russian, key }) => {
            const words = removeAllowedLatin(russian, english, key).match(/[A-Za-z]{3,}/gu) ?? [];
            return words.map((word) => `${key}: ${word}`);
        });
        expect(problems).toEqual([]);
    });

    it('allows copied technical identifiers but rejects ordinary English words', () => {
        const english = 'Keep token2 releaseFunds abcdef txt psbt base64 bitcoin xchain ordinary';
        const russian = 'token2 releaseFunds abcdef txt psbt base64 bitcoin xchain ordinary';
        const words = removeAllowedLatin(russian, english, 'fixture')
            .match(/[A-Za-z]{3,}/gu) ?? [];
        expect(words).toEqual(['ordinary']);
    });

    it('preserves brands, product names and all-capital Latin tokens', () => {
        const problems = translationEntries.flatMap(({ english, russian, key }) => {
            const keyIdentifiers = protectedIdentifiersForKey(key, english);
            const translatedNames = translatedProtectedNamesByKey.get(key)?.names ?? [];
            const expected = [
                ...protectedNames.filter((name) => (
                    containsProtectedName(english, name)
                    && !translatedNames.includes(name)
                    && !keyIdentifiers.some((identifier) => (
                        identifier.toLowerCase() === name.toLowerCase()
                    ))
                )),
                ...keyIdentifiers,
                ...allCapitalTokens(english),
            ];
            return [...new Set(expected)]
                .filter((name) => !containsProtectedName(russian, name))
                .map((name) => `${key}: ${name}`);
        });
        expect(problems).toEqual([]);
    });
});
