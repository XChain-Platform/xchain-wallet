// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.AppearanceSection.saveFailed': "Couldn't save appearance settings. Try again.",
    'screen.BetFeedDetail.ownerCannotBuy': "You run this market, so you can't buy a position in it. That rule exists because an oracle who could buy its own outcome would decide the result.",
    'screen.BetFeedDetail.pendingOracleBody': "The market oracle must publish the winning outcome before the refund window ends. Payouts settle automatically when the result is recorded; participants don't submit a claim.",
    'screen.BetFeedDetail.stakeHelp': "How much of this outcome to buy. The amount buys a share of the pot that every later purchase re-divides, and payouts round down. Once confirmed, a position can't be cancelled or moved to another outcome.",
    'screen.CreateOrderForm.createError': "Couldn't create the order. Check the details and try again.",
    'screen.CreateOrderForm.memoSeparatorsError': "Memo can't contain \"|\" or \";\".",
    'screen.KeyboardSection.resetAllFailed': "Couldn't reset shortcuts. Try again.",
    'screen.KeyboardSection.resetFailed': "Couldn't reset this shortcut. Try again.",
    'screen.KeyboardSection.saveFailed': "Couldn't save this shortcut. Try again.",
    'screen.ThisWalletSection.passwordChangedBiometricRetireFailed': "Wallet password changed, but biometric unlock couldn't be turned off. Turn it off in Settings, then turn it on again with the new password.",
    'screen.ThisWalletSection.passwordChangeFailed': "Couldn't change the wallet password.",
    'screen.ThisWalletSection.publicKeyExportFailed': "Couldn't export this wallet's extended public keys.",
    'screen.receive.qrCopyFailed': "Couldn't copy the QR code. Clipboard access is unavailable.",
    'screen.receive.qrCopyFallback': "Couldn't copy the QR code, so the payment link was copied instead.",
};

addEnglish(messages);

export default messages;
