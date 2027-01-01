// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Wallet record (§11.3.1). Persists one entry per HD seed (or imported
// mnemonic / WIF-only wallet). Encrypted seed material is stored with the
// record; the master key that decrypts it is derived from the user's
// password via Argon2id (§11.4).

import {
    check,
    checkEach,
    isArray,
    isBoolean,
    isIsoTimestamp,
    isNonEmptyString,
    isNonNegativeInteger,
    isNull,
    isOneOf,
    isPlainObject,
    isString,
    result,
} from './validate.js';
import { isFreeWalletFormat } from './constants.js';
import { validateMultisigConfig } from './multisigConfig.js';
import { randomUUID } from '../util/uuid.js';

export const CURRENT_VERSION = 4;

// §20: each wallet's mode, chosen once at create, import or pair. `full`
// (Normal) signs and broadcasts here, `watcher` (Watch-only) builds unsigned
// PSBTs, `signer` (Air-gapped signer) signs a watcher's PSBTs, never broadcasts.
export const WALLET_MODES = /** @type {const} */ (['full', 'watcher', 'signer']);
export const WALLET_MODE_DEFAULT = 'full';

/**
 * The mode a wallet record carries, with anything unrecognised read as the
 * default so the three modes stay exhaustive for every reader.
 *
 * @param {{ walletMode?: unknown } | null | undefined} wallet
 * @returns {typeof WALLET_MODES[number]}
 */
export function walletModeOf(wallet) {
    const mode = wallet?.walletMode;
    return WALLET_MODES.includes(/** @type {any} */ (mode))
        ? /** @type {typeof WALLET_MODES[number]} */ (mode)
        : WALLET_MODE_DEFAULT;
}

/** The passphrase flag applies only to BIP39 seeds. */
export function usesBip39Passphrase(wallet) {
    return (wallet?.format ?? 'bip39') === 'bip39' && wallet?.passphraseEnabled === true;
}

/**
 * Explain why a caller-supplied BIP39 passphrase cannot be used for this
 * wallet's seed derivation, or return null when the inputs are compatible.
 */
export function bip39PassphraseRefusal({
    format = 'bip39',
    passphraseEnabled = false,
    hasStoredPassphrase = false,
    bip39Passphrase = '',
} = {}) {
    if (format === 'bip39' && passphraseEnabled
        && !hasStoredPassphrase && bip39Passphrase.length === 0) {
        return 'passphrase-required';
    }
    if (isFreeWalletFormat(format) && bip39Passphrase.length > 0) {
        return 'legacy-passphrase';
    }
    if (format === 'wif-only' && bip39Passphrase.length > 0) {
        return 'wif-only-passphrase';
    }
    return null;
}

export const WALLET_ORIGINS = /** @type {const} */ ([
    'created',
    'demo',
    'imported-mnemonic',
    'imported-wif',
    'imported-xchain-backup',
    'imported-freewallet',
    // A wallet whose keys live only on a Trezor or Ledger (format 'hardware').
    'connected-hardware',
]);

// 'freewallet-bip39' holds the BIP39 words a FreeWallet or Dogewallet wallet was
// made from, exactly as typed; its keys follow FreeWallet's derivation, so it
// is a format of its own and never read as 'bip39'.
// 'hardware' holds no key material at all: no seed, no imported keys, no
// passphrase. Its addresses carry the device's signerId and every signature
// comes from the device.
// A 1.0.3 build opens a vault that holds a 'freewallet-bip39' wallet and its
// other wallets keep working. It cannot sign with, rename or restore that
// wallet, and refuses a password change while the vault holds it.
export const WALLET_FORMATS = /** @type {const} */ ([
    'bip39',
    'counterwallet-legacy',
    'freewallet-bip39',
    'wif-only',
    'hardware',
]);

/**
 * @typedef {Object} KdfParams
 * @property {'argon2id'} algorithm
 * @property {string} salt            base64
 * @property {number} iterations
 * @property {number} memory
 * @property {number} parallelism
 */

