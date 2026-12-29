// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// D18/C13/C29 regression. Home hands the hook a new `balances` object on every
// refresh. These tests pin the stable job-set signature, mount-local reuse,
// deferred start and bounded worker pool.

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
    ACTION_PROOF_RETRY_DELAYS_MS,
    verifyActionWithRetry,
    useActionProofVerification,
    useProofVerification,
} from '../../../packages/core/src/shared/hooks/useProofVerification.js';

function mountHook(messaging, initialProps) {
    return renderHook(
        ({ balances, enabled }) => useProofVerification({ messaging, balances, enabled }),
        { initialProps },
    );
}

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
    return { promise, resolve };
}

describe('useProofVerification re-fire signature', () => {
    it('does not re-verify when a re-render hands down an equal balances object under a new identity', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const messaging = { verifyBalance };
        const balancesA = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };

        const { result, rerender } = mountHook(messaging, { balances: balancesA, enabled: true });
        await waitFor(() => expect(result.current['bitcoin-regtest:FOO']?.status).toBe('verified'));
        expect(verifyBalance).toHaveBeenCalledTimes(1);

        // Structurally equal, but a NEW object, the way Home's poll hands it down.
        const balancesAEqual = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };
        expect(balancesAEqual).not.toBe(balancesA);
        rerender({ balances: balancesAEqual, enabled: true });

        // Give any (wrongly re-fired) effect a tick to run, then confirm it did not.
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        expect(verifyBalance).toHaveBeenCalledTimes(1);
    });

    it('re-verifies once a new token joins the job set, only for the added job', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const messaging = { verifyBalance };
        const balancesA = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };

        const { result, rerender } = mountHook(messaging, { balances: balancesA, enabled: true });
        await waitFor(() => expect(result.current['bitcoin-regtest:FOO']?.status).toBe('verified'));
        expect(verifyBalance).toHaveBeenCalledTimes(1);

        const balancesB = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }, { tick: 'BAR', quantity: '20' }] } }],
        };
        rerender({ balances: balancesB, enabled: true });

        await waitFor(() => expect(result.current['bitcoin-regtest:BAR']?.status).toBe('verified'));
        // The set changed (BAR joined), but FOO's session verdict is reused.
        expect(verifyBalance).toHaveBeenCalledTimes(2);
        expect(verifyBalance).toHaveBeenCalledWith({ chainId: 'bitcoin-regtest', address: 'a1', tick: 'BAR' });
    });

    it('drops unchanged-poll proof requests from one per row to zero as row count grows', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'pinned' }));
        const messaging = { verifyBalance };
        const rows = Array.from({ length: 24 }, (_, index) => ({
            address: `address-${index}`,
            balances: { tokens: [{ tick: 'FOO', quantity: String(100 + index) }] },
        }));
        const balances = { 'bitcoin-regtest': rows };

        const first = mountHook(messaging, { balances, enabled: true });
        await waitFor(() => expect(first.result.current['bitcoin-regtest:FOO']?.status).toBe('verified'));
        expect(verifyBalance).toHaveBeenCalledTimes(24);
        first.rerender({ balances: structuredClone(balances), enabled: true });
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        // The object-keyed implementation made 48 calls across these two polls.
        // Stable job fields make 24 initially and zero more on the equal poll.
        expect(verifyBalance).toHaveBeenCalledTimes(24);
        first.unmount();
    });

    it('does not include displayed quantity in the proof signature', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const messaging = { verifyBalance };
        const firstBalances = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };
        const first = mountHook(messaging, { balances: firstBalances, enabled: true });
        await waitFor(() => expect(first.result.current['bitcoin-regtest:FOO']?.status).toBe('verified'));

        const changedBalances = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '11' }] } }],
        };
        first.rerender({ balances: changedBalances, enabled: true });
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        expect(verifyBalance).toHaveBeenCalledTimes(1);
        first.unmount();
    });

    it('keeps no proof verdict across unmounts and writes nothing to localStorage', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
        const balances = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };

        const first = mountHook({ verifyBalance }, { balances, enabled: true });
        await waitFor(() => expect(first.result.current['bitcoin-regtest:FOO']?.status).toBe('verified'));
        first.unmount();

        const second = mountHook({ verifyBalance }, { balances: structuredClone(balances), enabled: true });
        await waitFor(() => expect(verifyBalance).toHaveBeenCalledTimes(2));
        expect(storageWrite).not.toHaveBeenCalled();
        second.unmount();
        storageWrite.mockRestore();
    });

    it('clears mount-local verdicts when the messaging trust context changes', async () => {
        const firstVerify = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'pinned' }));
        const secondVerify = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const balances = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };
        const { result, rerender } = renderHook(
            ({ messaging }) => useProofVerification({ messaging, balances, enabled: true }),
            { initialProps: { messaging: { verifyBalance: firstVerify } } },
        );
        await waitFor(() => expect(result.current['bitcoin-regtest:FOO']?.trust).toBe('pinned'));

        rerender({ messaging: { verifyBalance: secondVerify } });
        await waitFor(() => expect(secondVerify).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(result.current['bitcoin-regtest:FOO']?.trust).toBe('explorer'));
    });

    it('starts after a task boundary and never exceeds six concurrent requests', async () => {
        const pending = [];
        let active = 0;
        let maxActive = 0;
        const verifyBalance = vi.fn(() => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            const request = deferred();
            pending.push({
                ...request,
                finish(value) {
                    active -= 1;
                    request.resolve(value);
                },
            });
            return request.promise;
        });
        const balances = {
            'bitcoin-regtest': Array.from({ length: 9 }, (_, index) => ({
                address: `address-${index}`,
                balances: { tokens: [{ tick: 'FOO', quantity: String(index) }] },
            })),
        };

        const mounted = mountHook({ verifyBalance }, { balances, enabled: true });
        expect(verifyBalance).not.toHaveBeenCalled();
        await waitFor(() => expect(verifyBalance).toHaveBeenCalledTimes(6));
        expect(maxActive).toBe(6);

        await act(async () => {
            pending[0].finish({ status: 'verified', reason: null, trust: 'explorer' });
            await pending[0].promise;
        });
        await waitFor(() => expect(verifyBalance).toHaveBeenCalledTimes(7));
        expect(maxActive).toBe(6);

        mounted.unmount();
        for (const request of pending.slice(1)) {
            request.finish({ status: 'verified', reason: null, trust: 'explorer' });
        }
    });

    it('clears the map and never calls verifyBalance while disabled', async () => {
        const verifyBalance = vi.fn(async () => ({ status: 'verified', reason: null, trust: 'explorer' }));
        const messaging = { verifyBalance };
        const balancesA = {
            'bitcoin-regtest': [{ address: 'a1', balances: { tokens: [{ tick: 'FOO', quantity: '10' }] } }],
        };

        const { result } = mountHook(messaging, { balances: balancesA, enabled: false });

        // No async work is queued while disabled; a microtask flush confirms it stayed empty.
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        expect(result.current).toEqual({});
        expect(verifyBalance).not.toHaveBeenCalled();
    });
});

