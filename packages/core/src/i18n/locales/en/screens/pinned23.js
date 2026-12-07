// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.pinned23.activeNetworkSwitchUnavailable': "Active network switching isn't available in this shell.",
    'screen.pinned23.claimsLoadFailed': "claimed rewards couldn't be loaded.",
    'screen.pinned23.cosignerShareUnavailable': "Sharing cosigner keys isn't available in this shell.",
    'screen.pinned23.dispenserSearchFailed': "Couldn't search for dispensers. Try again.",
    'screen.pinned23.historyLoadFailed': "Couldn't load history. Try again.",
    'screen.pinned23.invalidSwapActionId': "This swap has an invalid action ID and can't be changed.",
    'screen.pinned23.memoSeparators': "Memo can't contain \"|\" or \";\".",
    'screen.pinned23.multipartUnavailable': "Multi-part file publishing isn't available on this network yet. Nothing was sent.",
    'screen.pinned23.ownedTokensLoadFailed': "Couldn't load your owned tokens. Try again.",
    'screen.pinned23.predictionMarketsUnavailable': "Prediction markets aren't open on that network yet. Pick a token on another network.",
    'screen.pinned23.taprootMultisigUnavailable': "Sending from a {brand} multisig isn't available yet.",
    'screen.pinned23.transactionReasonMissing': "Couldn't send this transaction. The wallet did not record a specific reason.",
    'screen.pinned23.unexplainedRefusal': "{subject} would be refused for a reason the wallet couldn't explain.",
    'screen.pinned23.unsupportedAddress': "\"{address}\" isn't a valid supported address.",
    'screen.pinned23.walletImportFailed': "Couldn't import the wallet. Check the recovery phrase and try again.",
    'screen.pinned23.walletPasswordIncorrect': "The wallet password isn't right.",
};

addEnglish(messages);

export default messages;
