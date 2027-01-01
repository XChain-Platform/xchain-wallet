// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// importMnemonic (§15.4). Import a user-supplied 12/24-word BIP39
// mnemonic, or a FreeWallet phrase: 12 old Counterwallet words, or the BIP39
// words a FreeWallet or Dogewallet wallet was made from. Creates the Wallet + first Account + initial address per
// active chain, matching the shape produced by createWallet so the two
// paths are interchangeable downstream.
//
// Out of scope for this flow (separate §15.4 paths):
//   - Single WIF import: produces a wallet with one imported-WIF
//     address and no HD. Different schema shape, different flow.
//   - .xchain-wallet encrypted backup file: decrypts to a full state,
//     not a fresh wallet; restore rather than import.

import { isValidBip39Mnemonic } from '../crypto/mnemonic.js';
import { isValidCounterwalletMnemonic } from '../crypto/counterwallet.js';
import { validateFreeWalletMnemonic } from '../crypto/freewallet.js';
import { normalizeRecoveryPhrase } from '../crypto/recoveryPhrase.js';
import { isFreeWalletFormat } from '../schemas/constants.js';
import { persistHdWallet } from './_persistHdWallet.js';

export class InvalidMnemonicError extends Error {
    constructor(format, errors) {
        super(
            `importMnemonic: ${format} validation failed (${errors.join('; ')})`,
        );
        this.name = 'InvalidMnemonicError';
        this.format = format;
        this.errors = errors;
    }
}

// The message is rendered verbatim on the import screen, so it is
// written for the person recovering a wallet, not for a stack trace:
// no function prefix, and it names what the user can actually check.
export class UnknownMnemonicFormatError extends Error {
    constructor() {
        super(
            'That recovery phrase is not valid. Check for typos, missing words, or a phrase from a different wallet.',
        );
        this.name = 'UnknownMnemonicFormatError';
    }
}

const DEFAULT_ORIGIN_BY_FORMAT = {
    'bip39': 'imported-mnemonic',
    'counterwallet-legacy': 'imported-freewallet',
    'freewallet-bip39': 'imported-freewallet',
};

// 'created' is the Create screen: it generates the phrase in-app and then
// persists it through this flow, so the seed's origin is not an import.
const ALLOWED_ORIGINS = new Set(['created', 'demo', 'imported-mnemonic', 'imported-freewallet', 'imported-xchain-backup']);

/**
 * Trim, collapse internal whitespace, lowercase, and remove complete
 * sequential display numbering. Users paste from many sources (PDFs, SMS,
 * handwriting OCR); the canonical validators expect plain lowercase words.
 * @param {string} s
 */
export function normalizeMnemonic(s) {
    return normalizeRecoveryPhrase(s);
}

/**
 * Detect format: BIP39 first (checksum catches typos), Counterwallet as
 * fallback. Returns null if neither validates. A BIP39 phrase made by
 * FreeWallet reads as 'bip39' here: the words alone cannot tell the two
 * apart, so 'freewallet-bip39' is only ever the caller's explicit choice.
 * @param {string} normalized
 * @returns {'bip39' | 'counterwallet-legacy' | null}
 */
export function detectMnemonicFormat(normalized) {
    if (isValidBip39Mnemonic(normalized)) return 'bip39';
    if (isValidCounterwalletMnemonic(normalized)) return 'counterwallet-legacy';
    return null;
}

/**
 * @typedef {Object} ImportMnemonicOpts
 * @property {string} password
 * @property {string} mnemonic                                 user-supplied (whitespace/case tolerant)
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string[]} activeChainIds
 * @property {'bip39' | 'counterwallet-legacy' | 'freewallet-bip39'} [format]       auto-detect if omitted
 * @property {string} [name]                                   default 'Imported Wallet'
 * @property {string} [bip39Passphrase]                        BIP39 only; rejected on a FreeWallet format
 * @property {'created' | 'demo' | 'imported-mnemonic' | 'imported-freewallet' | 'imported-xchain-backup'} [origin]  default derived from format
 * @property {import('../crypto/kdf.js').KdfParams} [kdfParams]
 * @property {Uint8Array} [masterKey]                         key already derived from `password` under `kdfParams` (required with it); copied, never zeroed here, the caller zeroes its own
 * @property {'full' | 'watcher' | 'signer'} [walletMode]    §20: chosen once here; default `full`
 */

