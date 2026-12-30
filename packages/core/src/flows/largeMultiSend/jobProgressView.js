// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

function nonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

function batchNumberFor(batch, fallback) {
    return Number.isInteger(batch?.index) ? batch.index + 1 : fallback;
}

function batchIsConfirmed(batch) {
    if (typeof batch?.mined === 'boolean') return batch.mined;
    return batch?.state === 'confirmed';
}

function peopleIn(batch) {
    return Number.isSafeInteger(batch?.peopleCount) && batch.peopleCount > 0
        ? batch.peopleCount
        : null;
}

// The reasons a runner stores on a halted batch, by what they mean to the
// person reading the banner. They are spelled out here, not imported from the
// runner, so the screen does not load its signing code. VERDICT_TIMEOUT and
// OVER_SEND_CAP are only in jobs saved by older versions.
const STOPPED_KINDS = new Map([
    ['evicted-input-spent', 'coinsSpent'],
    ['reconcile-stop', 'coinsSpent'],
    ['set-aside-coin-taken', 'coinTaken'],
    ['ended-by-owner', 'ended'],
    ['evicted-funding-missing', 'fundingMissing'],
    ['evicted-resend-limit', 'dropped'],
    ['evicted-input-unchecked', 'unchecked'],
    ['LARGE_MULTI_SEND_ACTION_MISMATCH', 'notSigned'],
    ['REVEAL_INPUTS_REFUSED', 'notSigned'],
]);
const INDEXER_STALLED = /^LARGE_MULTI_SEND_INDEXER_STALLED\b/;
const INDEXER_NO_VERDICT = /^LARGE_MULTI_SEND_INDEXER_(CAUGHT_UP_NO_VERDICT|VERDICT_TIMEOUT)\b/;
const OVER_SEND_CAP = /^LARGE_MULTI_SEND_BATCH_OVER_SEND_CAP\b/;
const PARTLY_REFUSED = /^\d+ of \d+ legs refused \(/;
const REFUSED = /^(invalid|refused)\b/i;

/**
 * What a halted batch's stored reason means, as a fixed set of names the
 * screen has copy for. A reason nobody listed gets an `unknown` name that
 * keeps what its state proves: a stopped batch may still go through, a failed
 * or held one may already have paid.
 *
 * @param {'stopped' | 'failed' | 'needs-attention'} state
 * @param {string | null} reason  the stored text, unchanged
 * @returns {string}
 */
export function stopKindOf(state, reason) {
    const text = nonEmptyString(reason) ? reason.trim() : '';
    if (state === 'needs-attention') {
        if (INDEXER_STALLED.test(text)) return 'delayed';
        return INDEXER_NO_VERDICT.test(text) ? 'unconfirmed' : 'unknownHeld';
    }
    if (state === 'failed') {
        if (PARTLY_REFUSED.test(text)) return 'partlyRefused';
        if (REFUSED.test(text)) return 'refused';
        return OVER_SEND_CAP.test(text) ? 'notSigned' : 'unknownFailed';
    }
    if (!text) return 'noReason';
    return STOPPED_KINDS.get(text) ?? 'unknownStopped';
}

export function jobProgressView(status) {
    if (status === null || typeof status !== 'object' || Array.isArray(status)) {
        throw new TypeError('jobProgressView: status must be an object');
    }

    const batches = Array.isArray(status.batches) ? status.batches : [];
    // Groups that still pay someone: other jobs made every payment of the rest.
    const paying = batches.filter((batch) => batch?.state !== 'skipped');
    const batchCount = Number.isSafeInteger(status.batchCount) && status.batchCount >= 0
        ? status.batchCount
        : batches.length;
    const firstUnconfirmed = batches.length === batchCount
        ? batches.findIndex((batch) => !batchIsConfirmed(batch))
        : -1;
    const requestedBatch = firstUnconfirmed >= 0
        ? batchNumberFor(batches[firstUnconfirmed], firstUnconfirmed + 1)
        : Number.isInteger(status.batchIndex) ? status.batchIndex + 1 : 1;
    const batchNumber = batchCount === 0
        ? 0
        : Math.min(batchCount, Math.max(1, requestedBatch));
    const state = ['running', 'stopped', 'failed', 'needs-attention', 'complete'].includes(status.state)
        ? status.state
        : 'running';
    const transactions = [];
    const listedTxids = new Set();
    const fundingTxids = [];
    const listedFundingTxids = new Set();
    const hasEveryRowCount = paying.length > 0 && paying.every((batch) => (
        Number.isSafeInteger(batch?.rowCount) && batch.rowCount > 0
    ));
    const payments = hasEveryRowCount
        ? paying.reduce((sum, batch) => sum + batch.rowCount, 0)
        : null;
    const hasGroupNumbers = Number.isSafeInteger(status.batchCount) && status.batchCount > 0
        && Number.isInteger(status.batchIndex) && status.batchIndex >= 0;

    batches.forEach((batch, index) => {
        const currentBatchNumber = batchNumberFor(batch, index + 1);
        if (nonEmptyString(batch?.fundingTxid) && !listedFundingTxids.has(batch.fundingTxid)) {
            listedFundingTxids.add(batch.fundingTxid);
            fundingTxids.push(batch.fundingTxid);
            transactions.push({
                key: `prepare:${batch.fundingTxid}`,
                kind: 'prepare',
                txid: batch.fundingTxid,
                state: batch?.fundingState === 'signed' ? 'maySent' : 'sent',
            });
        }
        const source = Array.isArray(batch?.txids) ? batch.txids : [];
        const hasStoredTxid = source.some(nonEmptyString);
        const sendTxids = [];
        for (const txid of source) {
            if (!nonEmptyString(txid) || listedTxids.has(txid)) continue;
            listedTxids.add(txid);
            sendTxids.push(txid);
        }
        const shown = hasStoredTxid ? sendTxids : [null];
        shown.forEach((txid, transactionIndex) => {
            if (txid === null) {
                transactions.push({
                    key: `send:${currentBatchNumber}:pending`,
                    kind: 'send',
                    batchNumber: currentBatchNumber,
                    people: peopleIn(batch),
                    transactionNumber: 1,
                    transactionCount: 1,
                    txid: null,
                    state: batch?.state === 'skipped' ? 'leftOut' : 'notSent',
                });
                return;
            }
            const mined = batchIsConfirmed(batch);
            let transactionState = batch?.state === 'skipped' ? 'leftOut' : mined
                ? 'confirmed'
                : batch?.state === 'signed' || batch?.missing === true ? 'maySent' : 'sent';
            if (!mined && batch?.commitConfirmed === true && transactionIndex === 0) {
                transactionState = 'confirmed';
            }
            if (batch?.state === 'failed' && transactionIndex === shown.length - 1) {
                transactionState = 'refused';
            } else if (
                (batch?.state === 'stopped' || batch?.state === 'needs-attention')
                && transactionIndex === shown.length - 1
            ) {
                transactionState = 'stopped';
            }
            transactions.push({
                key: `send:${currentBatchNumber}:${txid}`,
                kind: 'send',
                batchNumber: currentBatchNumber,
                people: peopleIn(batch),
                transactionNumber: transactionIndex + 1,
                transactionCount: shown.length,
                txid,
                state: transactionState,
            });
        });
    });

    for (const transaction of transactions) {
        if (transaction.kind !== 'prepare') continue;
        transaction.transactionNumber = fundingTxids.indexOf(transaction.txid) + 1;
        transaction.transactionCount = fundingTxids.length;
        const matching = batches.filter((batch) => batch?.fundingTxid === transaction.txid);
        transaction.state = matching.some((batch) => batch.state !== 'skipped' && batchIsConfirmed(batch))
            ? 'confirmed'
            : matching.some((batch) => batch?.fundingState === 'broadcast')
                ? 'sent'
                : matching.some((batch) => batch?.fundingState === 'signed')
                    ? 'maySent'
                    : 'sent';
    }

    // Nothing is left to send: every batch is in a block and only its payments
    // still need checking. A lone mined commit leaves its batch unconfirmed.
    const onlyChecks = state === 'running' && batches.length === batchCount && firstUnconfirmed < 0
        && transactions.length > 0 && transactions.every((entry) => (
            entry.state === 'confirmed' || entry.state === 'leftOut' || entry.kind === 'prepare'));

    // An indexer refusal, or a verdict that never came, ends the job like a
    // stop, so it shares the stop banner with its own reason.
    const halted = state === 'stopped' || state === 'failed' || state === 'needs-attention';
    const stoppedBatch = halted
        ? batches.find((batch) => batch?.state === state)
        : null;
    const reason = {
        failed: status.failedReason,
        'needs-attention': status.attentionReason,
    }[state] ?? status.stoppedReason;

    const stopKind = halted ? stopKindOf(state, reason) : null;
    const coinTaken = status.coinTaken === true || stopKind === 'coinTaken';
    const leftOut = Number.isSafeInteger(status.leftOut) && status.leftOut > 0 ? status.leftOut : 0;
    return {
        jobId: nonEmptyString(status.jobId) ? status.jobId : null,
        state,
        batchNumber,
        batchCount,
        hasGroupNumbers,
        payments,
        // Payments other jobs made, or may have made, that this one leaves out.
        leftOut,
        onlyLeftOut: leftOut > 0 && paying.length === 0,
        left: status.left ?? null,
        done: state === 'complete',
        onlyChecks,
        // Something is left to send, so its owner can still end the job.
        canEnd: state === 'running' && batches.some((batch) => (
            ['planned', 'signed', 'awaiting-reveal'].includes(batch?.state) || batch?.missing === true)),
        coinTaken,
        paidElsewhere: state === 'running' && !coinTaken ? status.paidElsewhere ?? null : null,
        stopped: halted ? {
            batchNumber: stoppedBatch
                ? batchNumberFor(stoppedBatch, batchNumber)
                : batchNumber,
            kind: stopKind,
            reason: nonEmptyString(reason) ? reason : null,
        } : null,
        transactions,
    };
}

export function resumeBannerJob(jobs) {
    if (!Array.isArray(jobs)) return null;
    const job = jobs.find((entry) => (
        entry !== null
        && typeof entry === 'object'
        && !Array.isArray(entry)
        && nonEmptyString(entry.jobId)
        && entry.state !== 'complete'
    ));
    return job ? { ...jobProgressView(job), running: job.running === true } : null;
}
