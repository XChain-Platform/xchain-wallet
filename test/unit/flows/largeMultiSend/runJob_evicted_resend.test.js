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
vi.mock('../../../../packages/core/src/signers/verifySignedTx.js', async (importOriginal) => ({
    ...await importOriginal(), parseRawTx: (await import('./fakeUtxoChain.js')).parseFakeRawTx,
}));

import {
    EVICTED_ABSENT_MS,
    EVICTED_ABSENT_READS,
    EVICTED_RESEND_LIMIT,
    runJob,
    STOP_EVICTED_FUNDING_MISSING,
    STOP_EVICTED_INPUT_SPENT,
    STOP_EVICTED_INPUT_UNCHECKED,
    STOP_EVICTED_RESEND_LIMIT,
} from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import { hasIndexerVerdict } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { createFakeUtxoChain } from './fakeUtxoChain.js';

// The bound the job must hold to: a carrier the node has shown absent from its
// mempool and its chain is resent only once ten minutes have passed since the
// first such read.
const BOUND_MS = 10 * 60_000;
const POLL_MS = 15_000;

// Passes every encoder call straight through; the budget is not the subject.
const unbudgeted = { call: (_method, invoke) => invoke() };

const SOURCE = Object.freeze({
    address: 'nZdogeEvictionSource',
    publicKey: `02${'44'.repeat(32)}`,
    addressId: 'doge-address-1',
});

function plan(actions) {
    return {
        jobId: 'doge-eviction-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: actions.map((actionString, index) => ({
            index, firstRow: index, rowCount: 1, actionString,
        })),
    };
}

class Crash extends Error {}

function world({ actions = ['SEND|1|DANK|recipient-a|1'], txStatus = true } = {}) {
    const chain = createFakeUtxoChain({
        source: SOURCE,
        autoMine: false,
        txStatus,
        laneOf: (action) => (action.endsWith('|chunk') ? 'P2SH' : 'OP_RETURN'),
    });
    let journal = structuredClone(plan(actions));
    let crashWhen = null;
    let controller = null;
    let last = null;
    const relayed = [];
    const progress = [];
    const signSpy = vi.spyOn(chain.signer, 'signPsbt');
    const store = {
        get: async () => structuredClone(journal),
        put: async (next) => {
            journal = structuredClone(next);
            if (crashWhen?.(journal)) {
                crashWhen = null;
                controller.abort(new Crash('process stopped'));
            }
        },
    };
    chain.hooks.beforeRequest = async (method, args) => {
        if (method === 'broadcast_tx') relayed.push(args[0]);
    };

    function start() {
        controller = new AbortController();
        return runJob({
            job: plan(actions),
            store,
            reconcile: reconcileJob,
            estimateFee: async (current) => ({ batchValues: current.batches.map(() => 5_000) }),
            signer: chain.signer,
            sdk: chain.sdk,
            signal: controller.signal,
            encoderPacer: unbudgeted,
            onProgress: (phase, data) => { progress.push({ phase, ...data }); },
        }).then((result) => { last = result; return result.status; }, (error) => (
            controller.signal.reason instanceof Crash || error instanceof Crash ? 'crashed' : `threw: ${error.message}`
        ));
    }

    return {
        chain,
        relayed,
        progress,
        phases: () => progress.map(({ phase }) => phase),
        signSpy,
        last: () => last,
        start,
        stop: () => controller?.abort(new Crash('test over')),
        crashOnWrite: (predicate) => { crashWhen = predicate; },
        edit: (change, index = 0) => change(journal.batches[index]),
        batch: (index = 0) => structuredClone(journal.batches[index]),
    };
}

async function until(predicate, label) {
    for (let step = 0; step < 400; step += 1) {
        if (predicate()) return;
        await vi.advanceTimersByTimeAsync(250);
    }
    throw new Error(`never reached: ${label}`);
}

// The run's status after one more poll, or 'still waiting' when it has not
// settled by then; a waiting run is stopped so no test leaves a loop running.
async function outcome(w, run) {
    let settled = null;
    run.then((status) => { settled = status; });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    if (settled !== null) return settled;
    w.stop();
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await run;
    return 'still waiting';
}

