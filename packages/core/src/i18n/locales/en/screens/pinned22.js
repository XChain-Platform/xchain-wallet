// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.pinned22.addAccountUnavailable': "Adding accounts isn't available in this shell.",
    'screen.pinned22.allowedActionsHelp': "Choose which actions the agent may sign. The agent can never sign an action that isn't selected.",
    'screen.pinned22.copyUnavailable': "Copy isn't available here. Use Report a Problem to describe what happened.",
    'screen.pinned22.memoDelimiter': "Memo can't contain \"|\" or \";\".",
    'screen.pinned22.pickedFileReadFailed': "The picked file couldn't be read. Choose it again.",
    'screen.pinned22.platformTokenSearchFailed': "Couldn't search all platform tokens. Try again.",
    'screen.pinned22.predictionMarketsLoadFailed': "Couldn't load prediction markets. Try again.",
    'screen.pinned22.psbtRefusal': "This transaction spends from your wallet and carries XChain action data the wallet can't read. It won't sign what it can't show you. Turn on developer mode if you need to inspect and sign it anyway.",
    'screen.pinned22.queuedBroadcastFailed': "Couldn't send this transaction. It's still waiting to send. Try again.",
    'screen.pinned22.renameAccountUnavailable': "messaging.renameAccount isn't available in this shell.",
    'screen.pinned22.renameWalletUnavailable': "messaging.renameWallet isn't available in this shell.",
    'screen.pinned22.slowChain': "{chain} isn't responding. Its assets appear when it answers.",
    'screen.pinned22.subtokenBridgeUnavailable': "{tick} is a subtoken. Subtokens can't be bridged yet, so it can only move on {coin}.",
    'screen.pinned22.uploadEnded': "This upload has ended and can't be continued.",
    'screen.pinned22.walletLoadFailed': "Couldn't load your wallets. Try again.",
    'screen.pinned22.walletSwitchUnavailable': "Wallet switching isn't available here.",
};

addEnglish(messages);

export default messages;
