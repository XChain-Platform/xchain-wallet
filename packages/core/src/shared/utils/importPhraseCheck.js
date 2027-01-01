// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Which recovery-phrase format each import lane accepts, and what it says
// when a phrase is refused.
//
// The standard wallet type takes BIP39 only. FreeWallet / Dogewallet /
// PartyWallet takes the two kinds those wallets make: the old Counterwallet
// word list and BIP39 words, each under its own checksum. A phrase that fails
// a check is refused there, so a typo never opens a different, empty wallet.

import { englishWordlist, isValidBip39Mnemonic } from '../../crypto/mnemonic.js';
import {
    COUNTERWALLET_WORDLIST,
    isValidCounterwalletMnemonic,
} from '../../crypto/counterwallet.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/importWallet.js';

const BIP39_WORDS = new Set(englishWordlist);
const COUNTERWALLET_WORDS = new Set(COUNTERWALLET_WORDLIST);

/** Word suggestions for the FreeWallet type: either list may be the right one. */
export const FREEWALLET_WORDLIST = Object.freeze(
    [...new Set([...COUNTERWALLET_WORDLIST, ...englishWordlist])].sort(),
);

/** The phrase lengths each wallet type takes; the old word list has only 12. */
export const PHRASE_WORD_COUNTS = Object.freeze([12, 15, 18, 21, 24]);

/**
 * Every wallet format `value` opens a wallet in. BIP39 words always fit two:
 * a standard wallet and a FreeWallet, with different addresses.
 *
 * @param {string} value             normalized phrase
 * @returns {Array<'bip39' | 'freewallet-bip39' | 'counterwallet-legacy'>}
 */
export function importPhraseFormats(value) {
    return [
        ...(isValidBip39Mnemonic(value) ? ['bip39', 'freewallet-bip39'] : []),
        ...(isValidCounterwalletMnemonic(value) ? ['counterwallet-legacy'] : []),
    ];
}

/**
 * The format a wallet type imports `value` as, or null when it refuses it.
 *
 * @param {string} value             normalized phrase
 * @param {boolean} freeWalletType
 * @returns {'bip39' | 'freewallet-bip39' | 'counterwallet-legacy' | null}
 */
export function importPhraseFormat(value, freeWalletType = false) {
    const formats = importPhraseFormats(value);
    const wanted = freeWalletType ? ['counterwallet-legacy', 'freewallet-bip39'] : ['bip39'];
    return wanted.find((format) => formats.includes(format)) ?? null;
}

/**
 * Why a lane refused `value`, for a phrase `importPhraseFormat` returned
 * null on.
 *
 * @param {string} value             normalized phrase
 * @param {boolean} freeWalletType
 * @returns {string}
 */
export function importPhraseRefusal(value, freeWalletType = false) {
    if (!freeWalletType && isValidCounterwalletMnemonic(value)) {
        return t('importWallet.phrase.notBip39UseLegacy');
    }
    const words = value.split(' ');
    const lists = [
        { list: 'BIP39', known: BIP39_WORDS },
        ...(freeWalletType ? [{ list: 'Counterwallet/FreeWallet', known: COUNTERWALLET_WORDS }] : []),
    ];
    // The two lists share many words, so the phrase is read against the one
    // that knows more of it.
    const { list, known } = lists.reduce((best, next) => (
        words.filter((word) => next.known.has(word)).length
            > words.filter((word) => best.known.has(word)).length ? next : best
    ));
    const unknownWordIndex = words.findIndex((word) => !known.has(word));
    if (unknownWordIndex !== -1) {
        return t('importWallet.phrase.unknownWord', { number: unknownWordIndex + 1, word: words[unknownWordIndex], list });
    }
    return t('importWallet.phrase.checkFailed', { list });
}