/**
 * @typedef {Object} ImportMnemonicResult
 * @property {'bip39' | 'counterwallet-legacy' | 'freewallet-bip39'} format
 * @property {import('../schemas/wallet.js').Wallet} wallet
 * @property {import('../schemas/account.js').Account} account
 * @property {Array<{ chainId: string, address: import('../schemas/address.js').Address }>} addresses
 */

/**
 * @param {ImportMnemonicOpts} opts
 * @returns {Promise<ImportMnemonicResult>}
 */
export async function importMnemonic({
    password,
    mnemonic,
    vault,
    chainRegistry,
    sdkRegistry,
    activeChainIds,
    format,
    name = 'Imported Wallet',
    bip39Passphrase = '',
    origin,
    kdfParams,
    masterKey,
    activeNetwork,
    walletMode,
}) {
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('importMnemonic: password is required');
    }
    if (!vault) throw new Error('importMnemonic: vault is required');
    if (!chainRegistry) throw new Error('importMnemonic: chainRegistry is required');
    if (!sdkRegistry) throw new Error('importMnemonic: sdkRegistry is required');
    if (!Array.isArray(activeChainIds) || activeChainIds.length === 0) {
        throw new Error('importMnemonic: activeChainIds must be a non-empty array');
    }
    for (const id of activeChainIds) {
        if (!chainRegistry.has(id)) {
            throw new Error(`importMnemonic: unknown chain "${id}"`);
        }
    }
    if (typeof mnemonic !== 'string' || mnemonic.trim().length === 0) {
        throw new Error('importMnemonic: mnemonic is required');
    }
    if (origin !== undefined && !ALLOWED_ORIGINS.has(origin)) {
        throw new Error(`importMnemonic: unsupported origin "${origin}"`);
    }

    const normalized = normalizeMnemonic(mnemonic);

    // Resolve format: explicit caller request takes precedence and is
    // validated against the normalized input; otherwise auto-detect.
    let resolvedFormat;
    if (format) {
        if (format === 'bip39') {
            if (!isValidBip39Mnemonic(normalized)) {
                throw new InvalidMnemonicError('bip39', ['not a valid BIP39 mnemonic']);
            }
        } else if (isFreeWalletFormat(format)) {
            const r = validateFreeWalletMnemonic(normalized, format);
            if (!r.ok) throw new InvalidMnemonicError(format, r.errors);
        } else {
            throw new Error(`importMnemonic: unsupported format "${format}"`);
        }
        resolvedFormat = format;
    } else {
        const detected = detectMnemonicFormat(normalized);
        if (!detected) throw new UnknownMnemonicFormatError();
        resolvedFormat = detected;
    }

    if (isFreeWalletFormat(resolvedFormat) && bip39Passphrase.length > 0) {
        throw new Error(
            `importMnemonic: ${resolvedFormat} wallets do not support a BIP39 passphrase`,
        );
    }

    const passphraseEnabled = resolvedFormat === 'bip39' && bip39Passphrase.length > 0;
    const resolvedOrigin = origin ?? DEFAULT_ORIGIN_BY_FORMAT[resolvedFormat];

    // Infer activeNetwork from the first chain when caller didn't supply
    // one. Mirrors createWallet (see effectiveNetwork rationale there).
    const effectiveActiveNetwork = activeNetwork
        ?? chainRegistry.descriptorFor(activeChainIds[0])?.networkKind;

    const persisted = await persistHdWallet({
        mnemonic: normalized,
        format: resolvedFormat,
        origin: resolvedOrigin,
        passphraseEnabled,
        bip39Passphrase,
        password,
        name,
        accountName: 'Main',
        kdfParams,
        masterKey,
        vault,
        chainRegistry,
        sdkRegistry,
        activeChainIds,
        activeNetwork: effectiveActiveNetwork,
        walletMode,
    });

    return { format: resolvedFormat, ...persisted };
}
