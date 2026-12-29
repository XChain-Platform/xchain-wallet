// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

function copy(value) {
    return structuredClone(value);
}

function statusOf(job) {
    const batches = job.batches.map((batch) => ({
        index: batch.index,
        state: batch.state,
        txids: [...batch.txids],
    }));
    const stopped = job.batches.find((batch) => batch.state === 'stopped');
    const failed = job.batches.find((batch) => batch.state === 'failed');
    const attention = job.batches.find((batch) => batch.state === 'needs-attention');
    const firstPending = job.batches.find((batch) => (
        batch.state !== 'broadcast' && batch.state !== 'confirmed'
    ));
    const complete = job.batches.every((batch) => batch.state === 'confirmed');
    let state = complete ? 'complete' : 'running';
    if (attention) state = 'needs-attention';
    if (stopped) state = 'stopped';
    if (failed) state = 'failed';
    return {
        state,
        batchIndex: (firstPending ?? job.batches.at(-1))?.index ?? 0,
        batchCount: job.batches.length,
        batches,
        stoppedReason: stopped?.stoppedReason ?? null,
        failedReason: failed?.failedReason ?? null,
        attentionReason: attention?.attentionReason ?? null,
    };
}

function normalizedJob(job) {
    return {
        jobId: job.jobId,
        walletId: job.walletId,
        batches: job.batches.map((batch, index) => ({
            index,
            state: batch.state,
            txids: [...(batch.txids ?? [])],
            stoppedReason: batch.stoppedReason ?? null,
        })),
    };
}

export function createFakeLargeMultiSendHost({ batchSize = 100, jobs = [] } = {}) {
    const calls = [];
    const heldJobs = jobs.map(normalizedJob);
    let nextJobNumber = 1;

    function record(route, request) {
        calls.push({ route, request: copy(request) });
    }

    function findJob(jobId, walletId) {
        return heldJobs.find((job) => (
            job.jobId === jobId && (walletId === undefined || job.walletId === walletId)
        ));
    }

    function requireJob(jobId, walletId) {
        const job = findJob(jobId, walletId);
        if (!job) throw new Error(`fake large multi-send host: no job "${jobId}"`);
        return job;
    }

    function allocateJobId() {
        while (findJob(`job-${nextJobNumber}`)) nextJobNumber += 1;
        const jobId = `job-${nextJobNumber}`;
        nextJobNumber += 1;
        return jobId;
    }

    const messaging = {
        async largeMultiSendStart(request) {
            record('start', request);
            const { walletId, rows } = request;
            const jobId = allocateJobId();
            const batchCount = Math.ceil(rows.length / batchSize);
            heldJobs.push({
                jobId,
                walletId,
                batches: Array.from({ length: batchCount }, (_, index) => ({
                    index,
                    state: 'planned',
                    txids: [],
                    stoppedReason: null,
                })),
            });
            return { jobId };
        },

        async largeMultiSendStatus(request) {
            record('status', request);
            return statusOf(requireJob(request.jobId, request.walletId));
        },

        async largeMultiSendResume(request) {
            record('resume', request);
            const job = requireJob(request.jobId, request.walletId);
            const stopped = job.batches.find((batch) => batch.state === 'stopped');
            if (stopped) {
                stopped.state = 'planned';
                stopped.stoppedReason = null;
            }
            return { jobId: job.jobId };
        },

        async largeMultiSendList(request) {
            record('list', request);
            return {
                jobs: heldJobs
                    .filter((job) => job.walletId === request.walletId)
                    .map((job) => ({ jobId: job.jobId, ...statusOf(job) }))
                    .filter((job) => job.state !== 'complete'),
            };
        },
    };

    function advance(jobId) {
        const job = requireJob(jobId);
        const batch = job.batches.find((candidate) => candidate.state === 'planned');
        if (!batch) return;
        batch.state = 'confirmed';
        batch.txids = [`fake-${jobId}-${batch.index}`];
    }

    function stop(jobId, index, reason) {
        const job = requireJob(jobId);
        const batch = job.batches.find((candidate) => candidate.index === index);
        if (!batch) throw new Error(`fake large multi-send host: no batch "${index}"`);
        batch.state = 'stopped';
        batch.stoppedReason = reason;
    }

    return { messaging, calls, advance, stop };
}
