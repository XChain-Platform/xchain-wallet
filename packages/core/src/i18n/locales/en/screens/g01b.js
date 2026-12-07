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
    'screen.AdvancedSection.unknownTransaction': 'Unknown transaction',
    'screen.GiveGetQuick.amountWithTicker': '{label} ({tick})',
    'screen.GiveGetQuick.asset': '{label}: {tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}: {tick} on {chain}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}: {placeholder}',
    'screen.GiveGetQuick.edit': 'Edit',
    'screen.GiveGetQuick.editSummary': '{editLabel} {title}: {summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel} {title}:',
    'screen.HardwareFirstRun.createWalletFailed': "Couldn't create the wallet. Try again.",
    'screen.HardwareFirstRun.hardwareWalletUnavailable': "This app can't create a hardware wallet here.",
    'screen.HardwareFirstRun.passwordHelp': 'Your password opens this app on this device. Your keys stay on your hardware wallet, so if you forget the password you can connect it again. At least {minLength} characters.',
    'screen.HardwareFirstRun.setPassword': 'Set Password',
    'screen.HwFirmwareBanner.checkInstalledVersion': 'Check the installed version in the vendor app before signing. Reconnect and unlock the device after any update.',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': "Don't sign yet. Install the latest firmware with the vendor update tool, then reconnect and unlock the device.",
    'screen.HwFirmwareBanner.firmwareStatusUnknown': 'Firmware status unknown',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': 'Firmware update recommended',
    'screen.HwFirmwareBanner.installLatestFirmware': 'Install the latest firmware with the vendor update tool, then reconnect and unlock the device.',
    'screen.HwFirmwareBanner.installRecommendedVersion': 'Install version {recommended} or newer with the vendor update tool, then reconnect and unlock the device.',
    'screen.HwFirmwareBanner.unsupportedFirmware': 'Unsupported firmware',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': 'Update firmware before signing',
    'screen.HwSignBlock.connectionAdvice': 'Check its connection, unlock it, and try again.',
    'screen.HwSignBlock.deviceLocked': 'Device is locked. Unlock it and try again.',
    'screen.HwSignBlock.deviceNotDetected': 'Device not detected. Check its connection, unlock it, and try again.',
    'screen.HwSignBlock.deviceNotDetectedDetail': 'Device not detected. {detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': 'Open the correct app on your Ledger and try again.',
    'screen.HwSignBlock.openLedgerApp': 'Open the {app} app on your Ledger and try again.',
    'screen.HwSignBlock.reachDevice': "Couldn't reach device.",
    'screen.HwSignBlock.reachDeviceAdvice': 'Check the connection and try again.',
    'screen.HwSignBlock.reachDeviceDetail': "Couldn't reach device. {detail}",
    'screen.HwSignBlock.ready': 'Ready. 1. Select the sign button below. 2. Review every detail on your device. 3. Approve on the device only if everything matches. To cancel, reject on the device; nothing will be signed.',
    'screen.HwSignBlock.signingCancelled': 'Signing was cancelled on your device. Nothing was signed. Review the details and try again when you are ready.',
    'screen.HwSignBlock.trezorLocked': 'Device is locked. Enter your PIN on the Trezor.',
    'screen.HwSignBlock.unsupportedNetwork': "This device can't sign on {network}. Use an address from a software wallet instead.",
    'screen.HwSignBlock.unsupportedUnknownNetwork': "This device can't sign on this network. Use an address from a software wallet instead.",
    'screen.LearnNote.actionBody': "Check the amounts and addresses before approving on the network because a broadcast transaction can't be recalled.",
    'screen.LearnNote.actionNetworkBody': "Check the amounts and addresses before approving on the {chainLabel} network because a broadcast transaction can't be recalled.",
    'screen.LearnNote.dismissLearnNote': 'Dismiss learn note',
    'screen.LearnNote.learnMore': 'Learn more',
    'screen.LearnNote.messageBody': 'Only sign text you understand because its signature proves your approval without moving coins or paying a fee.',
    'screen.LearnNote.psbtBody': 'Check every input and output before approving because another app, not your wallet, built this transaction.',
    'screen.MarketLifecycleTimeline.edited': 'Edited',
    'screen.MarketLifecycleTimeline.filledMatched': 'Filled / matched',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': 'Failed to load timeline.',
    'screen.MarketLifecycleTimeline.timelineUnavailable': 'Timeline is unavailable.',
    'screen.MultipartUploadPanel.allPartsUploaded': 'All {totalParts} parts uploaded. Waiting for the file to finish assembling.',
    'screen.MultipartUploadPanel.paidTransactions': '{count} {count, plural, one {transaction} other {transactions}} already paid',
    'screen.MultipartUploadPanel.uploadingPart': 'Uploading part {currentPart} of {totalParts}',
    'screen.MultipartUploadPanel.waitingForFileAssembly': 'Waiting for file assembly',
};

addEnglish(messages);

export default messages;
