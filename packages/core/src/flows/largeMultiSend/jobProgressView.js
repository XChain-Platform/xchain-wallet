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
    const state = ['running', 'stopped', 'complete'].includes(status.state)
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

    const stoppedBatch = state === 'stopped'
        ? batches.find((batch) => batch?.state === 'stopped')
        : null;

    return {
        jobId: nonEmptyString(status.jobId) ? status.jobId : null,
        state,
        batchNumber,
        batchCount,
        done: state === 'complete',
        stopped: state === 'stopped' ? {
            batchNumber: stoppedBatch
                ? batchNumberFor(stoppedBatch, batchNumber)
                : batchNumber,
            reason: nonEmptyString(status.stoppedReason) ? status.stoppedReason : null,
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
