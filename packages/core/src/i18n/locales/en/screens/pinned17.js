// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.BatchComposerForm.batchBroadcast': 'Batch broadcast',
    'screen.CoinpayForm.expiredDoNotPay': "Expired, don't pay",
    'screen.CoinpayForm.expiryLossWarning': "This payment must confirm before the payment deadline. If it confirms after the deadline, the coin is still sent but you don't receive the tokens.",
    'screen.CoinpayForm.invalidPayingAddressError': "The paying address isn't valid for this network. Return to Payments due and refresh.",
    'screen.CoinpayForm.unrecognizedNetworkError': "This payment uses a network the wallet doesn't recognize. Return to Payments due and refresh.",
    'screen.DelegateVoteForm.addressNotInWalletError': "This address isn't in this wallet on this network.",
    'screen.DelegateVoteForm.delegateToHelp': "The holder who will cast your weight on polls you don't vote on directly.",
    'screen.DelegateVoteForm.invalidDelegateAddressError': "Delegate-to address isn't valid for {network}.",
    'screen.DelegateVoteForm.invalidMemoCharactersError': "Memo can't contain | or ; characters.",
    'screen.DelegateVoteForm.invalidSourceAddressError': "The selected source address isn't valid for this network.",
};

addEnglish(messages);

export default messages;
