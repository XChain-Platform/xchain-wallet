// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// createAccount: derive a new BIP44 account under an existing Wallet
// (§11.3.2). Picks the next free `index` (max(existing) + 1), persists
// an Account record, unlocks the wallet to derive a first address per
// active chain, and persists those Address records.
//
// Mirrors the second half of `_persistHdWallet.js` (same address-
// derivation pipeline, no duplicate signer logic).

import { createAccount as createAccountRecord } from '../schemas/account.js';
import { createAddress } from '../schemas/address.js';
import { addressSourceForSignerKind, isFreeWalletFormat } from '../schemas/constants.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import { nextDefaultAddressLabel, walletChainAddressLabels } from './_defaultAddressLabel.js';
import { unlockWalletRecord } from './unlockWallet.js';
import { WalletNotFoundError } from './unlockWallet.js';
import { defaultAddressTypeForAccount } from './_addressIndexSpace.js';
import {
    hardwareNetworkSupport,
    hardwareWalletRecord,
    isHardwareWallet,
    refuseHardwareWallet,
} from './hardwareWallet.js';
import { isWrongAppError } from '../signers/hardwareSession.js';
import { recordLedgerIdentities } from './registerSigner.js';
import { NAME_MAX_LENGTH, hasVisibleText, nameKey, nameLength } from '../util/display_name.js';

/** @type {WeakMap<object, Map<string, Promise<void>>>} */
const CREATE_ACCOUNT_QUEUES = new WeakMap();

export class LegacySingleAccountError extends Error {
    /** @param {string} [format]  only the old word list has an upgrade to a standard phrase */
    constructor(format = 'counterwallet-legacy') {
        super(format === 'counterwallet-legacy'
            ? 'This older FreeWallet recovery phrase supports one software account. '
                + 'Upgrade to a standard recovery phrase to add another software account.'
            : 'This FreeWallet recovery phrase supports one software account. '
                + 'Create a new wallet to add another software account.');
        this.name = 'LegacySingleAccountError';
    }
}

/**
 * Serializes account index selection and persistence for each wallet.
 *
 * @template T
 * @param {object} vault
 * @param {string} walletId
 * @param {() => Promise<T>} operation
 * @returns {Promise<T>}
 */
function enqueueCreateAccount(vault, walletId, operation) {
    let walletQueues = CREATE_ACCOUNT_QUEUES.get(vault);
    if (!walletQueues) {
        walletQueues = new Map();
        CREATE_ACCOUNT_QUEUES.set(vault, walletQueues);
    }

    const previous = walletQueues.get(walletId) ?? Promise.resolve();
    const run = previous.then(operation, operation);
    const tail = run.then(() => {}, () => {});
    walletQueues.set(walletId, tail);
    void tail.then(() => {
        if (walletQueues.get(walletId) !== tail) return;
        walletQueues.delete(walletId);
        if (walletQueues.size === 0) CREATE_ACCOUNT_QUEUES.delete(vault);
    });
    return run;
}

/**
 * @typedef {Object} CreateAccountOpts
 * @property {string} walletId
 * @property {string} [password]                         required only when no pre-unlocked signer is supplied (`signer` arg) and the chosen signer is software
 * @property {string} [bip39Passphrase]                  required if the wallet has §15.6 25th-word enabled and no pre-unlocked signer is supplied
 * @property {import('../signers/Signer.js').Signer} [signer]   pre-unlocked SoftwareSigner OR a RemoteSigner for HW. When present, no password is read and the signer is NOT locked by this flow (pool / shell owns its lifecycle)
 * @property {string} [name]                             default `Account N` where N is the new index + 1
 * @property {string} [initialAddressLabel]              default '<TICKER> Address #N' per chain, one above the highest such label the wallet
 *                                                        already holds on that chain in any account (#1 when none); an explicit value is used as-is for every chain
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string[]} activeChainIds
 */

/**
 * @typedef {Object} CreateAccountResult
 * @property {import('../schemas/account.js').Account} account
 * @property {Array<{ chainId: string, address: import('../schemas/address.js').Address }>} addresses
 * @property {string[]} [waitingChains]   hardware wallet only: networks left without an address because the device had another app open (a Ledger answers only the open app's coin)
 */

/**
 * @param {CreateAccountOpts} opts
 * @returns {Promise<CreateAccountResult>}
 */
