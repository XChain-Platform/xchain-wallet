// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.CreatePollForm.addressHelp': 'The address that creates and pays for this poll. It must hold some of the governance token.',
    'screen.CreatePollForm.contractHelp': "The contract's number, shown on its explorer page. When the poll finishes, the network calls this contract with the result; leave it blank to keep the poll advisory.",
    'screen.CreatePollForm.escrowToFundCall': 'Escrow to fund the call',
    'screen.CreatePollForm.extraArguments': 'Extra arguments',
    'screen.CreatePollForm.optionHelp': "A choice voters can select. Option labels can't contain commas.",
    'screen.CreatePollForm.optionNumber': 'Option {number}',
    'screen.CreatePollForm.removeOptionNumber': 'Remove option {number}',
    'screen.SignApproval.coSignActionUnreadable': "The action in this co-sign request couldn't be read.",
    'screen.SignApproval.coSignActionUnreadableBecause': "The action in this co-sign request couldn't be read because {reason}.",
    'screen.SignApproval.coSignUnreadable': "This co-sign request couldn't be read.",
    'screen.SignApproval.coinPaymentUnexplainedOutput': "This coin payment contains an output the wallet can't explain safely.",
    'screen.SignApproval.noChainForTransaction': "No chain specified. Can't decode this transaction.",
    'screen.SignApproval.signingAccountUnavailable': "The requested signing account isn't available in this wallet.",
    'screen.SignApproval.transactionUnreadable': "This transaction couldn't be read.",
    'screen.SignApproval.unreadableReason.malformed': 'the action data is malformed',
    'screen.SignApproval.unreadableReason.unknownType': "the action is a type or version this wallet doesn't recognize",
    'screen.SignApproval.unreadableReason.unsupportedForm': "the action is written in a form this wallet can't read yet",
    'screen.SignApproval.xchainActionUnreadable': "The XChain action inside this transaction couldn't be read.",
    'screen.SignApproval.xchainActionUnreadableBecause': "The XChain action inside this transaction couldn't be read because {reason}.",
};

addEnglish(messages);

export default messages;
