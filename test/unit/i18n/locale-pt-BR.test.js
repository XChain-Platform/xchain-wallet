// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import { afterAll, describe, expect, it } from 'vitest';

import {
    availableLocales,
    getLocale,
    setLocale,
    t,
} from '../../../packages/core/src/i18n/index.js';
import en from '../../../packages/core/src/i18n/locales/en/index.js';
import ptBR from '../../../packages/core/src/i18n/locales/pt-BR/index.js';

const localeUnderTest = 'pt-BR';
const expectedNamespaces = [
    'accountPicker.js',
    'actionDetail.js',
    'actionWarnings.js',
    'actionsMenu.js',
    'addressDiscovery.js',
    'addressList.js',
    'addressPreferences.js',
    'adsNotice.js',
    'airdrop.js',
    'alerts.js',
    'backupReminder.js',
    'balanceList.js',
    'balances.js',
    'batch.js',
    'betCreate.js',
    'bridgeOrigin.js',
    'coSigner.js',
    'commandPalette.js',
    'common.js',
    'components.js',
    'composeMessage.js',
    'confirmStandard.js',
    'contacts.js',
    'createWallet.js',
    'crossChainOrder.js',
    'crossChainSwap.js',
    'demo.js',
    'desktopUpdate.js',
    'dispenserExplorer.js',
    'dispenserForm.js',
    'encoding.js',
    'errors.js',
    'execute.js',
    'extension.js',
    'fileName.js',
    'firstPaint.js',
    'flows.js',
    'gatedPublish.js',
    'governance.js',
    'hardwareConnect.js',
    'hardwareManage.js',
    'hardwareSign.js',
    'history.js',
    'home.js',
    'importWallet.js',
    'issue.js',
    'keyboard.js',
    'locked.js',
    'manageToken.js',
    'market.js',
    'migration.js',
    'multisig.js',
    'mySwaps.js',
    'onboarding.js',
    'palette.js',
    'panic.js',
    'parallelComposer.js',
    'pending.js',
    'preflightCopy.js',
    'projectRoster.js',
    'publishFile.js',
    'pwaInstall.js',
    'receive.js',
    'renameAccount.js',
    'renameWallet.js',
    'routes.js',
    'scan.js',
    'send.js',
    'settings.js',
    'shell.js',
    'signerSelect.js',
    'siteRequest.js',
    'stakeNew.js',
    'tokenDetail.js',
    'tokenMarket.js',
    'transactionStatus.js',
    'txTimeline.js',
    'ui.js',
    'unbindForm.js',
    'undoSend.js',
    'uploadFunds.js',
    'uploadMethod.js',
    'verifySignature.js',
    'walletDetails.js',
    'walletMenu.js',
    'walletPicker.js',
    'watch.js',
];
const sdkActionNames = new Set([
    'ADDRESS', 'AIRDROP', 'BATCH', 'BET', 'BROADCAST', 'CALLBACK', 'COINPAY',
    'COLLECT', 'DELEGATE', 'DEPLOY', 'DEPOSIT', 'DESTROY', 'DISPENSER',
    'DIVIDEND', 'EXECUTE', 'FILE', 'ISSUE', 'LINK', 'LIST', 'MESSAGE', 'MINT',
    'ORDER', 'PRICE', 'SEND', 'SLEEP', 'STAKE', 'SWAP', 'SWEEP', 'UNSTAKE',
    'VOTE', 'WITHDRAW', 'XBRIDGE',
]);
const translatedUiLabels = new Set([
    'BUY', 'SELL', 'NEW', 'ALL', 'MAX', 'MIN', 'ON', 'OFF', 'OK', 'YES', 'NO',
    'LIVE', 'BETA', 'FREE', 'SOON', 'HOT', 'TOP', 'OPEN', 'CLOSED', 'PAID',
    'DUE', 'SENT', 'FAILED', 'PENDING', 'NOT', 'BEFORE',
]);
const protectedNames = [
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain Wallet', 'XChain',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
];