// Carriers a block holds, per action: more than one would be a slice paid twice.
function minedPerAction(chain) {
    const counts = {};
    for (const tx of chain.txs.values()) {
        if (tx.block === null || !(tx.role === 'carrier' || tx.role === 'reveal')) continue;
        counts[tx.action] = (counts[tx.action] ?? 0) + 1;
    }
    return counts;
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('large multi-send resend of an evicted carrier', () => {
    it('names its bound and cap', () => {
        expect(EVICTED_ABSENT_MS).toBe(BOUND_MS);
        expect(EVICTED_ABSENT_READS).toBe(4);
        expect(EVICTED_RESEND_LIMIT).toBe(3);
    });

    it('resends the journaled bytes of a carrier evicted while the job runs, once the bound has passed', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txHex, txid } = w.batch();
        const signed = w.signSpy.mock.calls.length;
        expect(w.chain.evict(txid)).toBe(true);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS - 30_000);
        expect(w.relayed.slice(before)).toEqual([]);

        await vi.advanceTimersByTimeAsync(60_000);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        expect(w.signSpy.mock.calls.length).toBe(signed);
        expect(w.chain.txs.get(txid)?.block).toBeNull();

        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
        expect(w.batch().resends).toEqual({ [txid]: 1 });
    });

    it('resends on Resume a carrier journaled as relayed and then evicted, and never signs again', async () => {
        const w = world();
        w.crashOnWrite((journal) => journal.batches[0].state === 'broadcast');
        expect(await w.start()).toBe('crashed');
        const { txHex, txid } = w.batch();
        expect(w.chain.evict(txid)).toBe(true);
        const signed = w.signSpy.mock.calls.length;
        const before = w.relayed.length;

        const resumed = w.start();
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        expect(w.signSpy.mock.calls.length).toBe(signed);

        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, resumed)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
    });

    it('resends nothing before the bound, and a read that finds the carrier again restarts it', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txid } = w.batch();
        w.chain.evict(txid);
        const before = w.relayed.length;

        // One status read at minute 8 still sees the carrier (a lagging node view).
        const evictedAt = Date.now();
        const rpc = w.chain.encoder.rpc;
        let seenAgain = false;
        w.chain.encoder.rpc = async (method, params) => {
            if (!seenAgain && Date.now() - evictedAt >= 8 * 60_000) {
                seenAgain = true;
                return { status: 'mempool' };
            }
            return rpc(method, params);
        };
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(seenAgain).toBe(true);
        expect(w.relayed.slice(before)).toEqual([]);

        await vi.advanceTimersByTimeAsync(8 * 60_000 + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toHaveLength(1);
        expect(await outcome(w, run)).toBe('still waiting');
    });

    it('does not resend when an input of the stored transaction is spent by another transaction', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txid, fundingOutpoint } = w.batch();
        w.chain.evict(txid);
        w.chain.spendElsewhere(fundingOutpoint);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(await outcome(w, run)).toBe('stopped');
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_INPUT_SPENT });
    });

    it('sends the stored funding bytes first when the funding transaction is gone as well', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txid, txHex, fundingTxid, fundingTxHex } = w.batch();
        const signed = w.signSpy.mock.calls.length;
        w.chain.evict(txid);
        w.chain.evict(fundingTxid);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(2 * BOUND_MS + 4 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([fundingTxHex, txHex]);
        expect(w.signSpy.mock.calls.length).toBe(signed);
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
        expect(w.batch().resends).toEqual({ [fundingTxid]: 1, [txid]: 1 });
    });

    it('stops without a resend when another transaction spent an input of the lost funding', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txid, fundingTxid } = w.batch();
        w.chain.evict(txid);
        w.chain.evict(fundingTxid);
        w.chain.spendElsewhere({ txid: 'source-utxo', vout: 0 });
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(await outcome(w, run)).toBe('stopped');
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_INPUT_SPENT });
    });

    it('stops when the lost funding has no stored bytes', async () => {
        const w = world();
        w.crashOnWrite((journal) => journal.batches[0].state === 'broadcast');
        expect(await w.start()).toBe('crashed');
        const { txid, fundingTxid } = w.batch();
        w.edit((batch) => { delete batch.fundingTxHex; });
        w.chain.evict(txid);
        w.chain.evict(fundingTxid);
        const before = w.relayed.length;

        const run = w.start();
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(await outcome(w, run)).toBe('stopped');
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_FUNDING_MISSING });
    });

    it.each([
        ['is sent again from its stored bytes when its inputs are unspent', false],
        ['stops the job when another transaction spent an input', true],
    ])('a funding transaction lost before any carrier %s', async (_title, spent) => {
        const w = world();
        w.crashOnWrite((journal) => journal.batches[0].fundingState === 'broadcast');
        expect(await w.start()).toBe('crashed');
        const { fundingTxid, fundingTxHex } = w.batch();
        w.chain.evict(fundingTxid);
        if (spent) w.chain.spendElsewhere({ txid: 'source-utxo', vout: 0 });
        const before = w.relayed.length;

        const run = w.start();
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        if (spent) {
            expect(await outcome(w, run)).toBe('stopped');
            expect(w.relayed.slice(before)).toEqual([]);
            expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_INPUT_SPENT });
            return;
        }
        expect(w.relayed[before]).toBe(fundingTxHex);
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(w.chain.accepted.filter(({ txid }) => txid === fundingTxid)).toHaveLength(2);
        expect(w.chain.accepted.filter(({ role }) => role === 'funding')).toHaveLength(2);
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
    });

    it('goes on with the others when the lost funding was only for a group left out', async () => {
        const w = world({ actions: ['SEND|1|DANK|recipient-a|1', 'SEND|1|DANK|recipient-b|1'] });
        w.crashOnWrite((journal) => journal.batches[0].fundingState === 'broadcast');
        expect(await w.start()).toBe('crashed');
        w.chain.evict(w.batch().fundingTxid);
        w.edit((batch) => { batch.state = 'skipped'; });
        w.edit((batch) => {
            for (const name of ['fundingOutpoint', 'fundingState', 'fundingTxHex', 'fundingTxid']) delete batch[name];
        }, 1);

        const run = w.start();
        await until(() => w.batch(1).state === 'broadcast', 'the other group sent');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-b|1': 1 });
    });

    it('waits for a readable answer about lost funding and leaves the job able to go on', async () => {
        const w = world();
        w.crashOnWrite((journal) => journal.batches[0].fundingState === 'broadcast');
        expect(await w.start()).toBe('crashed');
        w.chain.evict(w.batch().fundingTxid);
        const { getUTXOs } = w.chain.encoder;
        w.chain.encoder.getUTXOs = async () => { throw new Error('unreadable'); };
        const before = w.relayed.length;

        const run = w.start();
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(await outcome(w, run)).toBe('waiting');
        expect(w.last()).toMatchObject({ setupLost: true });
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch()).not.toHaveProperty('stopReason');

        w.chain.encoder.getUTXOs = getUTXOs;
        const resumed = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, resumed)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
    });

    it('keeps checking a confirmed batch without a stored answer until the answer can be read', async () => {
        const w = world();
        const first = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, first)).toBe('complete');
        w.edit((batch) => { delete batch.indexerCarrierBlock; });
        const { getTransaction, getAction } = w.chain.sdk;
        const unreadable = async () => { throw new Error('unreadable'); };
        Object.assign(w.chain.sdk, { getTransaction: unreadable, getAction: unreadable });
        const before = w.relayed.length;
        const signed = w.signSpy.mock.calls.length;

        for (let resume = 0; resume < 2; resume += 1) {
            expect(await outcome(w, w.start())).toBe('still waiting');
            expect(w.batch().state).toBe('confirmed');
            expect(hasIndexerVerdict(w.batch())).toBe(false);
        }

        Object.assign(w.chain.sdk, { getTransaction, getAction });
        expect(await outcome(w, w.start())).toBe('complete');
        expect(w.batch().state).toBe('confirmed');
        expect(hasIndexerVerdict(w.batch())).toBe(true);
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.signSpy.mock.calls.length).toBe(signed);
    });

    it('reads a confirmed batch again and then sends only the batches after it', async () => {
        const actions = ['SEND|1|DANK|recipient-a|1', 'SEND|1|DANK|recipient-b|1'];
        const w = world({ actions });
        w.crashOnWrite((journal) => journal.batches[0].state === 'confirmed');
        const first = w.start();
        await until(() => w.batch().state === 'broadcast', 'first carrier relayed');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, first)).toBe('crashed');
        w.edit((batch) => { delete batch.indexerCarrierBlock; });
        const { txHex } = w.batch();
        const before = w.relayed.length;

        const resumed = w.start();
        await until(() => w.batch(1).state === 'broadcast', 'second carrier relayed');
        expect(w.batch().state).toBe('confirmed');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, resumed)).toBe('complete');
        expect(w.relayed.slice(before)).not.toContain(txHex);
        expect(minedPerAction(w.chain)).toEqual({ [actions[0]]: 1, [actions[1]]: 1 });
    });

    it('sends a confirmed batch the network lost only from its stored bytes', async () => {
        const w = world();
        const first = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txid, txHex } = w.batch();
        const signed = w.signSpy.mock.calls.length;
        w.stop();
        await outcome(w, first);
        w.edit((batch) => { batch.state = 'confirmed'; });
        w.chain.evict(txid);
        const before = w.relayed.length;

        const resumed = w.start();
        await vi.advanceTimersByTimeAsync(BOUND_MS - POLL_MS);
        expect(w.relayed.slice(before)).toEqual([]);
        await vi.advanceTimersByTimeAsync(3 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, resumed)).toBe('complete');
        expect(w.signSpy.mock.calls.length).toBe(signed);
        expect(minedPerAction(w.chain)).toEqual({ 'SEND|1|DANK|recipient-a|1': 1 });
    });

    it('takes an already-known answer to a resend as sent', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txHex, txid } = w.batch();
        w.chain.evict(txid);
        const relay = w.chain.encoder.broadcastTx;
        w.chain.encoder.broadcastTx = async (hex) => {
            await relay(hex);
            throw Object.assign(new Error('Encoder RPC error: txn-already-known'), {
                code: 'ENCODER_RPC_ERROR', details: { rpcError: { message: 'txn-already-known' } },
            });
        };
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        expect(w.phases()).toContain('evicted-resend');
        expect(w.phases()).not.toContain('resend-refused');
        expect(w.batch().resends).toEqual({ [txid]: 1 });
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
    });

    it('keeps waiting through a refused resend and sends again after another bound', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txHex, txid } = w.batch();
        w.chain.evict(txid);
        const relay = w.chain.encoder.broadcastTx;
        let refusals = 0;
        w.chain.encoder.broadcastTx = async (hex) => {
            if (refusals === 0) {
                refusals += 1;
                throw Object.assign(new Error('Encoder RPC error: mempool min fee not met'), {
                    code: 'ENCODER_RPC_ERROR', details: { rpcError: { message: 'mempool min fee not met' } },
                });
            }
            return relay(hex);
        };
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(refusals).toBe(1);
        expect(w.phases()).toContain('resend-refused');
        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        expect(w.chain.txs.get(txid)?.block).toBeNull();
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(w.batch().resends).toEqual({ [txid]: 2 });
    });

    it('caps the resends of one carrier and then marks the batch for attention, across a Resume too', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        const { txHex, txid } = w.batch();
        // The node drops the carrier again every time it takes it.
        w.chain.evict(txid);
        w.chain.hooks.afterRequest = async (method, args) => {
            if (method === 'broadcast_tx' && args[0] === txHex) w.chain.evict(txid);
        };

        await vi.advanceTimersByTimeAsync((EVICTED_RESEND_LIMIT + 1) * (BOUND_MS + 2 * POLL_MS));
        expect(await outcome(w, run)).toBe('stopped');
        expect(w.relayed.filter((hex) => hex === txHex)).toHaveLength(1 + EVICTED_RESEND_LIMIT);
        expect(w.batch()).toMatchObject({
            state: 'stopped', stopReason: STOP_EVICTED_RESEND_LIMIT, resends: { [txid]: EVICTED_RESEND_LIMIT },
        });

        const before = w.relayed.length;
        expect(await outcome(w, w.start())).toBe('stopped');
        expect(w.relayed.length).toBe(before);
    });

    it('stops for the operator when the input check stays unanswered for another bound', async () => {
        const w = world();
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        w.chain.evict(w.batch().txid);
        w.chain.encoder.getUTXOs = async () => {
            throw Object.assign(new Error('Encoder RPC error: UTXO set too large'), { code: 'ENCODER_RPC_ERROR' });
        };
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.phases()).toContain('resend-undecided');
        expect(w.batch().state).toBe('broadcast');
        await vi.advanceTimersByTimeAsync(BOUND_MS);
        expect(await outcome(w, run)).toBe('stopped');
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_INPUT_UNCHECKED });
    });

    it('never resends while the encoder cannot say the carrier is absent', async () => {
        const w = world({ txStatus: false });
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'carrier relayed');
        w.chain.evict(w.batch().txid);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(3 * BOUND_MS);
        expect(w.relayed.slice(before)).toEqual([]);
        expect(w.batch().state).toBe('broadcast');
        expect(await outcome(w, run)).toBe('still waiting');
    });
});

