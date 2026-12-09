// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.TokenAdminForm.bridgeSettingUnavailable': "This venue doesn't report the token's current bridge setting, so nothing below is pre-filled. Applying will set it to exactly what you choose here.",
    'screen.TokenAdminForm.callbackTokenFallback': 'the callback token',
    'screen.TokenAdminForm.callbackWholeNumberUntilConfirmed': 'Callback amount must be a whole number until the wallet confirms whether {token} supports decimals.',
    'screen.TokenAdminForm.descriptionPermanentlyLocked': "Description is permanently locked for {tick} and can't be updated.",
    'screen.TokenAdminForm.enterNewDescription': 'Enter the new description.',
    'screen.TokenAdminForm.enterNewOwnerAddress': 'Enter the new owner address.',
    'screen.TokenAdminForm.invalidBridgeSetting': "The current setting names {chains}, a spelling the network doesn't accept, so it opens no network. {remedy}",
    'screen.TokenAdminForm.invalidBridgeSettingCorrect': 'Choose the networks you mean and apply to correct it.',
    'screen.TokenAdminForm.invalidBridgeSettingFrozen': "The settings are frozen, so it can't be corrected.",
    'screen.TokenAdminForm.invalidNewSupplyDestination': "New supply destination isn't valid for {network}.",
    'screen.TokenAdminForm.invalidOwnerAddress': "This isn't a valid {chainName} address. Check it for typos.",
    'screen.TokenAdminForm.typeLockPermanent': 'Type LOCK to confirm the permanent lock.',
};

addEnglish(messages);

export default messages;
