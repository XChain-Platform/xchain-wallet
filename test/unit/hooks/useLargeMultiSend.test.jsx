// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLargeMultiSend } from '../../../packages/core/src/shared/hooks/useLargeMultiSend.js';
import { isAutoLockHeld } from '../../../packages/core/src/shared/hooks/autoLockGuard.js';

const mocked = vi.hoisted(() => ({ messaging: undefined }));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: mocked.messaging }),
}));

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

const input = {
    chainId: 'bitcoin',
    from: 'source-address',
    rows: [{ address: 'recipient-address', amount: 1000n }],
    feeRate: 2,
};

beforeEach(() => {
    mocked.messaging = {
        largeMultiSendStart: vi.fn(),
        largeMultiSendStatus: vi.fn(),
        largeMultiSendResume: vi.fn(),
        largeMultiSendEnd: vi.fn().mockResolvedValue({ jobId: 'job-a' }),
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
    };
});

afterEach(() => {
    mocked.messaging = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('useLargeMultiSend list loading', () => {
    it('reads the list once on mount and exposes unfinished jobs', async () => {
        const jobs = [{ jobId: 'job-a', state: 'stopped' }];
        mocked.messaging.largeMultiSendList.mockResolvedValue({ jobs });

        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));

        await waitFor(() => expect(result.current.unfinished).toEqual(jobs));
        expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledWith({ walletId: 'wallet-a' });
    });

    it('reads the list once for each wallet', async () => {
        const { rerender } = renderHook(
            ({ walletId }) => useLargeMultiSend(walletId),
            { initialProps: { walletId: 'wallet-a' } },
        );
        await waitFor(() => expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledTimes(1));

        rerender({ walletId: 'wallet-b' });

        await waitFor(() => expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledTimes(2));
        expect(mocked.messaging.largeMultiSendList).toHaveBeenLastCalledWith({ walletId: 'wallet-b' });
    });
});

describe('useLargeMultiSend for a paused job', () => {
    const paused = { state: 'running', running: false, batchIndex: 0, batchCount: 1, batches: [] };

    async function openPaused() {
        mocked.messaging.largeMultiSendStatus.mockResolvedValue(paused);
        const view = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 60_000 }));
        await waitFor(() => expect(view.result.current.busy).toBe(false));
        await act(async () => { await view.result.current.open('job-a'); });
        return view;
    }

    it('asks the host once whether the coins of the job are still there', async () => {
        const { rerender } = await openPaused();
        rerender();
        const checks = () => mocked.messaging.largeMultiSendStatus.mock.calls.filter(([request]) => request.check);
        await waitFor(() => expect(checks()).toEqual([[{ walletId: 'wallet-a', jobId: 'job-a', check: true }]]));
    });

    it('does not ask about the coins of a job that is running', async () => {
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ ...paused, running: true });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 60_000 }));
        await waitFor(() => expect(result.current.busy).toBe(false));
        await act(async () => { await result.current.open('job-a'); });
        expect(mocked.messaging.largeMultiSendStatus.mock.calls.some(([request]) => request.check)).toBe(false);
    });

    it('sends the answer about payments of other jobs with Resume', async () => {
        const { result } = await openPaused();
        const answer = { id: 'found', choice: 'leaveOut' };
        await act(async () => { await result.current.resume(undefined, answer); });
        expect(mocked.messaging.largeMultiSendResume).toHaveBeenCalledWith({ walletId: 'wallet-a', jobId: 'job-a', answer });
    });

    it('ends the job and reads the list again', async () => {
        const { result } = await openPaused();
        mocked.messaging.largeMultiSendList.mockClear();
        let ended;
        await act(async () => { ended = await result.current.end(); });
        expect(ended).toBe('job-a');
        expect(mocked.messaging.largeMultiSendEnd).toHaveBeenCalledWith({ walletId: 'wallet-a', jobId: 'job-a' });
        expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledOnce();
    });
});

