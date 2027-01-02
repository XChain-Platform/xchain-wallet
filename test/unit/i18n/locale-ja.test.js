// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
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
import ja from '../../../packages/core/src/i18n/locales/ja/index.js';

const localeUnderTest = 'ja';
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
const copiedIdentifierLowercaseTokens = new Set([
    'txt', 'psbt', 'base64', 'bitcoin', 'xchain',
    'asc', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'json', 'csv',
]);
const protectedNames = [
    'Apple Watch', 'BarcodeDetector', 'Counterparty', 'Counterwallet', 'DevTools',
    'FreeWallet', 'Dogewallet', 'PartyWallet', 'Replace-by-Fee', 'getUserMedia',
    'Android', 'Chromium', 'Forkcoin', 'Mainnet', 'Regtest', 'Taproot', 'Testnet',
    'DeFi', 'iOS', 'iPhone', 'localhost', 'Tile', 'xchain-wallet',
    'CoinGecko', 'Trezor', 'Ledger', 'Chrome', 'Apple', 'Google', 'Tor',
    'Cloudflare', 'Brave', 'Edge', 'Firefox', 'Safari', 'Sparrow', 'Coldcard',
    'SeedSigner', 'Keystone', 'Bitcoin', 'Litecoin', 'Dogecoin', 'Stax', 'Nano',
    'Safe 3', 'Safe 5', 'Model T', 'Model One', 'Nano S Plus', 'Nano X', 'Flex',
    'Trezor Suite', 'Ledger Live', 'Trezor Connect',
    'WebHID', 'WebUSB', 'MetaMask', 'XChain Platform', 'XChain Wallet', 'XChain',
    'JavaScript', 'BBQr', 'Punycode',
    'Discord', 'Facebook', 'GitHub', 'Instagram', 'LinkedIn', 'Medium', 'Reddit',
    'Telegram', 'Twitter', 'YouTube',
    'App Store', 'Chrome Web Store', 'Firefox Add-ons', 'Google Play', 'Mac App Store', 'Microsoft Edge Add-ons', 'Microsoft Store', 'Snap Store',
].sort((left, right) => right.length - left.length);
const translatedNameKeys = new Map([
    ['screen.HistoryDetailCard.counterparty', new Set(['Counterparty'])],
    ['screen.MessagingInbox.counterpartyPublicKey', new Set(['Counterparty'])],
]);
const allowedLatinLiteralsByKey = {
    'contacts.exportCard.actionLine': ['vCard'],
    'contacts.profile.error.email': ['name'],
    'contacts.settings.csvAddressesOnly': ['vCard'],
    'contacts.settings.exportRowLine': ['vCard'],
    'contacts.settings.importRowLine': ['vCard'],
    'contacts.settings.vcardFile': ['vCard'],
    'screen.CoSignerAccountList.resizeHint': ['Enter'],
    'screen.CoSignerProvision.agentPublicKeyPlaceholder': ['02abcdef…'],
    'screen.CreatePollForm.extraArgumentsHelp': ['"treasury"'],
    'screen.CreatePollForm.methodToRunHelp': ['releaseFunds'],
    'screen.DeployContractForm.thisContractExportsNoMetaNameAndMeta': [
        'meta.description', 'meta.name', 'meta',
    ],
    'screen.DeployContractForm.thisContractExportsNoNameOrDescriptionThe': ['meta'],
    'screen.DispenserDetail.unixTimestamp': ['Unix'],
    'screen.StakingList.dragToResizeTheStakingListOrPressEnterToReset': ['Enter'],
};
const requiredNamespaceFiles = [
    'accountPicker.js', 'actionDetail.js', 'actionsMenu.js', 'actionWarnings.js',
    'addressDiscovery.js', 'addressList.js', 'addressPreferences.js',
    'adsNotice.js', 'airdrop.js', 'alerts.js', 'backupReminder.js',
    'balanceList.js', 'balances.js', 'batch.js', 'betCreate.js',
    'bridgeOrigin.js', 'coSigner.js', 'commandPalette.js', 'common.js',
    'components.js', 'composeMessage.js', 'confirmStandard.js', 'contacts.js',
    'createWallet.js',
    'crossChainOrder.js', 'crossChainSwap.js', 'demo.js', 'desktopUpdate.js',
    'dispenserExplorer.js', 'dispenserForm.js', 'encoding.js', 'errors.js', 'execute.js',
    'extension.js', 'fileName.js', 'firstPaint.js', 'flows.js', 'gatedPublish.js',
    'governance.js', 'hardwareConnect.js', 'hardwareManage.js', 'hardwareSign.js',
    'history.js', 'home.js', 'importWallet.js', 'issue.js', 'keyboard.js',
    'locked.js', 'manageToken.js', 'market.js', 'migration.js', 'multisig.js',
    'mySwaps.js', 'onboarding.js', 'palette.js', 'panic.js',
    'parallelComposer.js', 'pending.js', 'preflightCopy.js', 'projectRoster.js',
    'publishFile.js', 'pwaInstall.js', 'receive.js', 'renameAccount.js',
    'renameWallet.js', 'routes.js', 'scan.js', 'send.js', 'settings.js',
    'shell.js', 'signerSelect.js', 'siteRequest.js', 'stakeNew.js',
    'tokenDetail.js', 'tokenMarket.js', 'transactionStatus.js', 'txTimeline.js',
    'ui.js', 'unbindForm.js', 'undoSend.js', 'uploadFunds.js', 'uploadMethod.js',
    'verifySignature.js', 'walletDetails.js', 'walletMenu.js', 'walletPicker.js',
    'watch.js',
];

const englishNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
    ],
    { eager: true, import: 'default' },
);
const japaneseNamespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ja/*.js',
        '!../../../packages/core/src/i18n/locales/ja/index.js',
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
const japaneseScreenModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/ja/screens/*.js',
        '!../../../packages/core/src/i18n/locales/ja/screens/index.js',
    ],
    { eager: true, import: 'default' },
);

function namespaceName(path) {
    return path.split('/').at(-1);
}

function modulesByName(modules) {
    return Object.fromEntries(
        Object.entries(modules).map(([path, messages]) => [namespaceName(path), messages]),
    );
}

function screenModulesByName(modules) {
    return Object.fromEntries(
        Object.entries(modules).map(([path, messages]) => [
            `screens/${namespaceName(path)}`,
            messages,
        ]),
    );
}

const englishByName = modulesByName(englishNamespaceModules);
const japaneseByName = modulesByName(japaneseNamespaceModules);
const englishScreensByName = screenModulesByName(englishScreenModules);
const japaneseScreensByName = screenModulesByName(japaneseScreenModules);
const testedNamespaces = requiredNamespaceFiles;
const testedScreens = Object.keys(japaneseScreensByName).sort();
const translationEntries = [
    ...testedNamespaces.flatMap((name) =>
        Object.entries(japaneseByName[name]).flatMap(([key, japanese]) => (
            typeof englishByName[name]?.[key] === 'string'
                ? [{ english: englishByName[name][key], japanese, key }]
                : []
        )),
    ),
    ...testedScreens.flatMap((name) =>
        Object.entries(japaneseScreensByName[name]).flatMap(([key, japanese]) => (
            typeof englishScreensByName[name]?.[key] === 'string'
                ? [{ english: englishScreensByName[name][key], japanese, key }]
                : []
        )),
    ),
];

function icuContract(message) {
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
                selectors.push(`${node.value}:${Object.keys(node.options).sort().join(',')}`);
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

function removeAllowedLatin(japanese, english, key) {
    const englishText = literalText(english);
    const englishCaps = new Set(allCapitalTokens(english));
    const exactLiteralPatterns = [
        /\b[a-z][a-z0-9+.-]*:(?:\/\/)?[^\s]*/giu,
        /\bwww\.[^\s]+/giu,
        /\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/giu,
        /#[A-F0-9]{3,8}\b/gu,
        /\.(?:csv|json|txt)\b/giu,
        /console\.\*/giu,
        /\b(?:base64|forkcoin-regtest|regtest|https?|ipfs)\b/giu,
    ];
    let text = literalText(japanese);
    for (const pattern of exactLiteralPatterns) {
        text = text.replace(pattern, (token) => (
            englishText.includes(token) ? ' ' : token
        ));
    }

    for (const name of protectedNames.filter((entry) => englishText.includes(entry))) {
        text = text.replace(new RegExp(escapeRegExp(name), 'gu'), ' ');
    }

    for (const literal of allowedLatinLiteralsByKey[key] ?? []) {
        if (englishText.includes(literal)) {
            text = text.replace(new RegExp(escapeRegExp(literal), 'gu'), ' ');
        }
    }

    text = text.replace(/\b[A-Z][A-Z0-9]*\b/gu, (token) => (
        englishText.includes(token)
        && (sdkActionNames.has(token)
            || englishCaps.has(token)
            || /^[A-Z][A-Z0-9]{1,5}$/u.test(token))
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
        text = text.replace(new RegExp(escapeRegExp(name), 'gu'), ' ');
    }
    text = text.replace(/\b[A-Z][A-Z0-9]*\b/gu, (token) => (
        sdkActionNames.has(token) || /^[A-Z0-9]{2,}$/u.test(token) ? ' ' : token
    ));
    return /\p{L}/u.test(text);
}

