// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// dispenserAddress (§16). Derive and persist the address that will host
// a new dispenser for a wallet/account/chain/addressType tuple.
//
// A dispenser address is just a standard external (change=0) address
// tagged with role 'dispenser'. It draws from the SAME contiguous index
// space as the account's personal receive addresses (receiveAddress.js),
// not a separate branch. This is a deliberate change from the original
// design, which quarantined dispensers on change=2: keeping every
// user-facing address on the BIP44 external chain means a seed-only
// restore into ANY BIP44 wallet rediscovers them and their funds
// (§15.4 external pass). The trade-off is that dispenser-ness is now
// local metadata (the `role` tag and label), not encoded in the path, so
// a seed-only restore cannot tell which external addresses were
// dispensers.
//
// "Next index" checks missing change=0 indexes below the highest held
// index across ALL roles before reuse, so it never collides with a receive
// address. receiveAddress.js also checks on-chain history before filling a
// gap. A deleted address that the chain shows was actually used stays
// permanently skipped rather than being handed to a second recipient,
// buyer, or explorer record.
//
// Receive and dispenser allocations on one vault share a queue, so neither
// can persist an index chosen from the other's stale snapshot.

import { createAddress } from '../schemas/address.js';
import { addressSourceForSignerKind, isDeviceAddressSource } from '../schemas/constants.js';
import { NoMatchingAccountError } from './receiveAddress.js';
import { unlockWallet } from './unlockWallet.js';
import { hardwareWalletRecord, refuseHardwareWallet } from './hardwareWallet.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import {
    defaultAddressTypeForAccount,
    indexSpaceSharedForAccountFormat,
    serializeExternalAllocation,
} from './_addressIndexSpace.js';
import { sdkSupportedAddressTypes } from './sdkAddressTypes.js';
import { assertSignerOwnsAccount } from './addressCustody/accountCustody.js';

const MAX_DERIVATION_INDEX = 0x7fffffff;

/**
 * Whether the chain shows any history at all for `address`, i.e. it was
 * funded at some point even if its balance is zero now. Missing explorer
 * support or a probe failure leaves the result unknown.
 *
 * @param {import('../sdk/SDKRegistry.js').XChainSDKLike} sdk
 * @param {string} address
 * @returns {Promise<boolean | null>}
 */
async function addressEverFunded(sdk, address) {
    if (!sdk || !sdk.explorer || typeof sdk.explorer.getHistory !== 'function') return null;
    let history;
    try {
        history = await sdk.explorer.getHistory(address, 'address', { limit: 1 });
    } catch {
        return null;
    }
    if (Array.isArray(history)) return history.length > 0;
    if (history && typeof history === 'object') {
        if (Array.isArray(history.data)) return history.data.length > 0;
        if (typeof history.count === 'number') return history.count > 0;
    }
    if (typeof history === 'number') return history > 0;
    return null;
}

async function probeIndexFunding({
    signer, sdk, chainId, accountIndex, index, addressTypes, requestedType,
}) {
    let candidate;
    let unknown = false;
    for (const addressType of addressTypes) {
        const [derived] = await signer.getAddresses({
            chainId, accountIndex, change: 0, startIndex: index, count: 1, addressType,
        });
        if (addressType === requestedType) candidate = derived;
        const funded = await addressEverFunded(sdk, derived.address);
        if (funded === true) return { candidate, funded: true };
        if (funded === null) unknown = true;
    }
    return { candidate, funded: unknown ? null : false };
}

/**
 * @typedef {Object} DispenserAddressOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} walletId
 * @property {string} [password]                required only when `signer` is omitted and the resolved signer is software
 * @property {string} [bip39Passphrase]
 * @property {import('../signers/Signer.js').Signer} [signer]   pre-supplied signer (SoftwareSigner from pool, or RemoteSigner for HW). Skips password when present.
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {string} [accountId]               preferred, pick the Account by id
 * @property {number} [accountIndex]            fallback, pick by BIP44 index (default 0). Ignored when `accountId` is supplied.
 * @property {string} [addressType]             defaults by account derivation source
 *                                              (p2pkh only for the legacy seed account)
 * @property {string} [label]                   defaults to "<TICKER> Dispenser #N+1" (e.g. "BTC Dispenser #2")
 */

