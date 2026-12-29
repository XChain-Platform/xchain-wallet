// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../../packages/core/src/flows/envelopeRevealCheck.js',
    () => ({ checkEnvelopeReveal: () => ({ ok: true }) }));
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));

import { EVICTED_ABSENT_MS, runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import { createFakeUtxoChain, encoderRateLimited } from './fakeUtxoChain.js';

const ACTION = 'SEND|1|DANK|recipient-a|1';
const LANES = [
    ['DOGE P2SH', { chainId: 'dogecoin-mainnet', carrier: 'data', lane: 'P2SH' }],
    ['BTC envelope', { chainId: 'bitcoin-mainnet', carrier: 'envelope', lane: 'ENVELOPE' }],
];

class Crash extends Error {}

// Runs jobs through the real reconciler and the real encoder budget, whose own
// 429 retry is part of what these tests cover.
function world({ chainId, carrier, lane, txStatus = true }) {
    const source = {
        address: 'proof-source', publicKey: `02${'55'.repeat(32)}`, addressId: 'address-1', addressType: 'p2wpkh',
    };
    const chain = createFakeUtxoChain({ source, autoMine: false, txStatus, laneOf: () => lane });
    chain.sdk.decoder.decodeActionFromPsbt = () => ({ ok: true });
    chain.sdk.decoder.assertEnvelopeCarrierBinding = () => {};
    const plan = {
        jobId: 'reveal-proof-job',
        chain: chainId,
        from: source,
        carrier,
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: ACTION }],
    };
    let journal = structuredClone(plan);
    let controller = null;
    const relayed = [];
    const progress = [];
    const hooks = { onWrite: null, onRelayed: null, onRelay: null };
    const roleOf = (hex) => chain.roleOfPsbt(String(hex).replace('signed:', ''));

    chain.hooks.beforeRequest = async (method, args) => {
        if (method !== 'broadcast_tx') return;
        relayed.push({ role: roleOf(args[0]), hex: args[0] });
        hooks.onRelay?.(roleOf(args[0]));
    };
    chain.hooks.afterRequest = async (method, args) => {
        if (method === 'broadcast_tx') hooks.onRelayed?.(roleOf(args[0]));
    };

    // Runs until the job settles or the time is up; a run still going is stopped.
    async function run({ ms = 5 * 60_000, mine = true } = {}) {
        controller = new AbortController();
        const { signal } = controller;
        let status = null;
        const running = runJob({
            job: structuredClone(plan),
            store: {
                get: async () => structuredClone(journal),
                put: async (next) => { journal = structuredClone(next); hooks.onWrite?.(journal.batches[0]); },
            },
            reconcile: reconcileJob,
            estimateFee: async () => ({ batchValues: [5_000] }),
            signer: chain.signer,
            sdk: chain.sdk,
            signal,
            onProgress: (phase, data) => { progress.push({ phase, ...data }); },
        }).then((result) => { status = result.status; }, (error) => {
            status = signal.reason instanceof Crash ? 'crashed' : `threw: ${error.message}`;
        });
        for (let elapsed = 0; elapsed < ms && status === null; elapsed += 1_000) {
            await vi.advanceTimersByTimeAsync(1_000);
            if (mine) chain.mineAll();
        }
        if (status !== null) return status;
        controller.abort(new Crash('time is up'));
        await vi.advanceTimersByTimeAsync(1_000);
        await running;
        return 'still waiting';
    }

    const crash = () => controller.abort(new Crash('process stopped'));
    const holdsReveal = (batch) => batch.state === 'signed' && batch.commitTxid && batch.txid !== batch.commitTxid;

    return {
        chain,
        hooks,
        progress,
        run,
        crash,
        batch: () => structuredClone(journal.batches[0]),
        relays: (role) => relayed.filter((entry) => entry.role === role).map((entry) => entry.hex),
        // Stops with the reveal stored and never sent, its commit on the network.
        async stopBeforeReveal() {
            if (lane === 'P2SH') hooks.onWrite = (batch) => { if (holdsReveal(batch)) crash(); };
            else hooks.onRelayed = (role) => { if (role === 'commit') crash(); };
            expect(await run()).toBe('crashed');
            hooks.onWrite = null;
            hooks.onRelayed = null;
            expect(holdsReveal(journal.batches[0])).toBeTruthy();
            expect(this.relays('reveal')).toEqual([]);
        },
        // Stops after the node took the reveal, before the job could record it.
        async stopAfterReveal({ mined }) {
            hooks.onRelayed = (role) => {
                if (role !== 'reveal') return;
                crash();
                throw new Crash('process stopped');
            };
            expect(await run()).toBe('crashed');
            hooks.onRelayed = null;
            expect(journal.batches[0].state).toBe('signed');
            const { txid } = journal.batches[0];
            if (!mined) chain.txs.get(txid).block = null;
        },
    };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe.each(LANES)('large multi-send reveal resend proof on %s', (_name, lane) => {
    it('finishes with one reveal attempt when the node took it and the answer was a 429', async () => {
        const w = world(lane);
        w.hooks.onRelayed = (role) => { if (role === 'reveal') throw encoderRateLimited('broadcast_tx', 20); };

        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toEqual([w.batch().txHex]);
        expect(w.chain.deliveries).toEqual([ACTION]);
        expect(w.batch().state).toBe('confirmed');
    });

    it('finishes with one reveal attempt when the run stops on that 429 and resumes', async () => {
        const w = world(lane);
        w.hooks.onRelayed = (role) => {
            if (role !== 'reveal') return;
            w.crash();
            throw encoderRateLimited('broadcast_tx', 20);
        };
        expect(await w.run()).toBe('crashed');
        w.hooks.onRelayed = null;
        const signatures = w.chain.signer.signed.length;

        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toHaveLength(1);
        expect(w.chain.signer.signed).toHaveLength(signatures);
        expect(w.chain.deliveries).toEqual([ACTION]);
    });

    it('sends the stored reveal again after a 429 that never reached the node', async () => {
        const w = world(lane);
        let refused = false;
        w.hooks.onRelay = (role) => {
            if (role !== 'reveal' || refused) return;
            refused = true;
            throw encoderRateLimited('broadcast_tx', 20);
        };

        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toEqual([w.batch().txHex, w.batch().txHex]);
        expect(w.progress).toContainEqual({
            phase: 'rate-limited', method: 'broadcast_tx', retryAfterSeconds: 20, attempt: 1,
        });
        expect(w.chain.deliveries).toEqual([ACTION]);
    });

    it('keeps the stored reveal and sends nothing more when a 429 cannot be checked', async () => {
        const w = world({ ...lane, txStatus: false });
        w.hooks.onRelay = (role) => { if (role === 'reveal') throw encoderRateLimited('broadcast_tx', 20); };

        expect(await w.run({ ms: 10 * 60_000 })).toMatch(/^threw: Encoder returned HTTP 429/);
        expect(w.relays('reveal')).toHaveLength(1);
        expect(w.batch()).toMatchObject({ state: 'signed' });
    });

    it.each([['mempool', false], ['block', true]])('never resends a reveal the %s holds', async (_where, mined) => {
        const w = world(lane);
        await w.stopAfterReveal({ mined });

        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toHaveLength(1);
        expect(w.relays('commit')).toHaveLength(1);
        expect(w.batch().state).toBe('confirmed');
    });

    it('waits, sending and signing nothing, while only the explorer 404 says absent', async () => {
        const w = world({ ...lane, txStatus: false });
        await w.stopBeforeReveal();
        const signatures = w.chain.signer.signed.length;
        const stored = w.batch();

        expect(await w.run()).toBe('waiting');
        expect(w.chain.explorerCalls).toContainEqual({ txid: stored.txid, type: 'tx_hash' });
        expect(w.relays('reveal')).toEqual([]);
        expect(w.relays('commit')).toHaveLength(1);
        expect(w.chain.signer.signed).toHaveLength(signatures);
        expect(w.batch()).toEqual(stored);
    });

    it('waits through an unreadable status, then resends once the node proves it absent', async () => {
        const w = world(lane);
        await w.stopBeforeReveal();
        const { rpc } = w.chain.encoder;
        w.chain.encoder.rpc = async () => { throw new Error('Encoder RPC error: indeterminate, retry'); };
        expect(await w.run()).toBe('waiting');
        expect(w.relays('reveal')).toEqual([]);

        w.chain.encoder.rpc = rpc;
        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toEqual([w.batch().txHex]);
    });

    it('resends exactly the stored bytes once when the node proves the reveal absent and holds its commit', async () => {
        const w = world(lane);
        await w.stopBeforeReveal();
        const stored = w.batch();
        const signatures = w.chain.signer.signed.length;
        w.chain.txs.get(stored.commitTxid).block = null;

        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toEqual([stored.txHex]);
        expect(w.relays('commit')).toHaveLength(1);
        expect(w.chain.signer.signed).toHaveLength(signatures);
        expect(w.chain.deliveries).toEqual([ACTION]);
    });

    it('leaves a relayed reveal the node dropped to the eviction bound on resume', async () => {
        const w = world(lane);
        w.hooks.onWrite = (batch) => {
            if (batch.state === 'broadcast' && batch.commitTxid && batch.txid !== batch.commitTxid) w.crash();
        };
        expect(await w.run()).toBe('crashed');
        w.hooks.onWrite = null;
        w.chain.evict(w.batch().txid);

        expect(await w.run({ ms: EVICTED_ABSENT_MS - 30_000 })).toBe('still waiting');
        expect(w.relays('reveal')).toHaveLength(1);
        expect(await w.run()).toBe('complete');
        expect(w.relays('reveal')).toHaveLength(2);
        expect(w.batch().resends).toEqual({ [w.batch().txid]: 1 });
    });
});

describe('large multi-send envelope pair that never left the wallet', () => {
    it('sends the stored commit and then the stored reveal, once each, when the node holds neither', async () => {
        const w = world(LANES[1][1]);
        w.hooks.onWrite = (batch) => { if (batch.state === 'signed') w.crash(); };
        expect(await w.run()).toBe('crashed');
        w.hooks.onWrite = null;
        const stored = w.batch();
        const signatures = w.chain.signer.signed.length;
        expect(w.relays('commit')).toEqual([]);

        expect(await w.run()).toBe('complete');
        expect(w.relays('commit')).toEqual([stored.commitTxHex]);
        expect(w.relays('reveal')).toEqual([stored.txHex]);
        expect(w.chain.signer.signed).toHaveLength(signatures);
    });
});