/**
 * @typedef {Object} ImportedKey
 * @property {string} addressId       UUID of the corresponding Address
 * @property {string} encryptedWif    AES-256-GCM ciphertext, base64
 * @property {string} importedAt      ISO timestamp
 */

/**
 * @typedef {Object} Wallet
 * @property {4} schemaVersion
 * @property {string} id
 * @property {string} name
 * @property {string} createdAt
 * @property {typeof WALLET_ORIGINS[number]} origin
 * @property {typeof WALLET_FORMATS[number]} format
 * @property {boolean} passphraseEnabled
 * @property {'aes-256-gcm'} encryptionAlgorithm
 * @property {string} encryptedSeed   base64 ciphertext
 * @property {string|null} encryptedPassphrase  §15.6 BIP39 passphrase, base64 ciphertext under this wallet's own master key; null when the wallet has none, and null on a passphrase wallet created before the passphrase was stored (awaiting the one-time capture step)
 * @property {KdfParams} kdfParams
 * @property {ImportedKey[]} importedKeys
 * @property {Record<string, string>} [activeAddressByChainId]
 * @property {import('./multisigConfig.js').MultisigConfig[]} multisigs   §22: multiple per wallet (BTC-only at launch)
 * @property {typeof WALLET_MODES[number]} walletMode   §20: chosen once at create, import or pair; read-only afterwards
 */

/**
 * @param {Object} input
 * @param {string} input.name
 * @param {typeof WALLET_ORIGINS[number]} input.origin
 * @param {typeof WALLET_FORMATS[number]} input.format
 * @param {boolean} input.passphraseEnabled
 * @param {string} input.encryptedSeed
 * @param {KdfParams} input.kdfParams
 * @param {typeof WALLET_MODES[number]} [input.walletMode]   defaults to `full`
 * @returns {Wallet}
 */
export function createWallet(input) {
    return {
        schemaVersion: CURRENT_VERSION,
        id: randomUUID(),
        name: input.name,
        createdAt: new Date().toISOString(),
        origin: input.origin,
        format: input.format,
        passphraseEnabled: input.passphraseEnabled,
        encryptionAlgorithm: 'aes-256-gcm',
        encryptedSeed: input.encryptedSeed,
        // Filled in by persistHdWallet while the create-time signer still
        // holds the master key; never set at construction.
        encryptedPassphrase: null,
        kdfParams: input.kdfParams,
        importedKeys: [],
        multisigs: [],
        walletMode: walletModeOf(input),
    };
}

const isKdfParams = (v) =>
    isPlainObject(v) &&
    v.algorithm === 'argon2id' &&
    isNonEmptyString(v.salt) &&
    isNonNegativeInteger(v.iterations) &&
    isNonNegativeInteger(v.memory) &&
    isNonNegativeInteger(v.parallelism);

const isImportedKey = (v) =>
    isPlainObject(v) &&
    isNonEmptyString(v.addressId) &&
    isNonEmptyString(v.encryptedWif) &&
    isIsoTimestamp(v.importedAt);

/**
 * @param {unknown} record
 * @returns {{ ok: true, errors: [] } | { ok: false, errors: string[] }}
 */