const englishModules = import.meta.glob(
    ['../../../packages/core/src/i18n/locales/en/*.js', '!../../../packages/core/src/i18n/locales/en/index.js'],
    { eager: true, import: 'default' },
);
const portugueseModules = import.meta.glob(
    ['../../../packages/core/src/i18n/locales/pt-BR/*.js', '!../../../packages/core/src/i18n/locales/pt-BR/index.js'],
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
const portugueseScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/pt-BR/screens/*.js',
        '!../../../packages/core/src/i18n/locales/pt-BR/screens/index.js',
    ],
    { eager: true, import: 'default' },
);

function moduleName(path, directory = '') {
    return `${directory}${path.slice(path.lastIndexOf('/') + 1)}`;
}

function modulesByName(modules, directory = '') {
    return Object.fromEntries(Object.entries(modules).map(([path, messages]) => [moduleName(path, directory), messages]));
}

const englishByName = modulesByName(englishModules);
const portugueseByName = modulesByName(portugueseModules);
const englishScreensByName = modulesByName(englishScreenModules, 'screens/');
const portugueseScreensByName = modulesByName(portugueseScreenModules, 'screens/');
const screenNames = Object.keys(portugueseScreensByName).sort();
const portugueseScreenValues = Object.fromEntries(screenNames.flatMap((name) => (
    Object.entries(portugueseScreensByName[name]).filter(([key]) => (
        typeof englishScreensByName[name]?.[key] === 'string'
    ))
)));
const rowPortuguese = Object.assign(
    {},
    ...expectedNamespaces.map((name) => portugueseByName[name]),
    portugueseScreenValues,
);
const translationKeys = Object.keys(rowPortuguese).filter((key) => typeof en[key] === 'string');

function icuContract(message) {
    const argumentsAndTypes = [];
    const selectors = [];
    const visit = (elements) => {
        for (const element of elements) {
            if (element.type >= TYPE.argument && element.type <= TYPE.plural) {
                const type = element.type === TYPE.plural
                    ? `${element.type}:${element.pluralType}`
                    : String(element.type);
                argumentsAndTypes.push(`${element.value}:${type}`);
            }
            if (element.type === TYPE.select || element.type === TYPE.plural) {
                selectors.push(`${element.value}:${Object.keys(element.options).sort().join(',')}`);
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

function withoutExemptText(message) {
    return literalText(message)
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]*/giu, ' ')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu, ' ')
        .replace(/\bXChain Wallet\b|\bXChain\b/gu, ' ')
        .replace(/\b[A-Z][A-Z0-9]*\b/gu, (word) => (sdkActionNames.has(word) ? ' ' : word));
}

function requiresTranslation(message) {
    return /\p{L}/u.test(withoutExemptText(message));
}

function allCapitalTokens(message) {
    return (literalText(message).match(/\b[A-Z][A-Z0-9]{1,}\b/gu) ?? [])
        .filter((token) => !translatedUiLabels.has(token));
}

afterAll(async () => {
    await setLocale('en');
});

describe('Portuguese (Brazil) locale', () => {
    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(ptBR['common.back']);
    });

    it('tests every top-level namespace file Portuguese has', () => {
        const namespaces = Object.keys(portugueseByName)
            .filter((name) => Object.keys(englishByName[name] ?? {}).length > 0)
            .sort();
        expect(expectedNamespaces).toEqual(namespaces);
    });

    it('has exactly this row namespace set and every file is non-empty', () => {
        expect(expectedNamespaces.every((name) => name in portugueseByName)).toBe(true);
        const empty = expectedNamespaces.filter((name) => Object.keys(portugueseByName[name] ?? {}).length === 0);
        const unexpectedlyEmptyEnglish = expectedNamespaces.filter((name) => Object.keys(englishByName[name] ?? {}).length === 0);
        expect(empty).toEqual([]);
        expect(unexpectedlyEmptyEnglish).toEqual([]);
    });

    it('has no extra key against its English namespace', () => {
        const portugueseNamespaces = { ...portugueseByName, ...portugueseScreensByName };
        const englishNamespaces = { ...englishByName, ...englishScreensByName };
        const extra = [...expectedNamespaces, ...screenNames].flatMap((name) => {
            const messages = portugueseNamespaces[name];
            const englishKeys = new Set(Object.keys(englishNamespaces[name] ?? {}));
            return Object.keys(messages).filter((key) => !englishKeys.has(key)).map((key) => `${name}: ${key}`);
        });
        expect(extra).toEqual([]);
    });

    it('reads every screens file Portuguese has', () => {
        let files = [];
        try {
            files = readdirSync(resolve('packages/core/src/i18n/locales/pt-BR/screens'))
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        expect(screenNames).toEqual(files);
    });

    it('keeps every ICU argument type, selector, and branch key', () => {
        const mismatches = translationKeys.filter((key) => (
            JSON.stringify(icuContract(rowPortuguese[key])) !== JSON.stringify(icuContract(en[key]))
        ));
        expect(mismatches).toEqual([]);
    });

    it('has no empty translation for non-empty English copy', () => {
        const empty = translationKeys.filter((key) => en[key].trim() && !rowPortuguese[key].trim());
        expect(empty).toEqual([]);
    });

    it('leaves fewer than 5 percent of eligible values equal to English', () => {
        const eligible = translationKeys.filter((key) => requiresTranslation(en[key]));
        const equal = eligible.filter((key) => rowPortuguese[key] === en[key]);
        expect(equal.length / eligible.length).toBeLessThan(0.05);
    });

    it('keeps brands, services, tickers, acronyms, and action identifiers unchanged', () => {
        const problems = translationKeys.flatMap((key) => {
            const required = [
                ...protectedNames.filter((name) => en[key].includes(name)),
                ...allCapitalTokens(en[key]),
            ];
            return [...new Set(required)]
                .filter((name) => !rowPortuguese[key].includes(name))
                .map((name) => `${key}: ${name}`);
        });
        expect(problems).toEqual([]);
    });
});
