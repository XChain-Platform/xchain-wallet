// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    jobProgressView,
    resumeBannerJob,
} from '../../../../packages/core/src/flows/largeMultiSend/jobProgressView.js';

function deepFreeze(value) {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
}

function status(overrides = {}) {
    return deepFreeze({
        jobId: 'job-1',
        state: 'running',
        batchIndex: 0,
        batchCount: 1,
        batches: [{ index: 0, state: 'pending', txids: [] }],
        stoppedReason: null,
        ...overrides,
    });
}

describe('jobProgressView', () => {
    it('reads a running job at batch 2 of 3', () => {
        expect(jobProgressView(status({ batchIndex: 1, batchCount: 3 }))).toEqual({
            jobId: 'job-1',
            state: 'running',
            batchNumber: 2,
            batchCount: 3,
            done: false,
            stopped: null,
            txids: [],
        });
    });

    it('reads a complete job as done', () => {
        expect(jobProgressView(status({ state: 'complete' })).done).toBe(true);
    });

    it('uses the first stopped batch instead of the top-level batch index', () => {
        const view = jobProgressView(status({
            state: 'stopped',
            batchIndex: 1,
            batchCount: 4,
            stoppedReason: 'INPUTS_SPENT',
            batches: [
                { index: 0, state: 'confirmed', txids: [] },
                { index: 1, state: 'pending', txids: [] },
                { index: 2, state: 'stopped', txids: [] },
                { index: 3, state: 'stopped', txids: [] },
            ],
        }));

        expect(view.stopped).toEqual({ batchNumber: 3, reason: 'INPUTS_SPENT' });
        expect(view.batchNumber).toBe(2);
    });

    it('shows an indexer refusal in the stop banner and never as done', () => {
        const view = jobProgressView(status({
            state: 'failed',
            batchIndex: 1,
            batchCount: 3,
            failedReason: 'invalid: SEND (too many legs)',
            batches: [
                { index: 0, state: 'confirmed', txids: [] },
                { index: 1, state: 'failed', txids: [] },
                { index: 2, state: 'planned', txids: [] },
            ],
        }));

        expect(view.state).toBe('failed');
        expect(view.done).toBe(false);
        expect(view.stopped).toEqual({ batchNumber: 2, reason: 'invalid: SEND (too many legs)' });
    });

    it('shows a batch with no indexer verdict in the stop banner and never as done', () => {
        const reason = 'LARGE_MULTI_SEND_INDEXER_VERDICT_TIMEOUT: no indexer verdict 30 minutes after the carrier was mined';
        const view = jobProgressView(status({
            state: 'needs-attention',
            batchIndex: 0,
            batchCount: 2,
            attentionReason: reason,
            batches: [
                { index: 0, state: 'needs-attention', txids: [] },
                { index: 1, state: 'planned', txids: [] },
            ],
        }));

        expect(view.state).toBe('needs-attention');
        expect(view.done).toBe(false);
        expect(view.stopped).toEqual({ batchNumber: 1, reason });
    });

    it('falls back to the top-level batch number for an unmarked stop', () => {
        const view = jobProgressView(status({
            state: 'stopped',
            batchIndex: 1,
            batchCount: 3,
            batches: [{ index: 0, state: 'confirmed', txids: [] }],
        }));

        expect(view.stopped).toEqual({ batchNumber: 2, reason: null });
    });

    it('clamps a batch index past the last batch', () => {
        const view = jobProgressView(status({ batchIndex: 12, batchCount: 3 }));

        expect(view.batchNumber).toBe(3);
    });

    it('reads zero batches as batch 0 of 0 with no txids', () => {
        const view = jobProgressView(status({
            batchIndex: 4,
            batchCount: 0,
            batches: [],
        }));

        expect(view.batchNumber).toBe(0);
        expect(view.batchCount).toBe(0);
        expect(view.txids).toEqual([]);
    });

    it('numbers txids by batch and drops empty and repeated txids', () => {
        const view = jobProgressView(status({
            batchCount: 2,
            batches: [
                { index: 0, state: 'confirmed', txids: ['tx-a', '', 'tx-b'] },
                { index: 1, state: 'broadcast', txids: ['tx-b', 'tx-c'] },
            ],
        }));

        expect(view.txids).toEqual([
            { batchNumber: 1, txid: 'tx-a' },
            { batchNumber: 1, txid: 'tx-b' },
            { batchNumber: 2, txid: 'tx-c' },
        ]);
    });

    it('reads an unknown state as running', () => {
        const view = jobProgressView(status({ state: 'unknown' }));

        expect(view.state).toBe('running');
        expect(view.done).toBe(false);
        expect(view.stopped).toBeNull();
    });

    it.each([null, undefined, 3, 'status', []])('rejects non-object status %j', (value) => {
        expect(() => jobProgressView(value)).toThrow(TypeError);
        expect(() => jobProgressView(value)).toThrow(/jobProgressView/);
    });
});

describe('resumeBannerJob', () => {
    it('picks the first unfinished entry with a job id', () => {
        const jobs = deepFreeze([
            { jobId: 'complete-job', state: 'complete', batchIndex: 0, batchCount: 1 },
            { state: 'running', batchIndex: 0, batchCount: 1 },
            { jobId: 'resume-job', state: 'stopped', batchIndex: 1, batchCount: 3 },
            { jobId: 'later-job', state: 'running', batchIndex: 0, batchCount: 2 },
        ]);

        expect(resumeBannerJob(jobs)).toMatchObject({
            jobId: 'resume-job',
            state: 'stopped',
            batchNumber: 2,
            batchCount: 3,
        });
    });

    it('answers null when there is no resumable job', () => {
        expect(resumeBannerJob(deepFreeze([]))).toBeNull();
        expect(resumeBannerJob(deepFreeze([
            { jobId: 'complete-job', state: 'complete' },
        ]))).toBeNull();
        expect(resumeBannerJob(deepFreeze({ jobId: 'job-1', state: 'running' }))).toBeNull();
    });
});
