// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The two kinds of recovery phrase FreeWallet and Dogewallet take, and the
// seed each one gives.
//
//   - 'counterwallet-legacy': 12 words from the old Counterwallet list.
//   - 'freewallet-bip39': 12 to 24 BIP39 words. FreeWallet hands BIP32 the
//     raw ENTROPY those words encode, not the stretched 64-byte seed every
//     standard BIP39 wallet uses, so the same words open other addresses
//     here than in a standard wallet.
//
// Everything after the seed is the same for both kinds: one account, one key
// per index at m/0'/<change>/<index> whatever the address type, p2pkh first,
// and no extra passphrase.

import { bip39MnemonicToEntropy, isValidBip39Mnemonic } from './mnemonic.js';
import { counterwalletMnemonicToSeedBytes, validateCounterwalletMnemonic } from './counterwallet.js';

/**
 * @param {string} mnemonic
 * @param {string} format   one of FREEWALLET_FORMATS (schemas/constants.js)
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateFreeWalletMnemonic(mnemonic, format) {
    if (format === 'counterwallet-legacy') return validateCounterwalletMnemonic(mnemonic);
    return isValidBip39Mnemonic(mnemonic)
        ? { ok: true }
        : { ok: false, errors: ['checksum or word-list validation failed'] };
}

/**
 * The bytes FreeWallet feeds BIP32 for this phrase.
 *
 * @param {string} mnemonic
 * @param {string} format   one of FREEWALLET_FORMATS
 * @returns {Uint8Array}    16 bytes for 12 words, up to 32 for 24
 */
export function freeWalletMnemonicToSeedBytes(mnemonic, format) {
    if (format === 'counterwallet-legacy') return counterwalletMnemonicToSeedBytes(mnemonic);
    if (format === 'freewallet-bip39') return bip39MnemonicToEntropy(mnemonic);
    throw new Error(`freewallet: unsupported format "${format}"`);
}