export function validateWallet(record) {
    const errors = [];
    if (!check(errors, 'wallet', isPlainObject(record), 'must be an object'))
        return result(errors);
    const r = /** @type {Wallet} */ (record);
    check(errors, 'schemaVersion', r.schemaVersion === CURRENT_VERSION, `must be ${CURRENT_VERSION}`);
    check(errors, 'id', isNonEmptyString(r.id), 'must be a non-empty string');
    check(errors, 'name', isNonEmptyString(r.name), 'must be a non-empty string');
    check(errors, 'createdAt', isIsoTimestamp(r.createdAt), 'must be an ISO timestamp');
    check(errors, 'origin', isOneOf(r.origin, WALLET_ORIGINS), `must be one of ${WALLET_ORIGINS.join(', ')}`);
    check(errors, 'format', isOneOf(r.format, WALLET_FORMATS), `must be one of ${WALLET_FORMATS.join(', ')}`);
    check(errors, 'passphraseEnabled', isBoolean(r.passphraseEnabled), 'must be a boolean');
    check(errors, 'encryptionAlgorithm', r.encryptionAlgorithm === 'aes-256-gcm', 'must be "aes-256-gcm"');
    // encryptedSeed: non-empty for seed-backed wallets; empty string is
    // legal for format='wif-only' per §15.4 (wallet has no seed, just
    // imported private keys stored in importedKeys).
    if (r.format === 'wif-only') {
        check(errors, 'encryptedSeed', isString(r.encryptedSeed), 'must be a string (may be empty for wif-only)');
    } else if (r.format === 'hardware') {
        check(errors, 'encryptedSeed', r.encryptedSeed === '', 'must be empty for a hardware wallet');
    } else {
        check(errors, 'encryptedSeed', isNonEmptyString(r.encryptedSeed), 'must be a non-empty string');
    }
    check(errors, 'kdfParams', isKdfParams(r.kdfParams), 'malformed');
    checkEach(errors, 'importedKeys', r.importedKeys, isImportedKey, 'malformed');
    check(
        errors,
        'activeAddressByChainId',
        r.activeAddressByChainId === undefined
            || (isPlainObject(r.activeAddressByChainId)
                && Object.values(r.activeAddressByChainId).every(isNonEmptyString)),
        'must be a map of chain ids to address ids',
    );
    check(errors, 'walletMode', isOneOf(r.walletMode, WALLET_MODES), `must be one of ${WALLET_MODES.join(', ')}`);

    // A wif-only wallet must have at least one imported key (otherwise
    // there's literally no key material and nothing to unlock).
    if (r.format === 'wif-only' && isArray(r.importedKeys) && r.importedKeys.length === 0) {
        errors.push('importedKeys: wif-only wallet must have at least one entry');
    }
    if (r.format === 'wif-only' && r.passphraseEnabled === true) {
        errors.push('passphraseEnabled: wif-only wallet has no mnemonic; must be false');
    }
    // A hardware wallet keeps every key on the device, so the record holds
    // none, and it is always the normal mode (the device signs and this app
    // broadcasts). The origin and format travel together both ways.
    if (r.format === 'hardware') {
        if (isArray(r.importedKeys) && r.importedKeys.length > 0) {
            errors.push('importedKeys: a hardware wallet holds no imported keys');
        }
        if (r.passphraseEnabled === true) {
            errors.push('passphraseEnabled: a hardware wallet has no phrase here; must be false');
        }
        if (r.walletMode !== undefined && r.walletMode !== 'full') {
            errors.push('walletMode: a hardware wallet must be "full"');
        }
        if (r.origin !== 'connected-hardware') {
            errors.push('origin: a hardware wallet must be "connected-hardware"');
        }
    } else if (r.origin === 'connected-hardware') {
        errors.push('format: a connected-hardware wallet must be "hardware"');
    }

    // encryptedPassphrase (§15.6). Readers use usesBip39Passphrase so a stale
    // flag on another format cannot change seed derivation or request capture.
    if (r.format === 'bip39' && r.passphraseEnabled === true) {
        // null is the legacy state: a wallet written before the passphrase
        // was stored, awaiting its one-time capture at unlock.
        check(
            errors,
            'encryptedPassphrase',
            r.encryptedPassphrase === null || isNonEmptyString(r.encryptedPassphrase),
            'must be null or a non-empty base64 string',
        );
    } else {
        check(
            errors,
            'encryptedPassphrase',
            r.encryptedPassphrase === null,
            'must be null unless the wallet is bip39 with a passphrase',
        );
    }

    if (!isArray(r.multisigs)) {
        errors.push('multisigs: must be an array');
    } else {
        r.multisigs.forEach((m, i) => {
            const res = validateMultisigConfig(m);
            if (!res.ok) res.errors.forEach((e) => errors.push(`multisigs[${i}].${e}`));
        });
        const seenIds = new Set();
        for (const m of r.multisigs) {
            if (m && typeof m.id === 'string') {
                if (seenIds.has(m.id)) {
                    errors.push(`multisigs: duplicate id "${m.id}"`);
                    break;
                }
                seenIds.add(m.id);
            }
        }
    }

    return result(errors);
}
