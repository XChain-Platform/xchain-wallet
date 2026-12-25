// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

function nonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

function batchNumberFor(batch, fallback) {
    return Number.isInteger(batch?.index) ? batch.index + 1 : fallback;
}

// The reasons a runner stores on a halted batch, by what they mean to the
// person reading the banner. They are spelled out here, not imported from the
// runner, so the screen does not load its signing code. VERDICT_TIMEOUT and
// OVER_SEND_CAP are only in jobs saved by older versions.
const STOPPED_KINDS = new Map([
    ['evicted-input-spent', 'coinsSpent'],
    ['funding-input-conflict', 'coinsSpent'],
    ['reconcile-stop', 'coinsSpent'],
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
    const batchCount = Number.isSafeInteger(status.batchCount) && status.batchCount >= 0
        ? status.batchCount
        : batches.length;
    const requestedBatch = Number.isInteger(status.batchIndex) ? status.batchIndex + 1 : 1;
    const batchNumber = batchCount === 0
        ? 0
        : Math.min(batchCount, Math.max(1, requestedBatch));
    const state = ['running', 'stopped', 'failed', 'needs-attention', 'complete'].includes(status.state)
        ? status.state
        : 'running';
    const txids = [];
    const listedTxids = new Set();

    batches.forEach((batch, index) => {
        const source = Array.isArray(batch?.txids) ? batch.txids : [];
        source.forEach((txid) => {
            if (!nonEmptyString(txid) || listedTxids.has(txid)) return;
            listedTxids.add(txid);
            txids.push({
                batchNumber: batchNumberFor(batch, index + 1),
                txid,
            });
        });
    });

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

    return {
        jobId: nonEmptyString(status.jobId) ? status.jobId : null,
        state,
        batchNumber,
        batchCount,
        done: state === 'complete',
        stopped: halted ? {
            batchNumber: stoppedBatch
                ? batchNumberFor(stoppedBatch, batchNumber)
                : batchNumber,
            kind: stopKindOf(state, reason),
            reason: nonEmptyString(reason) ? reason : null,
        } : null,
        txids,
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
    return job ? jobProgressView(job) : null;
}
