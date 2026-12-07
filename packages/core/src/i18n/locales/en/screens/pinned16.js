// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.AddressList.deleteFailed': "Couldn't delete that address. Try again.",
    'screen.AddressList.labelSaveFailed': "Couldn't save that label. Try again.",
    'screen.AddressList.loadFailed': "Couldn't load the addresses for this wallet. Try again.",
    'screen.AddressList.recoveryPhraseKeySafe': "Its key comes from your recovery phrase, so it isn't lost: Add address > Generate re-derives the lowest missing address before any new one.",
    'screen.AddressList.switchFailed': "Couldn't switch to that address. Try again.",
    'screen.CallbackForm.blockPending': "Callback isn't allowed until block {block}. The network is at {height}.",
    'screen.CallbackForm.incompleteConfiguration': "This token doesn't have a complete callback configuration.",
    'screen.CallbackForm.invalidSourceAddress': "The selected source address isn't valid for this network.",
    'screen.CallbackForm.partialPayoutUnverifiable': "The callback payout is at least {payout} {ticker}, and this wallet can't read every holder, so it can't confirm this address holds enough {ticker} to cover it.",
    'screen.CallbackForm.refreshFailed': "Couldn't refresh callback terms, block height, and payout. Try again.",
    'screen.DisplaySection.resetMessage': "This restores all balance display options and clears pinned tokens, hidden tokens, and saved list preferences. This can't be undone.",
    'screen.DisplaySection.saveFailed': "Couldn't save this display preference. Try again.",
    'screen.FeesSection.saveFailed': "Couldn't save this fee setting. Try again.",
    'screen.HardwareFirstRun.passwordMismatch': "Passwords don't match.",
    'screen.PairPartnerWallet.addRecoveryWalletFailed': "Couldn't add the recovery phrase as a wallet.",
    'screen.PairPartnerWallet.addWalletUnavailable': "Adding a wallet isn't available in this shell.",
    'screen.PairPartnerWallet.codeBuildFailed': "Couldn't build this wallet's pairing code.",
    'screen.PairPartnerWallet.pairingFailed': "The two wallets couldn't be paired.",
    'screen.PairPartnerWallet.pairingUnavailable': "Wallet pairing isn't available in this shell.",
};

addEnglish(messages);

export default messages;
