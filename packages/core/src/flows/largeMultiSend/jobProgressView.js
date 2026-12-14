// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

function nonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

function batchNumberFor(batch, fallback) {
    return Number.isInteger(batch?.index) ? batch.index + 1 : fallback;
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