afterAll(async () => {
    await setLocale('en');
});

describe('Japanese locale', () => {
    it('loads through locale discovery', async () => {
        expect(availableLocales()).toContain(localeUnderTest);
        await expect(setLocale(localeUnderTest)).resolves.toBe(localeUnderTest);
        expect(getLocale()).toBe(localeUnderTest);
        expect(t('common.back')).toBe(ja['common.back']);
    });

    it('tests every top-level namespace file Japanese has', () => {
        const presentWithEnglishCopy = Object.keys(japaneseByName)
            .filter((name) => Object.keys(englishByName[name] ?? {}).length > 0)
            .sort();
        expect([...testedNamespaces].sort()).toEqual(presentWithEnglishCopy);
    });

    it('has every required namespace with no extra keys or empty namespace', () => {
        const missing = requiredNamespaceFiles
            .filter((name) => !Object.hasOwn(japaneseByName, name))
            .map((name) => `${name}: missing Japanese namespace`);
        const problems = testedNamespaces.flatMap((name) => {
            const englishMessages = englishByName[name];
            const japaneseMessages = japaneseByName[name];
            if (!englishMessages || Object.keys(englishMessages).length === 0) {
                return [`${name}: missing or empty English namespace`];
            }
            if (!japaneseMessages || Object.keys(japaneseMessages).length === 0) {
                return [`${name}: empty Japanese namespace`];
            }
            const englishKeys = new Set(Object.keys(englishMessages));
            return Object.keys(japaneseMessages)
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });
        const screenProblems = testedScreens.flatMap((name) => {
            const englishKeys = new Set(Object.keys(englishScreensByName[name] ?? {}));
            return Object.keys(japaneseScreensByName[name])
                .filter((key) => !englishKeys.has(key))
                .map((key) => `${name}: ${key}`);
        });
        expect([...missing, ...problems, ...screenProblems]).toEqual([]);
    });

    it('reads every screens file Japanese has', () => {
        let screenFiles = [];
        try {
            screenFiles = readdirSync(
                resolve('packages/core/src/i18n/locales/ja/screens'),
            )
                .filter((name) => name.endsWith('.js') && name !== 'index.js')
                .map((name) => `screens/${name}`)
                .sort();
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }

        expect(testedScreens).toEqual(screenFiles);
    });

    it('keeps every ICU argument type, selector and branch key', () => {
        const mismatches = translationEntries
            .filter(({ english, japanese }) => (
                JSON.stringify(icuContract(english)) !== JSON.stringify(icuContract(japanese))
            ))
            .map(({ key }) => key);
        expect(mismatches).toEqual([]);
    });

    it('has no empty value where English has text', () => {
        const empty = translationEntries
            .filter(({ english, japanese }) => english.trim() && !japanese.trim())
            .map(({ key }) => key);
        expect(empty).toEqual([]);
    });

    it('leaves fewer than 5 percent of eligible values equal to English', () => {
        const eligible = translationEntries.filter(({ english }) => requiresTranslation(english));
        const equal = eligible.filter(({ english, japanese }) => english === japanese);
        expect(equal.length / eligible.length).toBeLessThan(0.05);
    });

    it('contains no unapproved Latin-letter word', () => {
        expect(latinFreeLocales.has(localeUnderTest)).toBe(true);
        const problems = translationEntries.flatMap(({ english, japanese, key }) => {
            const words = removeAllowedLatin(japanese, english, key)
                .match(/[A-Za-z]{3,}/gu) ?? [];
            return words.map((word) => `${key}: ${word}`);
        });
        expect(problems).toEqual([]);
    });

    it('allows copied technical identifiers but rejects ordinary English words', () => {
        const english = 'Keep token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        const japanese = 'token2 releaseFunds abcdef txt psbt base64 bitcoin xchain wallet';
        const words = removeAllowedLatin(japanese, english, 'fixture')
            .match(/[A-Za-z]{3,}/gu) ?? [];
        expect(words).toEqual(['wallet']);
    });

    it('preserves brands, product names and all-capital Latin tokens', () => {
        const problems = translationEntries.flatMap(({ english, japanese, key }) => {
            const expected = [
                ...protectedNames.filter((name) => english.includes(name)),
                ...allCapitalTokens(english),
            ];
            return [...new Set(expected)]
                .filter((name) => !japanese.includes(name))
                .filter((name) => !(translatedNameKeys.get(key)?.has(name)))
                .map((name) => `${key}: ${name}`);
        });
        expect(problems).toEqual([]);
    });
});
