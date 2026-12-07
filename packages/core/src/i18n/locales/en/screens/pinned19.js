// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.HwFirmwareBanner.doNotSignRecommendedFirmware': "Don't sign yet. Install version {recommended} or newer with the vendor update tool, then reconnect and unlock the device.",
    'screen.CreateWallet.passwordsDoNotMatch': "Passwords don't match.",
    'screen.CreateWallet.verificationCouldNotStart': "Recovery phrase verification couldn't start. Go back and try again.",
    'screen.CreateWallet.wordDoesNotMatch': "Word {position} doesn't match your written copy.",
    'screen.OracleConsole.olderMarketsLoadError': "Some older markets couldn't be loaded. The available markets are shown below.",
    'screen.OracleConsole.refreshMarketsError': "Couldn't refresh your markets. The last known markets are still shown.",
    'screen.OracleConsole.loadMarketsError': "Couldn't load your markets. Check your connection and try again.",
    'screen.OrderActionPanel.orderNotOpenError': "This order isn't open. Refresh My orders and try again.",
    'screen.OrderActionPanel.cancelOrderError': "Couldn't cancel the order. Try again.",
    'screen.OrderActionPanel.editOrderError': "Couldn't edit the order. Try again.",
    'screen.SignMessageForm.signingUnavailable': "Message signing isn't available in this app.",
    'screen.SignMessageForm.watchOnlyCannotSign': "This watch-only wallet can't sign messages. Open the message on your offline signer to sign it.",
    'screen.VerifySignatureForm.verificationUnavailable': "Signature verification isn't available in this app.",
};

addEnglish(messages);

export default messages;