describe('large multi-send resend of an evicted chunk batch', () => {
    const CHUNK = 'SEND|1|DANK|recipient-b|2|chunk';

    async function revealRelayed(w) {
        await until(() => w.batch().state === 'broadcast', 'commit relayed');
        w.chain.mineAll();
        await until(() => Boolean(w.batch().revealTxHex) && w.batch().state === 'broadcast', 'reveal relayed');
        return w.batch();
    }

    it('resends the commit and then the reveal, in that order, when both are gone', async () => {
        const w = world({ actions: [CHUNK] });
        const run = w.start();
        const batch = await revealRelayed(w);
        expect(batch.commitConfirmed).toBe(true);
        const signed = w.signSpy.mock.calls.length;
        // A reorg drops the mined commit and the node then loses both.
        w.chain.evict(batch.revealTxid);
        w.chain.evict(batch.commitTxid);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([batch.commitTxHex, batch.revealTxHex]);
        expect(w.signSpy.mock.calls.length).toBe(signed);

        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        expect(minedPerAction(w.chain)).toEqual({ [CHUNK]: 1 });
    });

    it('resends only the reveal when the commit is still held', async () => {
        const w = world({ actions: [CHUNK] });
        const run = w.start();
        const batch = await revealRelayed(w);
        w.chain.evict(batch.revealTxid);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([batch.revealTxHex]);

        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
    });

    it('stops when the node refuses a resent reveal because its commit output was spent elsewhere', async () => {
        const w = world({ actions: [CHUNK] });
        const run = w.start();
        const batch = await revealRelayed(w);
        w.chain.evict(batch.revealTxid);
        // Another reveal of the same commit (a by-hand recovery) holds its carrier output.
        w.chain.spendElsewhere({ txid: batch.commitTxid, vout: 0 });
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(await outcome(w, run)).toBe('stopped');
        // The reveal's input sits at a script address no read can list, so the
        // node's refusal is the check: the bytes are sent once and refused.
        expect(w.relayed.slice(before)).toEqual([batch.revealTxHex]);
        expect(w.batch()).toMatchObject({ state: 'stopped', stopReason: STOP_EVICTED_INPUT_SPENT });
        expect(minedPerAction(w.chain)).toEqual({});
    });

    it('resends a commit evicted before its reveal exists, then signs that reveal once', async () => {
        const w = world({ actions: [CHUNK] });
        const run = w.start();
        await until(() => w.batch().state === 'broadcast', 'commit relayed');
        const { txHex, txid } = w.batch();
        w.chain.evict(txid);
        const before = w.relayed.length;

        await vi.advanceTimersByTimeAsync(BOUND_MS + 2 * POLL_MS);
        expect(w.relayed.slice(before)).toEqual([txHex]);
        expect(w.batch().revealTxHex).toBeUndefined();

        w.chain.mineAll();
        await until(() => Boolean(w.batch().revealTxHex), 'reveal signed');
        w.chain.mineAll();
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(await outcome(w, run)).toBe('complete');
        const reveals = w.signSpy.mock.calls.filter(([input]) => w.chain.roleOfPsbt(input.psbtHex) === 'reveal');
        expect(reveals).toHaveLength(1);
        expect(minedPerAction(w.chain)).toEqual({ [CHUNK]: 1 });
    });
});