describe('useActionProofVerification', () => {
    const first = { key: 'first', chainId: 'bitcoin-regtest', actionIndex: 1 };
    const second = { key: 'second', chainId: 'bitcoin-regtest', actionIndex: 2 };
    const third = { key: 'third', chainId: 'litecoin-regtest', actionIndex: 3 };

    it('becomes verified when a pending quorum miss clears on retry', async () => {
        const verifyAction = vi.fn()
            .mockResolvedValueOnce({ status: 'failed', reason: 'CHECKPOINT_QUORUM_FAILED', trust: 'pinned' })
            .mockResolvedValueOnce({ status: 'verified', reason: null, trust: 'pinned' });
        const wait = vi.fn(async () => {});

        const result = await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(result).toMatchObject({ status: 'verified', reason: null });
        expect(verifyAction).toHaveBeenCalledTimes(2);
        expect(wait).toHaveBeenCalledWith(ACTION_PROOF_RETRY_DELAYS_MS[0]);
    });

    it.each([
        [
            'an HTTP 429',
            () => Promise.resolve({
                status: 'unavailable',
                reason: 'LightClient: explorer returned HTTP 429',
                retryable: true,
                retryAfterMs: 5_000,
            }),
            5_000,
        ],
        [
            'an HTTP 503',
            () => Promise.resolve({
                status: 'unavailable',
                reason: 'LightClient: explorer returned HTTP 503',
                retryable: true,
            }),
            ACTION_PROOF_RETRY_DELAYS_MS[0],
        ],
        [
            'a network error',
            () => Promise.reject(Object.assign(new TypeError('fetch failed'), { code: 'ERR_NETWORK' })),
            ACTION_PROOF_RETRY_DELAYS_MS[0],
        ],
        [
            'a timeout',
            () => Promise.reject(Object.assign(new Error('request timed out'), { name: 'TimeoutError' })),
            ACTION_PROOF_RETRY_DELAYS_MS[0],
        ],
    ])('becomes verified when %s clears on retry', async (_label, firstResult, expectedWait) => {
        const verifyAction = vi.fn()
            .mockImplementationOnce(firstResult)
            .mockResolvedValueOnce({ status: 'verified', reason: null, trust: 'pinned' });
        const wait = vi.fn(async () => {});

        const result = await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(result).toMatchObject({ status: 'verified', reason: null });
        expect(verifyAction).toHaveBeenCalledTimes(2);
        expect(wait).toHaveBeenCalledWith(expectedWait);
    });

    it('caps Retry-After at the current ladder step', async () => {
        const verifyAction = vi.fn()
            .mockResolvedValueOnce({
                status: 'unavailable',
                reason: 'LightClient: explorer returned HTTP 429',
                retryable: true,
                retryAfterMs: ACTION_PROOF_RETRY_DELAYS_MS[0] + 15_000,
            })
            .mockResolvedValueOnce({ status: 'verified', reason: null, trust: 'pinned' });
        const wait = vi.fn(async () => {});

        await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(wait).toHaveBeenCalledWith(ACTION_PROOF_RETRY_DELAYS_MS[0]);
    });

    it('settles four consecutive transient failures as the existing unavailable verdict', async () => {
        const verifyAction = vi.fn(async () => {
            throw Object.assign(new TypeError('fetch failed'), { code: 'ERR_NETWORK' });
        });
        const wait = vi.fn(async () => {});

        const result = await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(result).toMatchObject({ status: 'unavailable', reason: 'fetch failed' });
        expect(verifyAction).toHaveBeenCalledTimes(ACTION_PROOF_RETRY_DELAYS_MS.length + 1);
        expect(wait.mock.calls.map(([delay]) => delay)).toEqual(ACTION_PROOF_RETRY_DELAYS_MS);
    });

    it('keeps a transient read pending while its retry wait is active', async () => {
        const verifyAction = vi.fn(async () => ({
            status: 'unavailable',
            reason: 'LightClient: explorer returned HTTP 503',
            retryable: true,
        }));
        const messaging = { verifyAction };
        const mounted = renderHook(() => useActionProofVerification({
            messaging,
            items: [first],
            enabled: true,
        }));

        await waitFor(() => expect(verifyAction).toHaveBeenCalledTimes(1));
        expect(mounted.result.current.first).toMatchObject({ status: 'pending', reason: null });
        mounted.unmount();
    });

    it('settles a persistent quorum miss as failed after the bounded retries', async () => {
        const verifyAction = vi.fn(async () => ({
            status: 'failed',
            reason: 'CHECKPOINT_QUORUM_FAILED',
            trust: 'pinned',
        }));
        const wait = vi.fn(async () => {});

        const result = await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(result).toMatchObject({
            status: 'failed',
            reason: 'CHECKPOINT_QUORUM_FAILED',
        });
        expect(verifyAction).toHaveBeenCalledTimes(ACTION_PROOF_RETRY_DELAYS_MS.length + 1);
        expect(wait.mock.calls.map(([delay]) => delay)).toEqual(ACTION_PROOF_RETRY_DELAYS_MS);
    });

    it.each([
        'KEY_MISMATCH',
        'LEAF_AMOUNT_MISMATCH',
        'SMT_PROOF_INVALID',
        'SUBROOT_BIND_INVALID',
        'NONINCLUSION_NONZERO_AMOUNT',
        'REQUESTED_IDENTITY_MISMATCH',
        'BALANCE_QUERY_MISMATCH',
        'LEAF_MISMATCH',
        'MERKLE_PROOF_INVALID',
        'ACTION_INDEX_MISMATCH',
    ])('fails %s at once without retrying', async (reason) => {
        const verifyAction = vi.fn(async () => ({ status: 'failed', reason, trust: 'pinned' }));
        const wait = vi.fn(async () => {});

        const result = await verifyActionWithRetry(
            verifyAction,
            { chainId: first.chainId, actionIndex: first.actionIndex },
            wait,
        );

        expect(result).toMatchObject({ status: 'failed', reason });
        expect(verifyAction).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
    });

    it('ignores item reordering and verifies again when the key set changes', async () => {
        const verifyAction = vi.fn(async () => ({
            status: 'verified',
            reason: null,
            trust: 'pinned',
        }));
        const messaging = { verifyAction };
        const { result, rerender } = renderHook(
            ({ items }) => useActionProofVerification({ messaging, items, enabled: true }),
            { initialProps: { items: [first, second] } },
        );

        await waitFor(() => expect(result.current.first?.status).toBe('verified'));
        await waitFor(() => expect(result.current.second?.status).toBe('verified'));
        expect(verifyAction).toHaveBeenCalledTimes(2);

        rerender({ items: [second, first] });
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        expect(verifyAction).toHaveBeenCalledTimes(2);

        // The key set changed: only the new item is checked, since the verdict
        // for `first` already settled.
        rerender({ items: [first, third] });
        await waitFor(() => expect(result.current.third?.status).toBe('verified'));
        expect(verifyAction).toHaveBeenCalledTimes(3);
        expect(verifyAction).toHaveBeenLastCalledWith({
            chainId: 'litecoin-regtest',
            actionIndex: 3,
        });
        expect(result.current.first?.status).toBe('verified');
    });

    it('checks an unavailable item again when the key set changes', async () => {
        const verifyAction = vi.fn(async () => ({
            status: 'unavailable',
            reason: 'NOT_YET_CHECKPOINTED',
        }));
        const messaging = { verifyAction };
        const { result, rerender } = renderHook(
            ({ items }) => useActionProofVerification({ messaging, items, enabled: true }),
            { initialProps: { items: [first] } },
        );
        await waitFor(() => expect(result.current.first?.status).toBe('unavailable'));
        expect(verifyAction).toHaveBeenCalledTimes(1);

        rerender({ items: [first, second] });
        await waitFor(() => expect(result.current.second?.status).toBe('unavailable'));
        expect(verifyAction).toHaveBeenCalledTimes(3);
    });

    it('stops workers before queued items start after unmount', async () => {
        const pending = [];
        const verifyAction = vi.fn(() => {
            const request = deferred();
            pending.push(request);
            return request.promise;
        });
        const items = Array.from({ length: 7 }, (_, index) => ({
            key: `action-${index}`,
            chainId: 'bitcoin-regtest',
            actionIndex: index,
        }));
        const messaging = { verifyAction };
        const { unmount } = renderHook(() => useActionProofVerification({
            messaging,
            items,
            enabled: true,
        }));

        await waitFor(() => expect(verifyAction).toHaveBeenCalledTimes(6));
        unmount();
        await act(async () => {
            for (const request of pending) {
                request.resolve({ status: 'verified', reason: null, trust: 'explorer' });
            }
            await Promise.all(pending.map((request) => request.promise));
        });

        expect(verifyAction).toHaveBeenCalledTimes(6);
    });
});
