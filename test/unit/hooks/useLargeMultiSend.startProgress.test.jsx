// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLargeMultiSend } from '../../../packages/core/src/shared/hooks/useLargeMultiSend.js';
import { isAutoLockHeld } from '../../../packages/core/src/shared/hooks/autoLockGuard.js';

const mocked = vi.hoisted(() => ({ messaging: undefined }));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: mocked.messaging }),
}));

const input = {
    chainId: 'dogecoin-regtest',
    from: 'source-address',
    rows: [{ address: 'recipient-address', tick: 'DANK', amount: '1' }],
    feeRate: 2,
};

function running(batchIndex) {
    return { state: 'running', batchIndex, batchCount: 3 };
}

let settleStart;

beforeEach(() => {
    vi.useFakeTimers();
    mocked.messaging = {
        largeMultiSendStart: vi.fn(() => new Promise((resolve, reject) => {
            settleStart = { resolve, reject };
        })),
        largeMultiSendStatus: vi.fn(),
        largeMultiSendResume: vi.fn(),
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
    };
});

afterEach(() => {
    mocked.messaging = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
});

async function tick(ms = 1000) {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function startHeld(request = { ...input, jobId: 'job-a' }) {
    const view = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
    await act(async () => {});
    let started;
    await act(async () => { started = view.result.current.start(request); });
    return { ...view, started };
}

describe('useLargeMultiSend while a start is open', () => {
    it('publishes each batch before the start answers, holding auto-lock and starting once', async () => {
        const { result, started } = await startHeld();
        await tick();
        expect(result.current.job).toBeNull();

        mocked.messaging.largeMultiSendList.mockResolvedValue({
            jobs: [
                { jobId: 'job-other', chainId: input.chainId, ...running(2) },
                { jobId: 'job-a', chainId: input.chainId, ...running(0) },
            ],
        });
        await tick();
        expect(result.current.job).toEqual({ jobId: 'job-a', chainId: input.chainId, ...running(0) });

        mocked.messaging.largeMultiSendStatus.mockResolvedValue(running(1));
        await tick();
        expect(result.current.job).toEqual({ jobId: 'job-a', chainId: input.chainId, ...running(1) });
        expect(result.current.busy).toBe(true);
        expect(isAutoLockHeld()).toBe(true);
        await expect(result.current.resume()).resolves.toBeNull();
        await expect(result.current.start(input)).resolves.toBeNull();

        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'complete', batchIndex: 2, batchCount: 3 });
        await act(async () => {
            settleStart.resolve({ jobId: 'job-a' });
            await expect(started).resolves.toBe('job-a');
        });
        expect(result.current.job.state).toBe('complete');
        expect(result.current.busy).toBe(false);
        expect(isAutoLockHeld()).toBe(false);
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledWith({ walletId: 'wallet-a', ...input });
        expect(mocked.messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('drops the followed job and reports the error when the start fails part way', async () => {
        mocked.messaging.largeMultiSendStatus.mockResolvedValue(running(1));
        const { result, started } = await startHeld();
        mocked.messaging.largeMultiSendList.mockResolvedValue({ jobs: [{ jobId: 'job-a', ...running(0) }] });
        await tick();
        expect(result.current.job).not.toBeNull();

        const failure = new Error('encoder offline');
        await act(async () => {
            settleStart.reject(failure);
            await expect(started).resolves.toBeNull();
        });
        expect(result.current.job).toBeNull();
        expect(result.current.error).toBe(failure);
        const reads = mocked.messaging.largeMultiSendStatus.mock.calls.length;
        await tick(5000);
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(reads);
    });

    it('uses the last followed reading when the list cannot be read after a failed start', async () => {
        const reached = { ...running(1), batches: [{ index: 0, state: 'confirmed', txids: ['tx-1'] }] };
        mocked.messaging.largeMultiSendStatus.mockResolvedValue(reached);
        const { result, started } = await startHeld();
        mocked.messaging.largeMultiSendList.mockResolvedValue({ jobs: [{ jobId: 'job-a', ...reached }] });
        await tick();
        mocked.messaging.largeMultiSendList.mockRejectedValue(new Error('busy host'));
        await act(async () => {
            settleStart.reject(new Error('encoder offline'));
            await expect(started).resolves.toBeNull();
        });
        expect(result.current.job).toBeNull();
        expect(result.current.busy).toBe(false);
        expect(result.current.error).toBe('Check your activity first: it may already have gone through. An unfinished large send is at batch 2 of 3.');
    });

    it('keeps waiting through failed and stopped readings of the list', async () => {
        const { result } = await startHeld();
        mocked.messaging.largeMultiSendList.mockRejectedValueOnce(new Error('busy host'));
        await tick();
        mocked.messaging.largeMultiSendList.mockResolvedValueOnce({
            jobs: [{ jobId: 'job-a', state: 'stopped', batchIndex: 0, batchCount: 3 }],
        });
        await tick();
        expect(result.current.job).toBeNull();
        expect(result.current.error).toBeNull();

        mocked.messaging.largeMultiSendList.mockResolvedValueOnce({ jobs: [{ jobId: 'job-a', ...running(0) }] });
        await tick();
        expect(result.current.job.batchIndex).toBe(0);
    });
});
