// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.LargeMultiSend.availableAmount': 'Available: {amount} {tick}',
    'screen.LargeMultiSend.batchNumber': 'Batch {batch}',
    'screen.LargeMultiSend.chooseCsv': 'Choose a CSV File',
    'screen.LargeMultiSend.chooseCsvHelp': 'Use a two-column address,amount CSV with one recipient per row.',
    'screen.LargeMultiSend.confirmMessage': 'Send {rows} rows to {recipients} recipients in about {transactions} transactions?',
    'screen.LargeMultiSend.confirmSend': 'Confirm Send',
    'screen.LargeMultiSend.confirmTitle': 'Confirm Large Send',
    'screen.LargeMultiSend.doneMessage': 'Every batch is done.',
    'screen.LargeMultiSend.duplicateGroups': 'Duplicate groups',
    'screen.LargeMultiSend.error.load': "Couldn't load the sending address and balances. Try again.",
    'screen.LargeMultiSend.error.request': "Couldn't complete this large send. Try again.",
    'screen.LargeMultiSend.feeRate': 'Fee rate',
    'screen.LargeMultiSend.feeRateHelp': 'This fee rate, in satoshis per virtual byte, applies to every batch.',
    'screen.LargeMultiSend.fileHint': 'Use address,amount for the selected token or address,token,amount for mixed tokens.',
    'screen.LargeMultiSend.fileInput': 'Large send CSV file',
    'screen.LargeMultiSend.invalidRows': 'Invalid rows',
    'screen.LargeMultiSend.line': 'Line',
    'screen.LargeMultiSend.mergeDuplicates': 'Merge Duplicates',
    'screen.LargeMultiSend.networkFee': 'Estimated network fee',
    'screen.LargeMultiSend.noStoppedReason': 'The wallet didn’t receive a reason.',
    'screen.LargeMultiSend.openJob': 'Open Job',
    'screen.LargeMultiSend.paletteSubtitle': 'Send a CSV list in resumable batches',
    'screen.LargeMultiSend.pageCount': 'Page {page} of {count}',
    'screen.LargeMultiSend.pages': 'Recipient pages',
    'screen.LargeMultiSend.previous': 'Previous',
    'screen.LargeMultiSend.problem': 'Problem',
    'screen.LargeMultiSend.progressMessage': 'Sending batch {batch} of {count}.',
    'screen.LargeMultiSend.resumeMessage': 'An unfinished large send is at batch {batch} of {count}.',
    'screen.LargeMultiSend.resumeTitle': 'Large Send Waiting',
    'screen.LargeMultiSend.reviewTable': 'Recipients in this file',
    'screen.LargeMultiSend.reviewTitle': 'Review Large Send',
    'screen.LargeMultiSend.stoppedMessage': 'Batch {batch} stopped: {reason}',
    'screen.LargeMultiSend.stoppedTitle': 'Large Send Stopped',
    'screen.LargeMultiSend.title': 'Large Send',
    'screen.LargeMultiSend.tokenForFile': 'Token for a two-column file',
    'screen.LargeMultiSend.tokenForFileHelp': 'This token is sent to every row in the file.',
    'screen.LargeMultiSend.totalAgainstBalance': '{total} of {balance} available',
    'screen.LargeMultiSend.transactionCount': 'Estimated transactions',
    'screen.LargeMultiSend.uploadIntro': 'Pick the token used by a two-column file, then choose or drop the CSV.',
    'screen.LargeMultiSend.validRows': 'Valid rows',
};

addEnglish(messages);

export default messages;
