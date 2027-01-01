// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.TokenPicker.selectAsset': 'Select {asset}{chain}',
    'screen.TokenPicker.onChain': ' on {chain}',
    'screen.TokenPicker.loadBalancesFailed': 'Failed to load balances.',
    'screen.TokenPicker.filter': 'Filter coins and tokens',
    'screen.TokenPicker.noTokensTitle': 'No tokens to choose',
    'screen.TokenPicker.incompleteBalanceTitle': 'Incomplete balance data',
    'screen.TokenPicker.noMatchesTitle': 'No matching balances',
    'screen.TokenPicker.noReceiveBalancesTitle': 'No balances to receive against yet',
    'screen.TokenPicker.noNetworkBalancesTitle': 'No balances on this network',
    'screen.TokenPicker.explicitEmptyBody': 'Tokens this form can use appear here.',
    'screen.TokenPicker.incompleteBalanceBody': "Some token balances couldn't be read, so this list may be incomplete.",
    'screen.TokenPicker.noMatchesBody': 'No balances match "{query}".',
    'screen.TokenPicker.receiveEmptyBody': 'Choose a network to display a fresh receive address for it.',
    'screen.TokenPicker.sendEmptyBody': 'Sendable coin and token balances appear here after funds are received.',
    'screen.TokenPicker.networkEmptyBody': 'Balances on this network appear here after this wallet receives funds.',
    'screen.TokenPicker.heldElsewhereFrom': 'Another address in this wallet holds {tokens}. Choose that address in From.',
    'screen.TokenPicker.heldElsewhereActive': 'Another address in this wallet holds {tokens}. Set that address active to use it here.',
    'screen.TokenPicker.onPlatform': 'On the platform',
    'screen.TokenPicker.searchingPlatform': 'Searching platform',

    'screen.TradeOwnerActionForm.editLower': 'edit',
    'screen.TradeOwnerActionForm.actionTitle': '{action} {noun}',
    'screen.TradeOwnerActionForm.queuedAction': 'Queued {noun} {action}',
    'screen.TradeOwnerActionForm.unsignedAction': 'Unsigned {noun} {action}',
    'screen.TradeOwnerActionForm.actionResult': '{noun} {action} result',
    'screen.TradeOwnerActionForm.cancelBroadcast': 'Cancel broadcast',
    'screen.TradeOwnerActionForm.editBroadcast': 'Edit broadcast',
    'screen.TradeOwnerActionForm.viewOnExplorer': 'View on explorer ↗',
    'screen.TradeOwnerActionForm.watcherModeBody': 'Watcher mode: this prepares the transaction for your offline signer. Sign it there, then bring the signed transaction to a wallet that can broadcast it.',
    'screen.TradeOwnerActionForm.ownerOnly': 'Only the address that placed this {noun} can change it.',
    'screen.TradeOwnerActionForm.changesTitle': '{noun} Changes',
    'screen.TradeOwnerActionForm.noChanges': 'No changes',
    'screen.TradeOwnerActionForm.changeCount': '{count} {unit}',
    'screen.TradeOwnerActionForm.change': 'change',
    'screen.TradeOwnerActionForm.changes': 'changes',
    'screen.TradeOwnerActionForm.give': 'Give',
    'screen.TradeOwnerActionForm.get': 'Get',
    'screen.TradeOwnerActionForm.keepAllowList': 'Keep the current allow list',
    'screen.TradeOwnerActionForm.keepBlockList': 'Keep the current block list',

    'screen.VerifySignatureForm.verifyFailed': "Couldn't verify this signature. Check the network, address, message, and signature.",
    'screen.VerifySignatureForm.signerAddressRequired': 'Enter the signer address.',
    'screen.VerifySignatureForm.messageRequired': 'Enter the original message.',
    'screen.VerifySignatureForm.signatureRequired': 'Enter the signature.',

    'screen.ViewPrivateKey.noExportableKeyError': 'This address has no exportable private key.',
    'screen.ViewPrivateKey.loadKeyFailed': "Couldn't confirm the password or load this private key.",
    'screen.ViewPrivateKey.hardwareTitle': 'Private key is on your hardware device',
    'screen.ViewPrivateKey.hardwareBody': 'The private key for this address lives on your {device}. The wallet never sees or stores it.',
    'screen.ViewPrivateKey.hardwareRecoveryBody': "To recover this key, use your {device}'s own recovery tools (recovery phrase, recovery card, or vendor recovery app).",
    'screen.ViewPrivateKey.watchOnlyTitle': 'No private key for this address',
    'screen.ViewPrivateKey.watchOnlyBody': 'This is a watch-only address. The wallet only observes it; no private key is stored here and nothing can be signed from it.',
    'screen.ViewPrivateKey.beforeContinue': 'Before you continue',
    'screen.ViewPrivateKey.understandAction': 'I Understand',
    'screen.ViewPrivateKey.qrCodeAlt': 'Private key QR code',
    'screen.ViewPrivateKey.addressHelp': 'The address this key controls. Anyone holding the key can spend what this address holds.',
    'screen.ViewPrivateKey.copyPrivateKey': 'Copy Private Key',
    'screen.ViewPrivateKey.clipboardNoExpiry': 'Sensitive clipboard copies remain until replaced.',
    'screen.ViewPrivateKey.clipboardExpiry': 'Sensitive clipboard copies expire after {seconds} seconds.',
    'screen.ViewPrivateKey.passwordHelp': "The password that unlocks this wallet on this device. The private key shows only after it's confirmed.",

    'screen.ViewRecoveryPhrase.noRecoveryPhraseError': 'This wallet was imported from a private key only. There is no recovery phrase to show.',
    'screen.ViewRecoveryPhrase.revealFailed': "Couldn't show the recovery phrase. Try again.",

    'screen.WalletDetails.exitDemoFailed': "Couldn't exit demo mode.",
    'screen.WalletDetails.walletListUnavailable': "messaging.listWallets isn't available in this shell.",
    'screen.WalletDetails.walletNotFound': 'Wallet not found.',
    'screen.WalletDetails.freewalletLegacy': 'FreeWallet (Counterwallet legacy)',
    'screen.WalletDetails.showRecoveryPhrase': 'Show recovery phrase',
    'screen.WalletDetails.passphraseDisabled': 'Disabled',
    'screen.WalletDetails.passphraseStored': 'Stored',
    'screen.WalletDetails.passphraseNeeded': 'Needs its passphrase once. Lock the wallet; the unlock screen will ask for it.',
    'screen.WalletDetails.autoWipeImminent': 'auto-wipe imminent',
    'screen.WalletDetails.autoWipeHoursMinutes': 'auto-wipes in {hours}h {minutes}m',
    'screen.WalletDetails.autoWipeHours': 'auto-wipes in {hours}h',
    'screen.WalletDetails.autoWipeMinutes': 'auto-wipes in {minutes}m',
    'screen.WalletDetails.autoWipeUnderMinute': 'auto-wipes in under a minute',

    'screen.WalletPicker.switchFailed': "Couldn't switch wallets. Try again.",
};

addEnglish(messages);

export default messages;
