// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.ListPickerScreen.loadFailed': 'Couldn’t load lists. Check your connection and try again.',
    'screen.MarketView.book': 'Book',
    'screen.MarketView.trades': 'Trades',
    'screen.PsbtIntentPanel.sendSummary': 'Send {amount} {ticker} to {to}.',
    'screen.SafetySection.fifteenMinutes': '15 minutes',
    'screen.SafetySection.fourHours': '4 hours',
    'screen.SafetySection.thirtyMinutes': '30 minutes',
    'screen.alertSeverity.critical': 'Critical',
    'screen.alertSeverity.info': 'Info',
    'screen.alertSeverity.warning': 'Warning',
    'screen.useAutoLockPolicy.signingDeferred': 'Auto-lock is waiting for the current signing request to finish.',
};

addEnglish(messages);

export default messages;