describe('useLargeMultiSend operations', () => {
    it('starts once, reads status once, and opens the new job', async () => {
        mocked.messaging.largeMultiSendStart.mockResolvedValue({ jobId: 'job-a' });
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'stopped', batchIndex: 2 });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));

        let jobId;
        await act(async () => {
            jobId = await result.current.start(input);
        });

        expect(jobId).toBe('job-a');
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            ...input,
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-a',
        });
        expect(result.current.job).toEqual({
            jobId: 'job-a',
            state: 'stopped',
            batchIndex: 2,
            chainId: 'bitcoin',
        });
    });

    it('does not start a second job while the first start is pending', async () => {
        const pending = deferred();
        mocked.messaging.largeMultiSendStart.mockReturnValue(pending.promise);
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'stopped' });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));

        let first;
        let second;
        act(() => {
            first = result.current.start(input);
            second = result.current.start(input);
        });

        await expect(second).resolves.toBeNull();
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        await act(async () => {
            pending.resolve({ jobId: 'job-a' });
            await first;
        });
        expect(mocked.messaging.largeMultiSendStart).toHaveBeenCalledOnce();
    });

    it('holds auto-lock while a start or a resume is running, then releases it', async () => {
        const startPending = deferred();
        mocked.messaging.largeMultiSendStart.mockReturnValue(startPending.promise);
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'running' });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));

        let started;
        act(() => { started = result.current.start(input); });
        await waitFor(() => expect(isAutoLockHeld()).toBe(true));
        await act(async () => {
            startPending.resolve({ jobId: 'job-a' });
            await started;
        });
        expect(isAutoLockHeld()).toBe(false);

        const resumePending = deferred();
        mocked.messaging.largeMultiSendResume.mockReturnValue(resumePending.promise);
        let resumed;
        act(() => { resumed = result.current.resume(); });
        await waitFor(() => expect(isAutoLockHeld()).toBe(true));
        await act(async () => {
            resumePending.resolve({ jobId: 'job-a' });
            await resumed;
        });
        expect(isAutoLockHeld()).toBe(false);
    });

    it('opens a job by status without resuming it', async () => {
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'stopped' });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));

        await act(async () => {
            await result.current.open('job-a');
        });

        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendResume).not.toHaveBeenCalled();
        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'stopped' });
    });

    it('resumes the open job once, then refreshes its status and the list', async () => {
        mocked.messaging.largeMultiSendStatus
            .mockResolvedValueOnce({ state: 'stopped' })
            .mockResolvedValueOnce({ state: 'complete' });
        mocked.messaging.largeMultiSendResume.mockResolvedValue({ jobId: 'job-a' });
        const jobs = [{ jobId: 'job-b', state: 'stopped' }];
        mocked.messaging.largeMultiSendList
            .mockResolvedValueOnce({ jobs: [] })
            .mockResolvedValueOnce({ jobs });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));
        await act(async () => {
            await result.current.open('job-a');
        });
        mocked.messaging.largeMultiSendResume.mockClear();
        mocked.messaging.largeMultiSendStatus.mockClear();
        mocked.messaging.largeMultiSendList.mockClear();

        await act(async () => {
            await result.current.resume();
        });

        expect(mocked.messaging.largeMultiSendResume).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-a',
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledOnce();
        expect(mocked.messaging.largeMultiSendList).toHaveBeenCalledOnce();
        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'complete' });
        expect(result.current.unfinished).toEqual(jobs);
    });

    it.each([
        ['a chosen fee', 3, { feeRate: 3 }],
        ['no fee', undefined, {}],
        ['a value that is not a fee', { type: 'click' }, {}],
        ['a zero fee', 0, {}],
    ])('resumes with %s', async (_name, value, expected) => {
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'complete' });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));
        await act(async () => { await result.current.open('job-a'); });
        await act(async () => { await result.current.resume(value); });

        expect(mocked.messaging.largeMultiSendResume).toHaveBeenCalledExactlyOnceWith({
            walletId: 'wallet-a', jobId: 'job-a', ...expected,
        });
    });

    it('stores a rejected start error and resolves null', async () => {
        const failure = new Error('start failed');
        mocked.messaging.largeMultiSendStart.mockRejectedValue(failure);
        const { result } = renderHook(() => useLargeMultiSend('wallet-a'));
        await waitFor(() => expect(result.current.busy).toBe(false));

        let returned;
        await act(async () => {
            returned = await result.current.start(input);
        });

        expect(returned).toBeNull();
        expect(result.current.error).toBe(failure);
        expect(result.current.busy).toBe(false);
        expect(mocked.messaging.largeMultiSendStatus).not.toHaveBeenCalled();
    });
});

