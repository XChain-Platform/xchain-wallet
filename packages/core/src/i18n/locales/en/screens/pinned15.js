// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'The network accepted this transaction but did NOT confirm every command in it ({accepted} of {total} confirmed). The rest carry no network approval.',
    'screen.PreflightPanel.networkVerdictUnavailable': "A network verdict was not reached, so only local checks ran. This isn't a network approval.",
    'screen.PreflightPanel.commandUnjudged': "The network did not judge this command, so only local checks cover it. This isn't a network approval of it.",
    'screen.PreflightPanel.oracleFeesUnverified': "This batch owes oracle usage fees the pre-flight can't check are covered. Confirm the amounts below before signing.",
    'screen.issueTokenForm.initialMintExceedsSupply': "Initial mint can't be more than the max supply.",
    'screen.issueTokenForm.maxMintAddressBelowTransaction': "Max mint per address can't be less than max mint per transaction.",
    'screen.issueTokenForm.invalidOwnershipAddress': "Transfer ownership address isn't valid for the active network.",
    'screen.issueTokenForm.invalidInitialMintDestination': "Initial mint destination isn't valid for the active network.",
    'screen.issueTokenForm.parentOwnershipUnconfirmed': "{parent} couldn't be confirmed as a token this wallet owns. Check the ticker and your connection, then try again.",
    'screen.issueTokenForm.parentNotOwned': "This wallet doesn't own {parent}. A subtoken can only be created by the owner of its parent.",
    'screen.BridgeMoveForm.loadAddressesError': "Couldn't load your addresses. Try again.",
    'screen.BridgeMoveForm.destinationUnsupported': "This token can't move to the selected destination network.",
    'screen.BridgeMoveForm.sourceBalanceError': "You hold {balance} {token} at the source address. A bridge move can't be partly funded: reduce the amount or move a different token.",
    'screen.BridgeMoveForm.noRequiredDestinationAddress': "You have no address on the required destination network in this wallet yet. Use Receive to create one first: this bridged copy can only move back to its origin network, and the release can't be redirected once it applies.",
    'screen.BridgeMoveForm.noOtherNetworkAddress': "You have no address on another network yet. Use Receive to create one first: a bridge transfer credits an address you control, and the credit can't be redirected once it applies.",
    'screen.BridgeMoveForm.destinationNetworkHelp': "The network that receives the token. It's credited to the Receive at address below, which you control, and the credit can't be redirected once it applies.",
    'screen.MessagingInbox.partialLoadWarningOne': "Messages couldn't be loaded from {count} address because the network service did not answer. Try again.",
    'screen.MessagingInbox.partialLoadWarningMany': "Messages couldn't be loaded from {count} addresses because the network service did not answer. Try again.",
    'screen.MessagingInbox.searchMessages': 'Search messages',
    'screen.MessagingInbox.replyInputLabel': 'Reply, press Enter to send',
    'screen.MessagingInbox.decryptionFailed': "🔒 This encrypted message couldn't be decrypted. It may be damaged or addressed to another key.",
};

addEnglish(messages);

export default messages;
