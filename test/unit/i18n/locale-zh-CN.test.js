// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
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
import zhCN from '../../../packages/core/src/i18n/locales/zh-CN/index.js';

const localeUnderTest = 'zh-CN';
const latinFreeLocales = new Set(['ar', 'ja', 'ko', 'ru', 'zh-CN']);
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
    'DUE', 'SENT', 'FAILED', 'PENDING', 'NOT',
]);
const allowedLatinTechnicalTokens = new Set([
    'bitcoin', 'console', 'csv', 'forkcoin-regtest', 'http', 'https', 'ipfs',
    'json', 'txt', 'xchain-wallet', 'xchain',
]);
const copiedIdentifierLowercaseTokens = new Set([
    'txt', 'psbt', 'base64', 'bitcoin', 'xchain',
    'asc', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'json', 'csv',
]);
const allowedLatinWordsByKey = new Map([
    ['contacts.exportCard.actionLine', new Set(['vCard'])],
    ['contacts.profile.error.email', new Set(['name'])],
    ['contacts.settings.csvAddressesOnly', new Set(['vCard'])],
    ['contacts.settings.exportRowLine', new Set(['vCard'])],
    ['contacts.settings.importRowLine', new Set(['vCard'])],
    ['contacts.settings.vcardFile', new Set(['vCard'])],
    ['screen.CoSignerAccountList.resizeHint', new Set(['Enter'])],
    ['screen.ContactsSection.unsupportedAddressNetwork', new Set([
        'bitcoin', 'dogecoin', 'litecoin',
    ])],
    ['screen.CreatePollForm.methodToRunHelp', new Set(['releaseFunds'])],
    ['screen.CreatePollForm.extraArgumentsHelp', new Set(['treasury'])],
    // Hex and Base64 examples and their prefixes stay as written.
    ['screen.CoSignerProvision.agentPublicKeyPlaceholder', new Set(['02abcdef'])],
    ['screen.psbtSignForm.base64Incomplete', new Set(['Base64'])],
    ['screen.psbtSignForm.codeHelp', new Set(['cHNid', 'Base64'])],
    ['screen.psbtSignForm.codePlaceholder', new Set(['cHNid'])],
    // Gas is the network fee unit, kept in Latin script as on develop.
    ['screen.DeployContractForm.gas', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.gasLimit', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.gasLimitMustBeAPositiveWholeNumber', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.gasSuggestionFailed', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.constructorGasPaidInCoin', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.constructorGasPaidInXchain', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.feeRangePlusGas', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.feeRangeLeftPlusGas', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.notAppliedYourGasLimitIsUsed', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.suggestedGasLimit', new Set(['Gas', 'gas'])],
    ['screen.DeployContractForm.useSuggestedGas', new Set(['Gas', 'gas'])],
]);
// A common noun here, not the Counterparty protocol name.
const translatedNameKeys = new Map([
    ['screen.HistoryDetailCard.counterparty', new Set(['Counterparty'])],
    ['screen.MessagingInbox.counterpartyPublicKey', new Set(['Counterparty'])],
]);
// "US Dollar" reads as 美元, so the capital token is translated.
const translatedCapitalTokenKeys = new Map([
    ['screen.LanguageRegionSection.usDollar', new Set(['US'])],
]);
const protectedNames = [
    'Apple Watch', 'BarcodeDetector', 'Counterparty', 'Counterwallet', 'FreeWallet',
    'Dogewallet', 'PartyWallet', 'getUserMedia', 'Android', 'Chromium', 'Forkcoin',
    'iOS',
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'Safe 3', 'Safe 5', 'Model T', 'Model One', 'Nano S Plus', 'Flex', 'Trezor Suite',
    'Ledger Live', 'Trezor Connect', 'JavaScript', 'Unix', 'meta',
    'Discord', 'Facebook', 'GitHub', 'Instagram', 'LinkedIn', 'Medium', 'Reddit', 'Telegram', 'Twitter', 'YouTube',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain', 'XChain Wallet',
    'XChain Platform', 'BBQr',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
];
const expectedNamespaces = [
    'accountPicker.js', 'actionDetail.js', 'actionsMenu.js', 'actionWarnings.js',
    'addressDiscovery.js', 'addressList.js', 'addressPreferences.js', 'adsNotice.js',
    'airdrop.js', 'alerts.js', 'backupReminder.js', 'balanceList.js', 'balances.js',
    'batch.js', 'betCreate.js', 'bridgeOrigin.js', 'coSigner.js', 'commandPalette.js',
    'common.js', 'components.js', 'composeMessage.js', 'confirmStandard.js', 'contacts.js',
    'createWallet.js', 'crossChainOrder.js', 'crossChainSwap.js', 'demo.js',
    'desktopUpdate.js', 'dispenserExplorer.js', 'dispenserForm.js', 'encoding.js', 'errors.js',
    'execute.js', 'extension.js', 'fileName.js', 'firstPaint.js', 'flows.js', 'gatedPublish.js',
    'governance.js', 'hardwareConnect.js', 'hardwareManage.js', 'hardwareSign.js',
    'history.js', 'home.js', 'importWallet.js', 'issue.js', 'keyboard.js', 'locked.js',
    'manageToken.js', 'market.js', 'migration.js', 'multisig.js', 'mySwaps.js',
    'onboarding.js', 'palette.js', 'panic.js', 'parallelComposer.js', 'pending.js',
    'preflightCopy.js', 'projectRoster.js', 'publishFile.js', 'pwaInstall.js',
    'receive.js', 'renameAccount.js', 'renameWallet.js', 'routes.js', 'scan.js',
    'send.js', 'settings.js', 'shell.js', 'signerSelect.js', 'siteRequest.js',
    'stakeNew.js', 'tokenDetail.js', 'tokenMarket.js', 'transactionStatus.js',
    'txTimeline.js', 'ui.js', 'unbindForm.js', 'undoSend.js', 'uploadFunds.js', 'uploadMethod.js',
    'verifySignature.js', 'walletDetails.js', 'walletMenu.js', 'walletPicker.js',
    'watch.js',
];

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
const chineseNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/zh-CN/*.js',
        '../../../packages/core/src/i18n/locales/zh-CN/screens/*.js',
        '!../../../packages/core/src/i18n/locales/zh-CN/index.js',
        '!../../../packages/core/src/i18n/locales/zh-CN/screens/index.js',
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
const chineseByName = modulesByName(chineseNamespaceModules);
const presentNamespaces = expectedNamespaces.filter((name) => name in chineseByName).sort();
const presentScreens = Object.keys(chineseByName)
    .filter((name) => name.startsWith('screens/'))
    .sort();
const eligibleChineseNamespaces = Object.keys(chineseByName)
    .filter((name) => !name.includes('/') && Object.keys(englishByName[name] ?? {}).length > 0)
    .sort();
const translationEntries = [...presentNamespaces, ...presentScreens].flatMap((name) =>
    Object.entries(chineseByName[name] ?? {}).flatMap(([key, chinese]) => {
        const english = name.startsWith('screens/') ? englishByName[name]?.[key] : en[key];
        return typeof english === 'string' ? [{ chinese, english, key }] : [];
    }),
);

function icuStructure(message) {
    const canonicalize = (nodes) => nodes.flatMap((node) => {
        if (node.type === TYPE.literal) return [];
        if (node.type === TYPE.pound) return [{ type: node.type }];
        if (node.type === TYPE.tag) {
            return [{
                children: canonicalize(node.children),
                type: node.type,
                value: node.value,
            }];
        }

        const entry = { type: node.type, value: node.value };
        if (node.type === TYPE.select || node.type === TYPE.plural) {
            entry.branches = Object.fromEntries(
                Object.keys(node.options).sort().map((branch) => [
                    branch,
                    canonicalize(node.options[branch].value),
                ]),
            );
        }
        if (node.type === TYPE.plural) {
            entry.offset = node.offset;
            entry.pluralType = node.pluralType;
        }
        return [entry];
    }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));

    return canonicalize(parse(message, { ignoreTag: true }));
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

function withoutUrlsAndNames(text) {
    let result = text
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]*/giu, ' ')
        .replace(/\bwww\.[^\s]+/giu, ' ')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu, ' ');
    for (const name of [...protectedNames].sort((a, b) => b.length - a.length)) {
        result = name === 'meta'
            ? result.replace(technicalTokenPattern(name, 'gu'), ' ')
            : result.replaceAll(name, ' ');
    }
    return result;
}