/**
 * @param {DispenserAddressOpts} opts
 * @returns {Promise<import('../schemas/address.js').Address>}
 */
export async function dispenserAddress(opts) {
    return serializeExternalAllocation(opts?.vault, () => deriveDispenserAddress(opts));
}

async function deriveDispenserAddress({
    vault,
    walletId,
    password,
    bip39Passphrase,
    signer: providedSigner,
    chainRegistry,
    sdkRegistry,
    chainId,
    accountId,
    accountIndex = 0,
    addressType,
    label,
}) {
    if (!vault) throw new Error('dispenserAddress: vault is required');
    if (typeof walletId !== 'string' || walletId.length === 0) {
        throw new Error('dispenserAddress: walletId is required');
    }
    if (!providedSigner && (typeof password !== 'string' || password.length === 0)) {
        // A hardware wallet derives only through its device; no password helps.
        refuseHardwareWallet(await hardwareWalletRecord(vault, walletId), 'a new address without it connected');
        throw new Error('dispenserAddress: either `signer` or `password` is required');
    }
    if (!chainRegistry) throw new Error('dispenserAddress: chainRegistry is required');
    if (!sdkRegistry) throw new Error('dispenserAddress: sdkRegistry is required');
    if (typeof chainId !== 'string' || chainId.length === 0) {
        throw new Error('dispenserAddress: chainId is required');
    }

    const descriptor = chainRegistry.get(chainId);
    if (!descriptor) {
        throw new Error(`dispenserAddress: unknown chain "${chainId}"`);
    }
    const walletRecord = typeof vault.wallets?.get === 'function'
        ? await vault.wallets.get(walletId)
        : null;

    // Find the matching Account. Prefer `accountId` when supplied; fall
    // back to (walletId, index) lookup so legacy callers still work.
    const accounts = await vault.accounts.findBy('walletId', walletId);
    let account;
    let resolvedAccountIndex;
    if (typeof accountId === 'string' && accountId.length > 0) {
        account = accounts.find((a) => a.id === accountId);
        if (!account) throw new NoMatchingAccountError(walletId, accountId);
        resolvedAccountIndex = account.index;
    } else {
        account = accounts.find((a) => a.index === accountIndex);
        if (!account) throw new NoMatchingAccountError(walletId, accountIndex);
        resolvedAccountIndex = accountIndex;
    }

    // Scan the account's external (change=0) addresses for this
    // (account, chain, network, addressType) tuple. Accumulators:
    //   held           -> every change=0 index across ALL roles that has a
    //                     persisted record right now.
    //   highest        -> the max of `held` (-1 if none); a dispenser
    //                     never allocates past its own index space, so
    //                     nothing beyond `highest` needs a gap check.
    //   dispenserCount -> how many of those are already dispensers, used
    //                     only for the human "Dispenser #N" default label.
    // A counterwallet-legacy wallet derives m/0'/C/I for EVERY address
    // type, so its types share one index space and the addressType filter
    // below must not apply. Partitioning by type there would hand the
    // dispenser the key already in use as a personal receive address -
    // the exact collision the "never collides" note above rules out.
    const allAddresses = await vault.addresses.list();
    const type = addressType ?? defaultAddressTypeForAccount(descriptor, walletRecord?.format, {
        account, addresses: allAddresses, signerKind: providedSigner?.kind,
    });
    if (!descriptor.addressTypes.includes(type)) {
        throw new Error(
            `dispenserAddress: addressType "${type}" not supported on ${chainId}`,
        );
    }
    const sharedIndexSpace = indexSpaceSharedForAccountFormat(walletRecord?.format, {
        account, addresses: allAddresses, signerKind: providedSigner?.kind,
    });
    const held = new Set();
    let highest = -1;
    let dispenserCount = 0;
    for (const a of allAddresses) {
        if (a.accountId !== account.id) continue;
        if (a.chain !== descriptor.coin) continue;
        if (a.network !== descriptor.networkKind) continue;
        if (!sharedIndexSpace && a.addressType !== type) continue;
        // Count every HD-derived address regardless of signer kind:
        // software ('hd') and hardware ('trezor'/'ledger') share one
        // external index space per account, so a Trezor account keeps
        // allocating index+1 instead of colliding at 0. imported-wif /
        // watch-only have a null derivationPath and drop out below.
        if (a.source !== 'hd' && !isDeviceAddressSource(a.source)) continue;
        if (typeof a.derivationPath !== 'string') continue;
        const parts = a.derivationPath.split('/');
        // BIP44-style path: m / purpose' / coin' / account' / change / index
        if (parts.length < 2) continue;
        const change = parts[parts.length - 2];
        if (change !== '0') continue;
        if (a.role === 'dispenser') dispenserCount += 1;
        const idx = Number(parts[parts.length - 1]);
        if (Number.isInteger(idx) && idx >= 0) {
            held.add(idx);
            if (idx > highest) highest = idx;
        }
    }

    const signer = providedSigner
        ? providedSigner
        : await unlockWallet({
            vault,
            walletId,
            password,
            bip39Passphrase,
            chainRegistry,
            sdkRegistry,
        });
    const ownsSigner = !providedSigner;
    const signerKind = signer.kind;

    try {
        // Inside the try so an unlocked seed is locked again on refusal.
        assertSignerOwnsAccount(signer, account.id, allAddresses, 'dispenserAddress');
        const addressSource = addressSourceForSignerKind(signerKind);
        // Fill the lowest gap below `highest` whose address the chain has
        // never funded; a gap the chain shows was actually used stays
        // skipped, same as `held`, so the range grows past it instead.
        const sdk = sdkRegistry.get(chainId);
        let nextIndex = null;
        let candidate = null;
        // A demo wallet's addresses never go to an explorer (issue #82): it
        // lands on mainnet, so the gap probe would hand a throwaway address
        // to a public mainnet explorer. Without the probe every gap counts
        // as used, the answer a failed probe already gives, and the range
        // grows past them.
        const probeGaps = walletRecord?.origin !== 'demo';
        const supportedTypes = sdkSupportedAddressTypes(sdk, descriptor.addressTypes)
            ?? descriptor.addressTypes;
        const fundingTypes = sharedIndexSpace
            ? [type, ...supportedTypes.filter((candidateType) => candidateType !== type)]
            : [type];
        const lastProbeIndex = sharedIndexSpace ? MAX_DERIVATION_INDEX : highest - 1;
        for (let i = 0; probeGaps && i <= lastProbeIndex; i += 1) {
            if (held.has(i)) continue;
            const probe = await probeIndexFunding({
                signer, sdk, chainId, accountIndex: resolvedAccountIndex,
                index: i, addressTypes: fundingTypes, requestedType: type,
            });
            if (sharedIndexSpace && probe.funded === null) {
                throw new Error('Dispenser address history is unavailable for this legacy wallet.');
            }
            if (probe.funded === false) {
                nextIndex = i;
                candidate = probe.candidate;
                break;
            }
        }
        if (nextIndex === null) nextIndex = highest + 1;

        const [derived] = candidate ? [candidate] : await signer.getAddresses({
            chainId,
            accountIndex: resolvedAccountIndex,
            change: 0,
            startIndex: nextIndex,
            count: 1,
            addressType: type,
        });
        const record = createAddress({
            accountId: account.id,
            chain: descriptor.coin,
            network: descriptor.networkKind,
            source: addressSource,
            addressType: type,
            derivationPath: derived.path,
            address: derived.address,
            publicKey: derived.publicKey,
            label: label ?? `${tickerForCoin(descriptor.coin)} Dispenser #${dispenserCount + 1}`,
            role: 'dispenser',
            signerId: signer.id,
        });
        await vault.addresses.put(record);
        return record;
    } finally {
        if (ownsSigner && typeof signer.lock === 'function') signer.lock();
    }
}
