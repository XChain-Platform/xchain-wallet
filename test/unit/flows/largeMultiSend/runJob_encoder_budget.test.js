// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import {
    createFakeUtxoChain,
    encoderRateLimited,
    peakRequestsPerWindow,
} from './fakeUtxoChain.js';

const SOURCE = Object.freeze({
    address: 'nZdogeBudgetSource',
    publicKey: `02${'44'.repeat(32)}`,
    addressId: 'doge-address-1',
});

function plan(actions) {
    return {
        jobId: 'doge-budget-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: actions.map((actionString, index) => ({
            index, firstRow: index, rowCount: 1, actionString,
        })),
    };
}

function memoryStore(initial) {
    let value = structuredClone(initial);
    return {
        get: async () => structuredClone(value),
        put: async (next) => { value = structuredClone(next); },
        value: () => structuredClone(value),
    };
}

function options(chain, store, job, extra = {}) {
    return {
        job,
        store,
        reconcile: reconcileJob,
        estimateFee: async (current) => ({ batchValues: current.batches.map(() => 5_000) }),
        signer: chain.signer,
        sdk: chain.sdk,
        ...extra,
    };
}

async function drive(promise, maxMs = 60 * 60_000) {
    let settled = false;
    promise.then(() => { settled = true; }, () => { settled = true; });
    for (let elapsed = 0; elapsed < maxMs && !settled; elapsed += 1_000) {
        await vi.advanceTimersByTimeAsync(1_000);
    }
    return promise;
}

// Every request after a refusal waits out the Retry-After that refusal named.
function sentDuringAHold(requests) {
    const early = [];
    requests.forEach((refusal, position) => {
        if (!refusal.refused) return;
        const until = refusal.at + refusal.retryAfterSeconds * 1000;
        for (const later of requests.slice(position + 1)) {
            if (later.at < until) early.push({ refusedAt: refusal.at, until, sentAt: later.at, method: later.method });
        }
    });
    return early;
}

const thirtySlices = Array.from({ length: 30 }, (_, index) => `SEND|1|DANK|recipient-${index}|${index + 1}`);

describe('large multi-send encoder budget', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('keeps a two-wave job within 40 encoder requests in any minute with no refusal', async () => {
        const chain = createFakeUtxoChain({ source: SOURCE, encoderLimit: 60 });
        const job = plan(thirtySlices);
        const store = memoryStore(job);

        const result = await drive(runJob(options(chain, store, job)));

        expect(result.status).toBe('complete');
        expect([...chain.deliveries].sort()).toEqual([...thirtySlices].sort());
        expect(chain.refusedByLimit).toEqual([]);
        expect(chain.requests.length).toBeGreaterThan(80);
        expect(peakRequestsPerWindow(chain.requests)).toBeLessThanOrEqual(40);
    });

    it('sits out every Retry-After when other traffic leaves the job less of the budget', async () => {
        const chain = createFakeUtxoChain({ source: SOURCE, encoderLimit: 12 });
        const job = plan(thirtySlices);
        const store = memoryStore(job);

        const result = await drive(runJob(options(chain, store, job)));

        expect(result.status).toBe('complete');
        expect([...chain.deliveries].sort()).toEqual([...thirtySlices].sort());
        expect(chain.refusedByLimit.length).toBeGreaterThan(0);
        expect(sentDuringAHold(chain.requests)).toEqual([]);
        expect(chain.accepted.filter((tx) => tx.role === 'funding')).toHaveLength(2);
    });

    it('resends a refused P2SH reveal byte for byte on resume and signs nothing again', async () => {
        const action = 'SEND|1|DANK|recipient-last|9|chunk';
        const chain = createFakeUtxoChain({ source: SOURCE, laneOf: () => 'P2SH' });
        const job = plan([action]);
        const store = memoryStore(job);
        const refusedReveals = [];
        chain.hooks.beforeRequest = async (method, [hex]) => {
            if (method === 'broadcast_tx' && chain.roleOfPsbt(String(hex).replace('signed:', '')) === 'reveal') {
                refusedReveals.push(hex);
                throw encoderRateLimited('broadcast_tx', 7);
            }
        };

        await expect(drive(runJob(options(chain, store, job)))).rejects.toThrow(/HTTP 429 for method broadcast_tx/);
        expect(refusedReveals).toHaveLength(5);
        const stored = store.value().batches[0];
        expect(stored).toMatchObject({ state: 'signed', commitConfirmed: true });
        expect(chain.deliveries).toEqual([]);
        const signedBefore = chain.signer.signed.length;

        chain.hooks.beforeRequest = null;
        const resumed = await drive(runJob(options(chain, store, job)));

        expect(resumed.status).toBe('complete');
        expect(chain.signer.signed).toHaveLength(signedBefore);
        expect(chain.encoder.spendP2sh).toBeDefined();
        const revealTx = chain.accepted.find((tx) => tx.role === 'reveal');
        expect(chain.txs.get(revealTx.txid).hex).toBe(stored.revealTxHex);
        expect(new Set(refusedReveals)).toEqual(new Set([stored.revealTxHex]));
        expect(chain.deliveries).toEqual([action]);
        expect(store.value().batches[0].state).toBe('confirmed');
    });
});