describe('useLargeMultiSend polling', () => {
    it('keeps the last status through one failed read and clears only that read error on recovery', async () => {
        vi.useFakeTimers();
        const readFailure = new Error('status read failed');
        mocked.messaging.largeMultiSendStatus
            .mockResolvedValueOnce({ state: 'running', batchIndex: 1 })
            .mockRejectedValueOnce(readFailure)
            .mockResolvedValueOnce({ state: 'running', batchIndex: 2 })
            .mockResolvedValueOnce({ state: 'running', batchIndex: 3 });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
        await act(async () => {});
        await act(async () => {
            await result.current.open('job-a');
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });
        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'running', batchIndex: 1 });
        expect(result.current.error).toBe(readFailure);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });
        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'running', batchIndex: 2 });
        expect(result.current.error).toBeNull();
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(3);

        const resumeFailure = new Error('resume failed');
        mocked.messaging.largeMultiSendResume.mockRejectedValue(resumeFailure);
        await act(async () => {
            await result.current.resume();
        });
        expect(result.current.error).toBe(resumeFailure);
        await act(async () => {
            await vi.runOnlyPendingTimersAsync();
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(4);
        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'running', batchIndex: 2 });
        expect(result.current.error).toBe(resumeFailure);
    });

    it('updates the unfinished list when the status refresh reaches the end of a run', async () => {
        vi.useFakeTimers();
        mocked.messaging.largeMultiSendList.mockResolvedValue({
            jobs: [{ jobId: 'job-a', state: 'running', batchIndex: 0 }],
        });
        mocked.messaging.largeMultiSendStatus
            .mockResolvedValueOnce({ state: 'running', batchIndex: 0 })
            .mockResolvedValueOnce({ state: 'complete', batchIndex: 0 });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
        await act(async () => {});
        expect(result.current.unfinished).toHaveLength(1);
        await act(async () => {
            await result.current.open('job-a');
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });

        expect(result.current.job).toEqual({ jobId: 'job-a', state: 'complete', batchIndex: 0 });
        expect(result.current.unfinished).toEqual([
            { jobId: 'job-a', state: 'complete', batchIndex: 0 },
        ]);
    });

    it.each(['stopped', 'complete'])('stops polling when status becomes %s', async (state) => {
        vi.useFakeTimers();
        mocked.messaging.largeMultiSendStatus
            .mockResolvedValueOnce({ state: 'running' })
            .mockResolvedValueOnce({ state });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
        await act(async () => {});
        await act(async () => {
            await result.current.open('job-a');
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });
        expect(result.current.job).toEqual({ jobId: 'job-a', state });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(2);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(2);
    });

    it('keeps reading an ended job until no other job has its people waiting', async () => {
        vi.useFakeTimers();
        const ended = (coming, unpaid) => ({ state: 'stopped', left: { own: 1, paid: 0, coming, unclear: 0, unpaid } });
        const answers = [ended(3, 0), ended(3, 0), ended(0, 3)];
        const followed = [];
        mocked.messaging.largeMultiSendStatus.mockImplementation(async ({ check }) => {
            if (check) return null;
            followed.push(true);
            return answers.shift();
        });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
        await act(async () => {});
        await act(async () => {
            await result.current.open('job-a');
        });
        for (let second = 0; second < 5; second += 1) {
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
        }
        expect(followed).toHaveLength(3);
        expect(result.current.job.left).toMatchObject({ coming: 0, unpaid: 3 });
    });

    it('stops polling when another job is opened', async () => {
        vi.useFakeTimers();
        mocked.messaging.largeMultiSendStatus
            .mockResolvedValueOnce({ state: 'running' })
            .mockResolvedValueOnce({ state: 'stopped' });
        const { result } = renderHook(() => useLargeMultiSend('wallet-a', { intervalMs: 1000 }));
        await act(async () => {});
        await act(async () => {
            await result.current.open('job-a');
            await result.current.open('job-b');
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(2);
        expect(result.current.job).toEqual({ jobId: 'job-b', state: 'stopped' });
    });

    it('stops polling after unmount', async () => {
        vi.useFakeTimers();
        mocked.messaging.largeMultiSendStatus.mockResolvedValue({ state: 'running' });
        const { result, unmount } = renderHook(
            () => useLargeMultiSend('wallet-a', { intervalMs: 1000 }),
        );
        await act(async () => {});
        await act(async () => {
            await result.current.open('job-a');
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });
        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(2);

        unmount();
        await vi.advanceTimersByTimeAsync(5000);

        expect(mocked.messaging.largeMultiSendStatus).toHaveBeenCalledTimes(2);
    });
});
