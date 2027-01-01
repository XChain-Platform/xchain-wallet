// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { createContext } from 'react';

/**
 * @typedef {'popup' | 'web' | 'desktop'} Shell
 *
 * @typedef {object} MessagingModule
 * Each shell implements the same messaging surface (unlock / create /
 * import / list / balances / addresses / send / …). Function names and
 * signatures match across popup + web + desktop; MessagingProvider receives
 * the shell's module verbatim so shared routes call e.g.
 * `messaging.unlockWallet(password)` without caring which transport
 * (chrome.runtime vs in-page host vs preload bridge) fulfils it.
 *
 * The list below is a partial contract, not the whole surface: each shell
 * exports ~320 helpers and core reaches most of them behind
 * `typeof messaging?.x !== 'function'` guards. The executable statement of
 * the agreement is test/smoke/shells/desktop-messaging-parity.smoke.js, which
 * compares all three modules name-for-name and type-for-type, and checks that
 * every `messaging.<name>` core calls is exported (or listed as pending there).
 *
 * @property {(password: string, opts?: { bip39Passphrase?: string }) => Promise<{ unlocked: true, passphraseCaptureNeeded?: Array<{ id: string, name: string }>, poolUnavailable?: true }>} unlockWallet
 * @property {(opts: { walletId: string, password: string, bip39Passphrase: string }) => Promise<any>} [capturePassphrase]
 *   §15.6 one-time capture: stores a legacy wallet's passphrase under its own
 *   key. Rejects with `PassphraseMismatchError` when the passphrase does not
 *   own the wallet's stored addresses, and stores nothing in that case.
 * @property {() => Promise<any>} [lockWallet]
 * @property {() => Promise<any>} [listWallets]
 * @property {(opts: { walletId: string, currentPassword: string, newPassword: string }) => Promise<{ changed: true, vaultRekeyed: boolean, walletIds: string[] }>} [changePassword]
 * @property {(walletId: string, accountId?: string, chainId?: string, opts?: { fresh?: boolean }) => Promise<any>} [getWalletBalances]
 * @property {(walletId: string, accountId?: string) => Promise<any>} [getAddressesByChain]
 * @property {() => Promise<Record<string, string[]>>} [getAddressesByWallet]
 * @property {(walletId: string, chainId: string, accountId?: string) => Promise<any>} [getNewestAddress]
 * @property {(chainId: string) => Promise<{ supported: string[]|null }>} [getSupportedAddressTypes]
 * @property {(walletId: string, accountId?: string) => Promise<any>} [getActiveAddresses]
 * @property {(opts: { chainId: string }) => Promise<{ low?: { rate: number }, normal?: { rate: number }, fast?: { rate: number } } | null>} [estimateFee]
 * @property {(accountId: string|undefined, chainId: string, addressId: string, walletId?: string) => Promise<any>} [setActiveAddress]
 * @property {(id: string, hidden: boolean) => Promise<any>} [setAddressHidden]
 * @property {(opts: any) => Promise<any>} [createWallet]
 * @property {(opts: any) => Promise<any>} [importMnemonic]
 * @property {(opts: any) => Promise<any>} [addImportedWallet]
 * @property {(opts: { password: string }) => Promise<any>} [verifyVaultPassword]
 * @property {(opts: { token: string }) => Promise<any>} [labelSyncRestoreResult]
 * @property {(opts?: { walletId?: string }) => Promise<any>} [discoverAddresses]
 * @property {() => Promise<any>} [addressDiscoveryStatus]
 * @property {(opts: { id: number }) => Promise<any>} [addressDiscoveryDismiss]
 * @property {(walletId: string) => Promise<any>} [listAccounts]
 * @property {(opts: any) => Promise<any>} [createAccount]
 * @property {(opts: any) => Promise<any>} [sendToken]
 * @property {(opts: any) => Promise<any>} [generateReceiveAddress]
 * @property {(opts: any) => Promise<any>} [generateDispenserAddress]
 * @property {(opts: any) => Promise<any>} [verifyReceiveAddress]
 *
 * @typedef {object} MessagingContextValue
 * @property {Shell} shell
 * @property {MessagingModule} messaging
 */

export const MessagingContext = createContext(/** @type {MessagingContextValue | null} */ (null));