export async function createAccount({
    walletId,
    password,
    bip39Passphrase = '',
    signer: providedSigner,
    name,
    initialAddressLabel,
    vault,
    chainRegistry,
    sdkRegistry,
    activeChainIds,
}) {
    if (typeof walletId !== 'string' || walletId.length === 0) {
        throw new Error('createAccount: walletId is required');
    }
    if (!providedSigner && (typeof password !== 'string' || password.length === 0)) {
        // No password could help a hardware wallet, so name the real reason.
        refuseHardwareWallet(await hardwareWalletRecord(vault, walletId), 'adding an account without it connected');
        throw new Error('createAccount: either `signer` or `password` is required');
    }
    if (!vault) throw new Error('createAccount: vault is required');
    if (!chainRegistry) throw new Error('createAccount: chainRegistry is required');
    if (!sdkRegistry) throw new Error('createAccount: sdkRegistry is required');
    if (!Array.isArray(activeChainIds) || activeChainIds.length === 0) {
        throw new Error('createAccount: activeChainIds must be a non-empty array');
    }
    for (const id of activeChainIds) {
        if (!chainRegistry.has(id)) {
            throw new Error(`createAccount: unknown chain "${id}"`);
        }
    }

    return enqueueCreateAccount(vault, walletId, async () => {
        const wallet = await vault.wallets.get(walletId);
        if (!wallet) throw new WalletNotFoundError(walletId);
        // A hardware wallet's accounts come only from its device: with no
        // device signer there is no seed to fall back on.
        if (!providedSigner || providedSigner.kind === 'software') {
            refuseHardwareWallet(wallet, 'adding an account without it connected');
        }
        // A device derives only on the networks its firmware signs; the
        // others are left without an address rather than failing the add.
        const chainIds = isHardwareWallet(wallet)
            ? activeChainIds.filter((id) => hardwareNetworkSupport(providedSigner.kind, id).supported)
            : activeChainIds;
        if (chainIds.length === 0) {
            throw new Error(`createAccount: ${hardwareNetworkSupport(providedSigner.kind, activeChainIds[0]).reason}`);
        }

        // Pick next free index. Indices are dense (0, 1, 2, ...) when
        // accounts are added one at a time, but a future feature could
        // skip indices (e.g., import-account-at-N), so use max+1 rather
        // than count.
        const existing = await vault.accounts.findBy('walletId', walletId);
        const maxIndex = existing.reduce((m, a) => (a.index > m ? a.index : m), -1);
        const nextIndex = maxIndex + 1;
        const usesWalletSeed = !providedSigner || providedSigner.kind === 'software';
        if (isFreeWalletFormat(wallet.format) && usesWalletSeed && nextIndex !== 0) {
            throw new LegacySingleAccountError(wallet.format);
        }
        const requestedName = typeof name === 'string' ? name.trim() : '';
        if (name !== undefined && !hasVisibleText(requestedName)) {
            throw new Error('createAccount: name must be a non-empty string');
        }
        if (nameLength(requestedName) > NAME_MAX_LENGTH) {
            throw new Error(`createAccount: name must be ${NAME_MAX_LENGTH} characters or fewer`);
        }
        const accountName = requestedName || `Account ${nextIndex + 1}`;
        if (existing.some((candidate) => nameKey(candidate.name) === nameKey(accountName))) {
            throw new Error(`An account named "${accountName}" already exists.`);
        }

        const account = createAccountRecord({
            walletId,
            name: accountName,
            index: nextIndex,
        });

        // When the host gives us a pre-unlocked signer (from SignerPool),
        // reuse it and DO NOT lock it (the pool owns its lifecycle). When
        // we have to fall back to a password, build a one-shot signer and
        // lock it before returning.
        const signer = providedSigner
            ? providedSigner
            : await unlockWalletRecord({
                wallet,
                password,
                bip39Passphrase,
                chainRegistry,
                sdkRegistry,
            });
        const ownsSigner = !providedSigner;

        // Pick the right `Address.source` from the signer kind. Software
        // signers produce HD addresses; HW signers produce trezor / ledger
        // addresses tied to the SignerRecord by signerId (§17.6).
        const signerKind = signer.kind;

        // A Ledger answers only the coin of the app that is open, so a
        // hardware wallet's new account keeps the networks that app reads and
        // leaves the others waiting (the connect flow's per-network read);
        // the account fails only when no network could be read at all.
        const perAppDevice = isHardwareWallet(wallet) && signerKind === 'ledger';
        const waitingChains = [];
        let firstWrongApp = null;

        try {
            const addressSource = addressSourceForSignerKind(signerKind);
            // The wallet's other accounts may already hold addresses on these
            // chains; the new account's first address continues their
            // numbering so no default label repeats in the wallet. One read.
            const walletAddresses = initialAddressLabel == null
                ? await vault.addresses.list()
                : [];
            const addresses = [];
            for (const chainId of chainIds) {
                const descriptor = chainRegistry.get(chainId);
                const addressType = defaultAddressTypeForAccount(descriptor, wallet?.format, {
                    account, signerKind,
                });
                let derived;
                try {
                    [derived] = await signer.getAddresses({
                        chainId,
                        accountIndex: nextIndex,
                        change: 0,
                        startIndex: 0,
                        count: 1,
                        addressType,
                    });
                } catch (error) {
                    if (!perAppDevice || !isWrongAppError(error)) throw error;
                    waitingChains.push(chainId);
                    firstWrongApp ??= error;
                    continue;
                }
                const record = createAddress({
                    accountId: account.id,
                    chain: descriptor.coin,
                    network: descriptor.networkKind,
                    source: addressSource,
                    addressType,
                    derivationPath: derived.path,
                    address: derived.address,
                    publicKey: derived.publicKey,
                    label: initialAddressLabel ?? nextDefaultAddressLabel(
                        tickerForCoin(descriptor.coin),
                        walletChainAddressLabels(walletAddresses, {
                            accountIds: existing.map((a) => a.id),
                            wallet,
                            coin: descriptor.coin,
                            network: descriptor.networkKind,
                        }),
                    ),
                    signerId: signer.id,
                });
                addresses.push({ chainId, address: record });
            }
            if (addresses.length === 0 && firstWrongApp) throw firstWrongApp;

            try {
                await vault.accounts.put(account);
                for (const { address } of addresses) await vault.addresses.put(address);
            } catch (error) {
                for (const { address } of addresses) {
                    try { await vault.addresses.delete(address.id); } catch { /* Preserve the write error. */ }
                }
                try { await vault.accounts.delete(account.id); } catch { /* Preserve the write error. */ }
                throw error;
            }
            // A network this Ledger is read on for the first time records
            // its identity; one already recorded is kept.
            if (perAppDevice && addresses.length) {
                await recordLedgerIdentities(vault, signer.id, addresses.map(({ chainId, address }) => ({
                    chainId,
                    accountIndex: nextIndex,
                    derivationPath: address.derivationPath,
                    publicKey: address.publicKey,
                })));
            }
            return waitingChains.length ? { account, addresses, waitingChains } : { account, addresses };
        } finally {
            if (ownsSigner && typeof signer.lock === 'function') signer.lock();
        }
    });
}
