// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': "Row {row}: {action} isn't available on {chain}.",
    'screen.ParallelComposer.actionUnavailableInBuild': "Row {row}: {action} isn't available in this build.",
    'screen.ParallelComposer.backToComposer': 'Back to composer',
    'screen.ParallelComposer.batchStepUnavailableInBuild': "Row {row}: a BATCH step isn't available in this build.",
    'screen.ParallelComposer.noRollbackLabel': 'No rollback:',
    'screen.ParallelComposer.rawActionHelp': "The raw action this row sends. Each row is its own transaction, signed and broadcast one after another; the queue isn't atomic, so a later failure doesn't undo an earlier transaction.",
    'screen.ParallelComposer.resumePartWay': "Your earlier run stopped part-way. {sent} {sent, plural, one {row was} other {rows were}} already broadcast and won't be sent again. {unsent} {unsent, plural, one {row has} other {rows have}} not been sent yet.",
    'screen.ParallelComposer.rowTitle': 'Row {row}',
    'screen.SweepForm.invalidAddress': "This isn't a valid {chainName} address. Check it for typos.",
    'screen.SweepForm.memoInvalidCharacters': "Memo can't contain \"|\" or \";\".",
    'screen.SweepForm.recoverKeysFailed': "Couldn't recover unlock keys. Check your connection and try again.",
    'screen.SweepForm.sweepDetails': 'Sweep Details',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'This wallet is in signer mode, so Advanced action is unavailable. Use Sign transaction to sign an unsigned transaction from a watch-only wallet. The wallet mode is shown on Wallet Details.',
};

addEnglish(messages);

export default messages;
