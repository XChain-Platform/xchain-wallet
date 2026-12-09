// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.pinned21.actionText.controlCharacters': "{label} can't contain control characters.",
    'screen.pinned21.actionText.directionControls': "{label} can't contain text-direction control characters.",
    'screen.pinned21.actionText.zeroWidth': "{label} can't contain zero-width characters.",
    'screen.pinned21.linkForm.selfLink': "Can't link an action to itself.",
    'screen.pinned21.linkForm.verifyAction1': "Couldn't verify Action 1. Check the number and try again.",
    'screen.pinned21.migrate.secondWalletUnsupported': "Adding a second wallet isn't supported in this version of the app.",
    'screen.pinned21.migrate.wordMismatch': "Word {position} doesn't match your recovery phrase.",
    'screen.pinned21.order.notOwned': "This order was placed by an address that isn't in this wallet, so this wallet can't change it.",
    'screen.pinned21.submit.notOnBitcoin': "{action} version {version} can't be sent from a Bitcoin address. Send it from an address on another network, or remove that action.",
    'screen.pinned21.submit.signedNotBroadcast': "Your transaction is signed but couldn't reach the network. It's waiting in the queued-transactions banner and only goes out when you broadcast it from there; the wallet reminds you when the network is back. Don't submit this again.",
    'screen.pinned21.submit.signedNotBroadcastUnsaved': "Your signed transaction couldn't be saved to the queue. It's held only in this window and will be lost if the window closes. Broadcast it now from the queued-transactions banner, or copy the signed bytes first.",
    'screen.pinned21.swap.notOwned': "This swap was placed by an address that isn't in this wallet, so this wallet can't change it.",
    'screen.pinned21.wipe.appFailure': "Couldn't clear the wallet data this app stores on your computer: {reason}",
    'screen.pinned21.wipe.appNoReason': 'the app did not say why',
    'screen.pinned21.wipe.browser': "Couldn't clear the wallet data this browser stores: {reason}",
    'screen.pinned21.wipe.browserNoReason': 'the browser did not say why',
};

addEnglish(messages);

export default messages;