function allCapitalTokens(message) {
    return (literalText(message).match(/\b[A-Z][A-Z0-9]{1,}\b/gu) ?? [])
        .filter((token) => !translatedUiLabels.has(token));
}

function sdkIdentifiers(message) {
    return (literalText(message).match(/\b[A-Z][A-Z0-9]*\b/gu) ?? [])
        .filter((word) => sdkActionNames.has(word))
        .sort();
}

function technicalTokenPattern(token, flags = 'u') {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}-])${escaped}(?![\\p{L}\\p{N}-])`, flags);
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
        const pattern = `(?<![A-Za-z0-9])${word}(?![A-Za-z0-9])`;
        if (identifierLike && new RegExp(pattern, 'u').test(englishText)) {
            result = result.replace(new RegExp(pattern, 'gu'), ' ');
        }
    }
    return result;
}

function latinWords(chinese, english, key) {
    const englishCapitals = new Set(allCapitalTokens(english));
    const englishText = literalText(english);
    let text = withoutUrlsAndNames(literalText(chinese));
    for (const token of [...allowedLatinTechnicalTokens]
        .sort((left, right) => right.length - left.length)) {
        if (technicalTokenPattern(token).test(englishText)) {
            text = text.replace(technicalTokenPattern(token, 'gu'), ' ');
        }
    }
    for (const token of allowedLatinWordsByKey.get(key) ?? []) {
        text = text.replace(technicalTokenPattern(token, 'gu'), ' ');
    }
    text = removeCopiedLatinIdentifiers(text, english);
    return (text.match(/\p{Script=Latin}+/gu) ?? []).filter((word) => {
        if (word.length < 3) return false;
        if (sdkActionNames.has(word) || englishCapitals.has(word)) return false;
        return !/^[A-Z0-9]{2,6}$/u.test(word);
    });
}

function isTranslationExempt(message) {
    let rest = withoutUrlsAndNames(literalText(message));
    rest = rest.replace(/\b[A-Z][A-Z0-9]*\b/gu, (word) => (
        sdkActionNames.has(word) || /^[A-Z0-9]{2,}$/u.test(word) ? ' ' : word
    ));
    return !/\p{L}/u.test(rest);
}

describe('Chinese (Simplified) locale', () => {
    afterEach(async () => {
        await setLocale('en');
    });

    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(zhCN['common.back']);
    });

    it('has no extra keys in any present namespace', () => {
        const extra = [...presentNamespaces, ...presentScreens].flatMap((name) => {
            const englishKeys = new Set(Object.keys(englishByName[name] ?? {}));
            return Object.keys(chineseByName[name] ?? {})
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });
        expect(extra).toEqual([]);
    });

    it('has a non-empty file for every namespace in this part', () => {
        expect(presentNamespaces).toEqual(expectedNamespaces.slice().sort());
        const empty = presentNamespaces.filter((name) => (
            Object.keys(englishByName[name] ?? {}).length > 0
            && Object.keys(chineseByName[name] ?? {}).length === 0
        ));
        expect(empty).toEqual([]);
    });

    it('tests every top-level namespace file Chinese has', () => {
        expect(eligibleChineseNamespaces).toEqual(expectedNamespaces.slice().sort());
    });

    it('reads every screens file Chinese has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/zh-CN/screens'),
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
        const mismatches = translationEntries.flatMap(({ chinese, english, key }) => (
            JSON.stringify(icuStructure(chinese)) === JSON.stringify(icuStructure(english))
                ? []
                : [key]
        ));
        expect(mismatches).toEqual([]);
    });

    it('keeps SDK action identifiers unchanged', () => {
        const mismatches = translationEntries.flatMap(({ chinese, english, key }) => (
            JSON.stringify(sdkIdentifiers(chinese)) === JSON.stringify(sdkIdentifiers(english))
                ? []
                : [key]
        ));
        expect(mismatches).toEqual([]);
    });

    it('has no empty translation for non-empty English copy', () => {
        const empty = translationEntries.flatMap(({ chinese, english, key }) => (
            english.trim() !== '' && (typeof chinese !== 'string' || chinese.trim() === '')
                ? [key]
                : []
        ));
        expect(empty).toEqual([]);
    });

    it('is translated rather than copied from English', () => {
        const eligible = translationEntries.filter(({ english }) => !isTranslationExempt(english));
        const unchanged = eligible.filter(({ chinese, english }) => chinese === english);
        const ratio = unchanged.length / eligible.length;
        expect(ratio, unchanged.map(({ key }) => key).join(', ')).toBeLessThan(0.05);
    });

    it('rejects non-exempt Latin-letter words', () => {
        expect([...latinFreeLocales].sort()).toEqual(['ar', 'ja', 'ko', 'ru', 'zh-CN']);
        const untranslated = translationEntries.flatMap(({ chinese, english, key }) => {
            const words = latinWords(chinese, english, key);
            return words.length === 0 ? [] : [`${key}: ${words.join(', ')}`];
        });
        expect(untranslated).toEqual([]);
    });

    it('allows copied technical identifiers but rejects ordinary English words', () => {
        const english = 'Keep token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        const chinese = 'token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        expect(latinWords(chinese, english, 'fixture')).toEqual(['wallet']);
    });

    it('preserves brands, services, products, chains, and hardware names', () => {
        const changed = translationEntries.flatMap(({ chinese, english, key }) =>
            protectedNames
                .filter((name) => {
                    const englishHasName = name === 'meta'
                        ? technicalTokenPattern(name).test(english)
                        : english.includes(name);
                    const chineseHasName = name === 'meta'
                        ? technicalTokenPattern(name).test(chinese)
                        : chinese.includes(name);
                    return englishHasName && !chineseHasName
                        && !(translatedNameKeys.get(key)?.has(name));
                })
                .map((name) => `${key}: ${name}`));
        expect(changed).toEqual([]);
    });

    it('preserves every all-capital Latin token found in English', () => {
        const changed = translationEntries.flatMap(({ chinese, english, key }) =>
            [...new Set(allCapitalTokens(english))]
                .filter((token) => !literalText(chinese).includes(token))
                .filter((token) => !(translatedCapitalTokenKeys.get(key)?.has(token)))
                .map((token) => `${key}: ${token}`));
        expect(changed).toEqual([]);
    });
});
