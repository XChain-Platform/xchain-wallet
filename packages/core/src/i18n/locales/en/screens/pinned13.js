// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.BiometricRow.checkFailed': "Couldn't check biometric unlock on this device.",
    'screen.BiometricRow.disableFailed': "Biometric unlock couldn't be disabled.",
    'screen.BroadcastForm.messageHelp': "Plain text recorded on-chain with this transaction. Anyone can read it, and it can't be edited or removed later.",
    'screen.DuressPassphraseRow.saveFailed': "Couldn't save the duress passphrase.",
    'screen.NotificationsSection.permissionRequestFailed': "Couldn't request notification permission. Check this app in your browser or system settings.",
    'screen.NotificationsSection.updateFailed': "Couldn't update {title}. Try again.",
    'screen.SellOwnershipForm.addressLoadFailed': "Couldn't load your addresses. Check your connection and try again.",
    'screen.SellOwnershipForm.memoSeparatorError': "Memo can't contain \"|\" or \";\".",
};

addEnglish(messages);

export default messages;
