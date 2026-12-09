// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { addEnglish } from '../../../store.js';

const messages = {
    "screen.DisplaySection.resetSettings": "Reset settings",
    "screen.DisplaySection.resetTitle": "Reset display settings?",
    "screen.DuressPassphraseRow.currentPasswordIncorrect": "Current wallet password is incorrect.",
    "screen.DuressPassphraseRow.enterCurrentPassword": "Enter your current wallet password.",
    "screen.DuressPassphraseRow.mustDiffer": "Duress passphrase must differ from your wallet password.",
    "screen.DuressPassphraseRow.passphrasesDontMatch": "Passphrases don't match.",
    "screen.DuressPassphraseRow.pickPassphrase": "Pick a passphrase.",
    "screen.FeesSection.low": "Low",
    "screen.FeesSection.nonNegativeRate": "Enter a non-negative decimal fee rate.",
    "screen.KeyboardSection.allShortcutsReset": "All shortcuts reset to defaults.",
    "screen.KeyboardSection.bindingChanged": "{label} is now {binding}.",
    "screen.KeyboardSection.bindingConflict": "{binding} is already used by \"{label}\".",
    "screen.KeyboardSection.hideRequiresAppearance": "Requires “Show hide button on rows” in Appearance.",
    "screen.KeyboardSection.pinRequiresAppearance": "Requires “Show pin button on rows” in Appearance.",
    "screen.KeyboardSection.shortcutReset": "Shortcut reset to its default.",
    "screen.KeyboardSection.unusableBinding": "\"{binding}\" isn't a usable {kind} binding.",
    "screen.LanguageRegionSection.australianDollar": "Australian Dollar",
    "screen.LanguageRegionSection.brazilianReal": "Brazilian Real",
    "screen.LanguageRegionSection.britishPound": "British Pound",
    "screen.LanguageRegionSection.canadianDollar": "Canadian Dollar",
    "screen.LanguageRegionSection.chineseYuan": "Chinese Yuan",
    "screen.LanguageRegionSection.english": "English",
    "screen.LanguageRegionSection.euro": "Euro",
    "screen.LanguageRegionSection.indianRupee": "Indian Rupee",
    "screen.LanguageRegionSection.japaneseYen": "Japanese Yen",
    "screen.LanguageRegionSection.mexicanPeso": "Mexican Peso",
    "screen.LanguageRegionSection.southAfricanRand": "South African Rand",
    "screen.LanguageRegionSection.swissFranc": "Swiss Franc",
    "screen.LanguageRegionSection.usDollar": "US Dollar",
    "screen.NetworkEndpointsSection.changeEndpoint": "Change at least one endpoint before saving.",
    "screen.NetworkEndpointsSection.refreshFailed": "Refresh failed. {reason} The networks bundled with this wallet remain active.",
    "screen.NetworkEndpointsSection.registryHostUnreachable": "The registry host couldn't be reached.",
    "screen.NetworkEndpointsSection.registryNotRefreshed": "The registry couldn't be refreshed.",
    "screen.NetworkEndpointsSection.registryReason": "The registry couldn't be refreshed: {error}",
    "screen.NetworkEndpointsSection.registryRefreshFailed": "Couldn't refresh the network registry. Try again.",
    "screen.NetworkEndpointsSection.resetFailed": "Couldn't reset these endpoints. Try again.",
    "screen.NetworkEndpointsSection.saveFailed": "Couldn't save these endpoints. Try again.",
    "screen.NotificationsSection.allowedExtensionHint": "Allowed. XChain Wallet can show the alert categories you select below.",
    "screen.NotificationsSection.allowedHint": "Allowed. Use the categories below to choose which notifications you receive.",
    "screen.NotificationsSection.audioReadFailed": "Couldn't read this audio file.",
    "screen.NotificationsSection.chooseFileBeforePreview": "Choose a valid sound file before previewing.",
    "screen.NotificationsSection.chooseIcon": "Choose an icon.",
    "screen.NotificationsSection.chooseValidSoundFile": "Choose a valid sound file.",
    "screen.NotificationsSection.customSound": "Custom sound",
    "screen.NotificationsSection.customSoundFileHelp": "Choose a WAV, MP3, OGG, M4A or AAC audio file, up to 30 seconds.",
    "screen.NotificationsSection.customSoundsLoadFailed": "Couldn't load custom sounds.",
    "screen.NotificationsSection.deleteSound": "Delete {name}",
    "screen.NotificationsSection.duplicateName": "A sound with this name already exists.",
    "screen.NotificationsSection.enterName": "Enter a name.",
    "screen.NotificationsSection.nameTooLong": "Name must be 32 characters or fewer.",
    "screen.NotificationsSection.notEnabled": "Not enabled",
    "screen.NotificationsSection.optionalPermissionHint": "Optional. Allows XChain Wallet to show the transaction, payment, market, and governance alerts you select. You can revoke access here at any time.",
    "screen.NotificationsSection.permissionCheckFailed": "Couldn't check notification permission. Try again.",
    "screen.NotificationsSection.permissionRevokeFailed": "Couldn't revoke notification permission. Try again.",
    "screen.NotificationsSection.soundSaveFailed": "Couldn't save this sound.",
    "screen.ThisWalletSection.chooseDifferentPassword": "Choose a new password that differs from the current password.",
    "screen.ThisWalletSection.exportUnavailable": "Extended public key export isn't wired in this shell yet.",
    "screen.ThisWalletSection.newPasswordTooShort": "New password must be at least {minLength} characters.",
    "screen.ThisWalletSection.noValidExtendedKeys": "This wallet returned no valid extended public keys.",
    "screen.ThisWalletSection.passwordChanged": "Wallet password changed.",
    "screen.ThisWalletSection.passwordChangedBiometricOff": "Wallet password changed. Biometric unlock was turned off; turn it on again in Settings to use it with the new password.",
    "screen.ThisWalletSection.passwordChangeUnavailable": "Changing the password isn't available in this version of the app.",
    "screen.ThisWalletSection.readKeysFailed": "Couldn't read the extended public keys.",
    "screen.ThisWalletSection.removalUnavailable": "Wallet removal isn't wired in this shell yet.",
    "screen.ThisWalletSection.removeFailed": "Failed to remove wallet.",
    "screen.TickerIcon.token": "{ticker} token",
    "screen.TickerIcon.tokenOnChain": "{ticker} on {chain}",
    "screen.TickerIcon.unknownToken": "Unknown token",
};

addEnglish(messages);

export default messages;
