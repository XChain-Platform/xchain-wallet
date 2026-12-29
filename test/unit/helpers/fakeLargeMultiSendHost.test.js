// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { createFakeLargeMultiSendHost } from '../../helpers/fakeLargeMultiSendHost.js';

function startRequest(walletId = 'wallet-a', rowCount = 250) {
    return {
        walletId,
        chainId: 'chain-a',
        from: 'source-a',
        rows: Array.from({ length: rowCount }, (_, index) => ({ to: `recipient-${index}` })),
        feeRate: 2,
    };
}

describe('fake large multi-send host', () => {
    it('plans default-sized batches and advances through completion', async () => {
        const host = createFakeLargeMultiSendHost();
        const { jobId } = await host.messaging.largeMultiSendStart(startRequest());

        expect(jobId).toBe('job-1');
        expect(await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId }))
            .toMatchObject({ state: 'running', batchIndex: 0, batchCount: 3 });

        host.advance(jobId);
        const running = await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId });
        expect(running).toMatchObject({ state: 'running', batchIndex: 1, batchCount: 3 });
        expect(running.batches[0]).toEqual({
            index: 0,
            state: 'confirmed',
            txids: ['fake-job-1-0'],
        });

        host.advance(jobId);
        host.advance(jobId);
        expect(await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId }))
            .toMatchObject({ state: 'complete', batchIndex: 2, batchCount: 3 });
        expect(await host.messaging.largeMultiSendList({ walletId: 'wallet-a' }))
            .toEqual({ jobs: [] });
    });

    it('stops, lists, and resumes a batch while recording the resume once', async () => {
        const host = createFakeLargeMultiSendHost();
        const { jobId } = await host.messaging.largeMultiSendStart(startRequest());
        host.advance(jobId);
        host.stop(jobId, 1, 'signer disconnected');

        const stopped = await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId });
        expect(stopped).toMatchObject({
            state: 'stopped',
            batchIndex: 1,
            stoppedReason: 'signer disconnected',
        });
        expect((await host.messaging.largeMultiSendList({ walletId: 'wallet-a' })).jobs)
            .toHaveLength(1);

        await expect(host.messaging.largeMultiSendResume({ walletId: 'wallet-a', jobId }))
            .resolves.toEqual({ jobId });
        expect(await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId }))
            .toMatchObject({ state: 'running', batchIndex: 1, stoppedReason: null });
        expect(host.calls.filter((call) => call.route === 'resume')).toEqual([{
            route: 'resume',
            request: { walletId: 'wallet-a', jobId },
        }]);
    });

    it('lists a seeded stopped job only for its wallet', async () => {
        const host = createFakeLargeMultiSendHost({
            jobs: [{
                jobId: 'seeded-job',
                walletId: 'wallet-a',
                batches: [{
                    state: 'stopped',
                    txids: ['seeded-txid'],
                    stoppedReason: 'approval needed',
                }],
            }],
        });

        expect(await host.messaging.largeMultiSendList({ walletId: 'wallet-a' })).toEqual({
            jobs: [{
                jobId: 'seeded-job',
                state: 'stopped',
                batchIndex: 0,
                batchCount: 1,
                batches: [{ index: 0, state: 'stopped', txids: ['seeded-txid'] }],
                stoppedReason: 'approval needed',
                failedReason: null,
                attentionReason: null,
            }],
        });
        expect(await host.messaging.largeMultiSendList({ walletId: 'wallet-b' }))
            .toEqual({ jobs: [] });
    });

    it('rejects unknown jobs and returns status copies', async () => {
        const host = createFakeLargeMultiSendHost();
        await expect(host.messaging.largeMultiSendStatus({
            walletId: 'wallet-a',
            jobId: 'missing-job',
        })).rejects.toThrow('no job "missing-job"');

        const { jobId } = await host.messaging.largeMultiSendStart(startRequest());
        const status = await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId });
        status.state = 'complete';
        status.batches[0].state = 'confirmed';
        status.batches[0].txids.push('caller-change');

        const unchanged = await host.messaging.largeMultiSendStatus({ walletId: 'wallet-a', jobId });
        expect(unchanged.state).toBe('running');
        expect(unchanged.batches).toHaveLength(3);
        expect(unchanged.batches[0]).toEqual({ index: 0, state: 'planned', txids: [] });
    });
});
