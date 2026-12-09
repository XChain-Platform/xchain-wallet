// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.SleepForm.loading': 'Loading…',
    'screen.SleepForm.broadcastTitle': '{titleNoun} broadcast',
    'screen.issueAdvancedFields.callbackHint': 'No one can ever run a callback on this token again, and its block, token and amount never change.',
    'screen.issueAdvancedFields.descriptionHint': 'Description can never change.',
    'screen.issueAdvancedFields.maxMintHint': 'That limit never changes.',
    'screen.issueAdvancedFields.maxSupplyHint': 'No one can raise the supply cap.',
    'screen.issueAdvancedFields.mintingHint': 'Blocks the public MINT.',
    'screen.issueAdvancedFields.mintSupplyHint': "Blocks the owner's MINT_SUPPLY through ISSUE.",
    'screen.issueAdvancedFields.pauseHint': 'The token can never be paused.',
};

addEnglish(messages);

export default messages;
