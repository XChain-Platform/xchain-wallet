// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

const { assertCarrierBinding, assertPhaseFundingBound, carrierActions } = vi.hoisted(() => ({
    carrierActions: new Map(),
    assertPhaseFundingBound: vi.fn(),
    assertCarrierBinding: vi.fn(({ psbt, actionString }) => {
        if (carrierActions.get(psbt) !== actionString) {
            throw new Error('carrier mismatch');
        }
    }),
}));

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding, assertPhaseFundingBound,
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import {
    isMempoolReconvergenceRefusal,
    MEMPOOL_RECONVERGENCE_WAIT_MS,
    runJob,
} from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';

const THIRTY_MINUTES_MS = 30 * 60_000;
const INDEXER_STALL_WINDOW_MS = 4 * 60 * 60_000;

// Passes every encoder call straight through, for suites whose subject is not the budget.
const unbudgeted = { call: (_method, invoke) => invoke() };

const SOURCE = Object.freeze({
    address: 'bcrt1qmultisendsource',
    publicKey: `02${'11'.repeat(32)}`,
    addressId: 'address-1',
});
function plan() {
    return {
        jobId: 'job-1',
        chain: 'bitcoin-regtest',
        from: SOURCE,
        carrier: 'data',
        batches: [0, 1, 2].map((index) => ({
            index,
            firstRow: index * 10,
            rowCount: 10,
            actionString: `SEND|1|TOKEN|destination-${index}|${index + 1}`,
        })),
    };
}

// The explorer transaction record the SDK returns once the indexer has
// parsed the block. Batch N's carrier (txid-N) holds action 100 + N, and the
// status on it is only the summary of its first leg.
function actionIndexOf(txid) {
    const batch = Number(String(txid).split('-').at(-1));
    return Number.isInteger(batch) ? 100 + batch : 1;
}
function indexed(txid, status = 'valid') {
    return { tx_hash: txid, block_index: 7, actions: [{ action_index: actionIndexOf(txid), status }] };
}

// The explorer action record of a SEND, one status per leg.
function sendRecord(actionIndex, statuses) {
    return {
        action_index: actionIndex,
        action: 'SEND',
        status: statuses[0],
        sends: statuses.map((status, leg) => ({ destination: `destination-${leg}`, status })),
    };
}
const allValid = (count = 10) => Array.from({ length: count }, () => 'valid');

function memoryStore(initial, onPut) {
    let value = structuredClone(initial);
    return {
        get: vi.fn(async () => structuredClone(value)),
        put: vi.fn(async (next) => {
            value = structuredClone(next);
            await onPut?.(structuredClone(value));
        }),
        value: () => structuredClone(value),
    };
}

function harness({
    initial = plan(), mismatchAt = -1, missingAt = -1, crashHex = null, onPut,
    getTxBlock = vi.fn(async () => ({ block_height: 1 })),
    getTransaction = vi.fn(async (txid) => indexed(txid)),
    getStatus = vi.fn(async () => ({ last_block: { RBTC: 0 } })),
    // Every planned leg of batch N recorded valid under action 100 + N.
    getAction = vi.fn(async (actionIndex) => sendRecord(actionIndex, allValid(
        initial.batches.find((batch) => batch.index === actionIndex - 100)?.rowCount,
    ))),
} = {}) {
    const network = new Set();
    const broadcasts = [];
    const composed = new Map();
    let fundingBuild = 0;
    const createTx = vi.fn(async (request) => {
        if (request.customOutputs) {
            const psbt = fundingBuild === 0 ? 'funding-psbt' : `funding-psbt-${fundingBuild}`;
            fundingBuild += 1;
            const outputs = request.customOutputs.map((output, vout) => ({
                ...output, vout, scriptPubKey: `funding-script-${vout}`,
            }));
            const outputValue = outputs.reduce((sum, output) => sum + output.value, 0);
            composed.set(psbt, { inputs: [{ value: outputValue + 100 }], outputs });
            return { psbt, outputs };
        }
        // Each batch spends exactly its funding output, as the real encoder builds it.
        const spent = [{ prevTxHash: request.utxos[0].txid, prevTxIndex: request.utxos[0].vout }];
        const index = Number(request.data.split('-').at(-1).split('|')[0]);
        const carriedAction = index === missingAt
            ? null
            : (index === mismatchAt ? `${request.data}x` : request.data);
        if (request.encoding === 'TAPROOT') {
            const psbt = `batch-commit-${index}`;
            const revealPsbt = `batch-reveal-${index}`;
            const envelope = {
                commitTxid: `commit-txid-${index}`,
                commitVout: 0,
                commitValue: 900,
                commitAddress: `bcrt1penvelope${index}`,
            };
            composed.set(psbt, {
                inputs: spent,
                outputs: [{
                    address: envelope.commitAddress,
                    value: envelope.commitValue,
                    scriptPubKeyHex: `envelope-script-${index}`,
                }],
            });
            composed.set(revealPsbt, {
                actionString: carriedAction,
                inputs: [{
                    prevTxHash: envelope.commitTxid,
                    prevTxIndex: envelope.commitVout,
                    value: envelope.commitValue,
                    scriptPubKeyHex: `envelope-script-${index}`,
                }],
                outputs: [{ address: SOURCE.address, value: 800 }],
            });
            return {
                psbt,
                revealPsbt,
                envelope,
                actionString: request.data,
                encoding: 'TAPROOT',
            };
        }
        const psbt = `batch-psbt-${index}`;
        carrierActions.set(psbt, carriedAction);
        composed.set(psbt, {
            actionString: carriedAction,
            inputs: spent,
            outputs: [
                { address: null, value: 0, scriptPubKeyHex: '6a00' },
                { address: SOURCE.address, value: 500 },
            ],
        });
        return {
            psbt,
            actionString: request.data,
            encoding: 'OP_RETURN',
        };
    });
    const encoder = {
        createTx,
        getTxBlock,
        getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
        broadcastTx: vi.fn(async (hex) => {
            broadcasts.push(hex);
            network.add(hex);
            if (hex === crashHex) throw new Error('process crashed after relay accepted the tx');
        }),
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => {
            const suffix = psbtHex.startsWith('funding-psbt')
                ? psbtHex.replace('funding-psbt', 'funding')
                : psbtHex.split('-').at(-1);
            return { txHex: `signed-${suffix}`, txid: `txid-${suffix}` };
        }),
    };
    const sdk = {
        encoder,
        wallet: {
            decomposePsbt: vi.fn((psbt) => composed.get(psbt) ?? { inputs: [{}], outputs: [] }),
        },
        decoder: {
            decodeActionFromPsbt: vi.fn((psbt) => {
                const carried = composed.get(psbt)?.actionString;
                return carried === null
                    ? { ok: false, reason: 'NO_ACTION' }
                    : { ok: true, actionString: carried };
            }),
            assertEnvelopeCarrierBinding: vi.fn(({ revealPsbt, actionString }) => {
                const carried = composed.get(revealPsbt)?.actionString;
                if (carried !== actionString) throw new Error('envelope carrier mismatch');
            }),
        },
        config: { network: 'regtest' },
        explorer: { coin: 'RBTC' },
        ...(getTransaction ? { getTransaction } : {}),
        ...(getAction ? { getAction } : {}),
        ...(getStatus ? { getStatus } : {}),
    };
    const store = memoryStore(initial, onPut);
    const reconcile = vi.fn(async (job) => job.batches.map((batch) => {
        if (batch.state === 'confirmed') return 'done';
        if (batch.state === 'signed') return network.has(batch.txHex) ? 'done' : 'rebroadcast';
        if (batch.state === 'broadcast') return 'done';
        return null;
    }));
    const estimateFee = vi.fn(async (job) => ({
        batchValues: job.batches.map((_batch, index) => 1200 + (index * 100)),
    }));
    const options = { job: initial, store, reconcile, estimateFee, signer, sdk };
    return { broadcasts, createTx, encoder, estimateFee, network, options, sdk, signer, store };
}

function actionBroadcasts(h) {
    return h.broadcasts.filter((hex) => hex.startsWith('signed-') && !hex.startsWith('signed-funding'));
}

describe('runJob', () => {
    it('funds three batches once and broadcasts each approved action in order', async () => {
        const h = harness();
        const progress = vi.fn();
        const result = await runJob({ ...h.options, onProgress: progress });

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['signed-funding', 'signed-0', 'signed-1', 'signed-2']);
        expect(h.encoder.createTx.mock.calls[0][0].customOutputs).toEqual([
            { address: SOURCE.address, value: 1200 },
            { address: SOURCE.address, value: 1300 },
            { address: SOURCE.address, value: 1400 },
        ]);
        expect(h.encoder.createTx.mock.calls[1][0]).toMatchObject({
            data: plan().batches[0].actionString,
            feePerKb: 2000,
            utxos: [{ txid: 'txid-funding', vout: 0, value: 1200 }],
        });
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'confirmed', 'confirmed']);
        expect(progress).toHaveBeenCalledWith('waiting-confirmation', {
            batchIndex: 0, txid: 'txid-0',
        });
        expect(progress).toHaveBeenCalledWith('complete', { jobId: 'job-1' });
    });

    it('does not complete while the final batch remains unconfirmed', async () => {
        vi.useFakeTimers();
        try {
            let finalConfirmed = false;
            const getTxBlock = vi.fn(async (txid) => (
                txid !== 'txid-2' || finalConfirmed ? { block_height: 42 } : null
            ));
            const h = harness({ getTxBlock });
            const progress = vi.fn();
            let settled = false;
            const running = runJob({ ...h.options, onProgress: progress })
                .finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(0);

            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['confirmed', 'confirmed', 'broadcast']);
            expect(settled).toBe(false);
            expect(progress).not.toHaveBeenCalledWith('complete', { jobId: 'job-1' });

            finalConfirmed = true;
            await vi.advanceTimersByTimeAsync(15_000);
            await expect(running).resolves.toMatchObject({ status: 'complete' });
            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['confirmed', 'confirmed', 'confirmed']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not compose a second batch until the first carrier confirms', async () => {
        vi.useFakeTimers();
        try {
            let confirmed = false;
            const getTxBlock = vi.fn(async () => (
                confirmed ? { block_height: 42 } : null
            ));
            const h = harness({ getTxBlock });
            const running = runJob(h.options);

            await vi.advanceTimersByTimeAsync(0);
            const actionRequests = () => h.createTx.mock.calls
                .map(([request]) => request)
                .filter((request) => request.data);
            expect(actionRequests()).toHaveLength(1);
            expect(getTxBlock).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(14_999);
            expect(getTxBlock).toHaveBeenCalledTimes(1);
            expect(actionRequests()).toHaveLength(1);

            confirmed = true;
            await vi.advanceTimersByTimeAsync(1);
            await running;
            expect(actionRequests()).toHaveLength(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it('reads inclusion from getTxBlock and asks getTransaction only for the indexer verdict', async () => {
        vi.useFakeTimers();
        try {
            let reads = 0;
            const getTxBlock = vi.fn(async () => (
                ++reads >= 2 ? { block_index: 7 } : null
            ));
            const getTransaction = vi.fn(async (txid) => indexed(txid));
            const h = harness({ getTxBlock, getTransaction });
            const running = runJob(h.options);

            await vi.advanceTimersByTimeAsync(0);
            expect(getTxBlock).toHaveBeenCalledTimes(1);
            expect(getTransaction).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(14_999);
            expect(getTxBlock).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            await running;

            expect(getTxBlock).toHaveBeenCalledTimes(4);
            expect(getTransaction).toHaveBeenCalledTimes(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it('uses getTransaction when getTxBlock is unavailable', async () => {
        const getTransaction = vi.fn(async (txid) => indexed(txid));
        const h = harness({ getTxBlock: null, getTransaction });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        // One inclusion read and one indexer-verdict read per batch.
        expect(getTransaction).toHaveBeenCalledTimes(6);
        expect(getTransaction).toHaveBeenCalledWith('txid-0', 'tx_hash');
    });

    it('aborts while waiting for a carrier confirmation', async () => {
        vi.useFakeTimers();
        try {
            const controller = new AbortController();
            const getTxBlock = vi.fn(async () => null);
            const h = harness({ getTxBlock });
            const running = runJob({ ...h.options, signal: controller.signal });

            await vi.advanceTimersByTimeAsync(0);
            expect(getTxBlock).toHaveBeenCalledTimes(1);
            controller.abort();
            await expect(running).rejects.toMatchObject({ name: 'AbortError' });
            expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('waits for a resumed broadcast batch before composing the next batch', async () => {
        vi.useFakeTimers();
        try {
            const resumed = plan();
            resumed.batches = resumed.batches.slice(0, 2).map((batch, index) => ({
                ...batch,
                fundingOutpoint: {
                    txid: 'funding', vout: index, value: 1200, address: SOURCE.address,
                },
                ...(index === 0 ? {
                    state: 'broadcast', txHex: 'signed-0', txid: 'txid-0', txids: ['txid-0'],
                } : {}),
            }));
            let confirmed = false;
            const getTxBlock = vi.fn(async () => (
                confirmed ? { block_height: 42 } : null
            ));
            const h = harness({ initial: resumed, getTxBlock });
            h.options.reconcile = vi.fn(async () => ['unknown', null]);
            const running = runJob(h.options);

            await vi.advanceTimersByTimeAsync(0);
            expect(getTxBlock).toHaveBeenCalledWith('txid-0');
            expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(0);

            confirmed = true;
            await vi.advanceTimersByTimeAsync(15_000);
            await running;
            expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('confirms reconciled batches only after the indexer verdict', async () => {
        const resumed = plan();
        resumed.batches = resumed.batches.slice(0, 2).map((batch, index) => ({
            ...batch,
            fundingOutpoint: {
                txid: 'funding', vout: index, value: 1200, address: SOURCE.address,
            },
            state: 'broadcast',
            txHex: `signed-${index}`,
            txid: `txid-${index}`,
            txids: [`txid-${index}`],
        }));
        const h = harness({ initial: resumed, getTxBlock: null });
        h.options.reconcile = vi.fn(async () => ['done', 'done']);

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'confirmed']);
        expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(0);
    });

    it('fails the batch and stops the job when the indexer refuses its SEND', async () => {
        // A SEND refused whole is recorded as one refused leg.
        const refusal = 'invalid: SEND (too many legs)';
        const getTransaction = vi.fn(async (txid) => (
            indexed(txid, txid === 'txid-1' ? refusal : 'valid')
        ));
        const getAction = vi.fn(async (actionIndex) => (
            sendRecord(actionIndex, actionIndex === 101 ? [refusal] : allValid())
        ));
        const h = harness({ getTransaction, getAction });
        const progress = vi.fn();

        const result = await runJob({ ...h.options, onProgress: progress });

        expect(result.status).toBe('failed');
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'failed', 'planned']);
        expect(h.store.value().batches[1].failedReason).toBe(refusal);
        expect(progress).toHaveBeenCalledWith('failed', {
            batchIndex: 1, txid: 'txid-1', reason: refusal,
        });
        expect(progress).not.toHaveBeenCalledWith('complete', expect.anything());
        expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(2);

        const signs = h.signer.signPsbt.mock.calls.length;
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(signs);
        expect(actionBroadcasts(h)).toEqual(['signed-0', 'signed-1']);
    });

    it('holds a mined batch at broadcast until the indexer records a status', async () => {
        vi.useFakeTimers();
        try {
            let parsed = false;
            const getTransaction = vi.fn(async (txid) => (
                parsed ? indexed(txid) : { tx_hash: txid, block_index: 7, actions: [] }
            ));
            const h = harness({ getTransaction });
            let settled = false;
            const running = runJob(h.options).finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(0);
            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['broadcast', 'planned', 'planned']);
            expect(h.createTx.mock.calls.filter(([request]) => request.data)).toHaveLength(1);
            expect(settled).toBe(false);

            parsed = true;
            await vi.advanceTimersByTimeAsync(15_000);
            await expect(running).resolves.toMatchObject({ status: 'complete' });
            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['confirmed', 'confirmed', 'confirmed']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('refuses to run without an indexer reader', async () => {
        const h = harness({ getTransaction: null });
        await expect(runJob(h.options)).rejects.toThrow(/getTransaction/);
        expect(h.broadcasts).toEqual([]);

        const noLegs = harness({ getAction: null });
        await expect(runJob(noLegs.options)).rejects.toThrow(/getAction/);
        expect(noLegs.broadcasts).toEqual([]);
    });

    it('fails a batch when a later leg is refused, though the first leg was credited', async () => {
        const shortBalance = 'invalid: insufficient funds';
        const legs = allValid();
        legs[4] = shortBalance;
        const getAction = vi.fn(async (actionIndex) => (
            sendRecord(actionIndex, actionIndex === 101 ? legs : allValid())
        ));
        // The transaction summary carries the first leg's status, valid.
        const h = harness({ getAction });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });

        const batches = h.store.value().batches;
        expect(batches.map((batch) => batch.state)).toEqual(['confirmed', 'failed', 'planned']);
        expect(batches[1]).toMatchObject({
            failedReason: `1 of 10 legs refused (${shortBalance}); 9 credited`,
            refusedLegs: [4],
            creditedLegs: 9,
        });
        expect(getAction).toHaveBeenCalledWith(101);
        expect(actionBroadcasts(h)).toEqual(['signed-0', 'signed-1']);
    });

    it('records the credited legs when only the first leg is refused, and never resends them', async () => {
        const shortBalance = 'invalid: insufficient funds';
        const getTransaction = vi.fn(async (txid) => (
            indexed(txid, txid === 'txid-0' ? shortBalance : 'valid')
        ));
        const getAction = vi.fn(async (actionIndex) => (
            sendRecord(actionIndex, actionIndex === 100 ? [shortBalance, ...allValid(9)] : allValid())
        ));
        const h = harness({ getTransaction, getAction });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'failed',
            failedReason: `1 of 10 legs refused (${shortBalance}); 9 credited`,
            refusedLegs: [0],
            creditedLegs: 9,
        });

        const signs = h.signer.signPsbt.mock.calls.length;
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(signs);
        expect(actionBroadcasts(h)).toEqual(['signed-0']);
    });

    it('keeps a mined batch waiting past 30 minutes while the processed tip is behind its block', async () => {
        vi.useFakeTimers();
        try {
            let parsed = false;
            let tip = 11;
            const getTxBlock = vi.fn(async () => ({ block_height: 42 }));
            const getTransaction = vi.fn(async (txid) => (
                parsed ? indexed(txid) : { tx_hash: txid, block_index: 42, actions: [] }
            ));
            const getStatus = vi.fn(async () => ({ last_block: { RBTC: tip } }));
            const h = harness({ getTxBlock, getTransaction, getStatus });
            let settled = false;
            const running = runJob(h.options).finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(THIRTY_MINUTES_MS + 60_000);
            expect(settled).toBe(false);
            expect(h.store.value().batches[0].state).toBe('broadcast');

            tip = 12;
            await vi.advanceTimersByTimeAsync(15_000);
            await vi.advanceTimersByTimeAsync(INDEXER_STALL_WINDOW_MS - 15_000);
            expect(settled).toBe(false);
            parsed = true;
            await vi.advanceTimersByTimeAsync(15_000);
            await expect(running).resolves.toMatchObject({ status: 'complete' });
            expect(getStatus).toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops a mined batch when the processed tip reaches its block without a verdict, and never resends it', async () => {
        vi.useFakeTimers();
        try {
            let reads = 0;
            const getTxBlock = vi.fn(async () => ({ block_height: 42 }));
            const getTransaction = vi.fn(async (txid) => {
                reads += 1;
                if (reads === 1) throw new Error('temporary explorer read failure');
                return { tx_hash: txid, block_index: 42, actions: [] };
            });
            const getStatus = vi.fn(async () => ({ last_block: { RBTC: 42 } }));
            const h = harness({ getTxBlock, getTransaction, getStatus });
            let settled = false;
            const running = runJob(h.options).finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(0);
            expect(settled).toBe(false);
            await vi.advanceTimersByTimeAsync(15_000);
            expect(settled).toBe(true);
            await expect(running).resolves.toMatchObject({ status: 'needs-attention' });
            expect(h.store.value().batches[0].attentionReason)
                .toMatch(/^LARGE_MULTI_SEND_INDEXER_CAUGHT_UP_NO_VERDICT: .*block 42/);

            const signs = h.signer.signPsbt.mock.calls.length;
            const builds = h.createTx.mock.calls.length;
            for (let resume = 0; resume < 3; resume += 1) {
                await expect(runJob(h.options)).resolves.toMatchObject({ status: 'needs-attention' });
            }
            expect(h.signer.signPsbt).toHaveBeenCalledTimes(signs);
            expect(h.createTx).toHaveBeenCalledTimes(builds);
            expect(actionBroadcasts(h)).toEqual(['signed-0']);
            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['needs-attention', 'planned', 'planned']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops a mined batch after the processed tip does not move for four hours', async () => {
        vi.useFakeTimers();
        try {
            const getTxBlock = vi.fn(async () => ({ block_height: 42 }));
            const getTransaction = vi.fn(async (txid) => (
                { tx_hash: txid, block_index: 42, actions: [] }
            ));
            const getStatus = vi.fn(async () => ({ last_block: { RBTC: 11 } }));
            const h = harness({ getTxBlock, getTransaction, getStatus });
            let settled = false;
            const running = runJob(h.options).finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(INDEXER_STALL_WINDOW_MS - 15_000);
            expect(settled).toBe(false);
            await vi.advanceTimersByTimeAsync(15_000);
            expect(settled).toBe(true);
            await expect(running).resolves.toMatchObject({ status: 'needs-attention' });
            expect(h.store.value().batches[0].attentionReason)
                .toMatch(/^LARGE_MULTI_SEND_INDEXER_STALLED: .*four hours/);
            expect(actionBroadcasts(h)).toEqual(['signed-0']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('resumes a crash after signed by rebroadcasting the stored hex without signing again', async () => {
        const controller = new AbortController();
        let stopped = false;
        const h = harness({
            onPut: (job) => {
                if (!stopped && job.batches[0].state === 'signed') {
                    stopped = true;
                    controller.abort();
                }
            },
        });

        await expect(runJob({ ...h.options, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(actionBroadcasts(h)).toEqual([]);
        const signedCalls = h.signer.signPsbt.mock.calls.length;

        const result = await runJob(h.options);
        expect(result.status).toBe('complete');
        expect(actionBroadcasts(h)).toEqual(['signed-0', 'signed-1', 'signed-2']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(signedCalls + 2);
    });

    it('resumes a crash after broadcast as done without paying that batch twice', async () => {
        const h = harness({ crashHex: 'signed-0' });
        await expect(runJob(h.options)).rejects.toThrow('process crashed after relay accepted the tx');
        expect(h.store.value().batches[0].state).toBe('signed');

        h.encoder.broadcastTx.mockImplementation(async (hex) => {
            h.broadcasts.push(hex);
            h.network.add(hex);
        });
        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(actionBroadcasts(h).filter((hex) => hex === 'signed-0')).toHaveLength(1);
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'confirmed', 'confirmed']);
    });

    it('resumes past a signed funding wave that confirmed while the job was interrupted', async () => {
        const h = harness({ crashHex: 'signed-funding' });
        await expect(runJob(h.options)).rejects.toThrow('process crashed after relay accepted the tx');
        expect(h.store.value().batches.every((batch) => batch.fundingState === 'signed')).toBe(true);

        // Bitcoin Core 22 and later word a re-send of a confirmed txid this way, and the
        // SDK wraps the encoder's JSON-RPC error without structured reason data.
        h.encoder.broadcastTx.mockImplementation(async (hex) => {
            h.broadcasts.push(hex);
            if (hex === 'signed-funding') {
                throw Object.assign(
                    new Error('Encoder RPC error: Transaction outputs already in utxo set'),
                    {
                        name: 'SDKEncoderError',
                        code: 'ENCODER_RPC_ERROR',
                        details: {
                            method: 'broadcast_tx',
                            rpcError: { code: -32603, message: 'Transaction outputs already in utxo set' },
                            context: null,
                        },
                    },
                );
            }
            h.network.add(hex);
        });
        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.createTx.mock.calls.filter(([request]) => request.customOutputs)).toHaveLength(1);
        expect(actionBroadcasts(h)).toEqual(['signed-0', 'signed-1', 'signed-2']);
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'confirmed', 'confirmed']);
    });

    it('stops before signing when the composed action differs by one byte', async () => {
        const h = harness({ mismatchAt: 0 });
        const result = await runJob(h.options);

        expect(result.status).toBe('stopped');
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'stopped', stopReason: 'LARGE_MULTI_SEND_ACTION_MISMATCH',
        });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(1);
        expect(actionBroadcasts(h)).toEqual([]);
        await expect(h.createTx.mock.results[1].value).resolves.toMatchObject({
            actionString: plan().batches[0].actionString,
        });
    });

    it('stops when the composed transaction has no action even if the encoder names the plan', async () => {
        const h = harness({ missingAt: 0 });
        const result = await runJob(h.options);

        expect(result.status).toBe('stopped');
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'stopped', stopReason: 'LARGE_MULTI_SEND_ACTION_MISMATCH',
        });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(1);
        expect(actionBroadcasts(h)).toEqual([]);
        await expect(h.createTx.mock.results[1].value).resolves.toMatchObject({
            actionString: plan().batches[0].actionString,
        });
        expect(assertCarrierBinding).toHaveBeenCalledWith(expect.objectContaining({
            psbt: 'batch-psbt-0',
            actionString: plan().batches[0].actionString,
        }));
    });

    it('checks an envelope reveal against the approved bytes before signing it', async () => {
        const envelopeJob = plan();
        envelopeJob.carrier = 'envelope';
        const h = harness({ initial: envelopeJob });
        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.sdk.decoder.decodeActionFromPsbt).toHaveBeenCalledTimes(3);
        expect(h.sdk.decoder.assertEnvelopeCarrierBinding).toHaveBeenCalledTimes(3);
        expect(h.sdk.decoder.assertEnvelopeCarrierBinding).toHaveBeenCalledWith({
            revealPsbt: 'batch-reveal-0',
            actionString: envelopeJob.batches[0].actionString,
            rawData: null,
            network: 'regtest',
        });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(7);
        await expect(h.createTx.mock.results[1].value).resolves.toMatchObject({
            actionString: envelopeJob.batches[0].actionString,
        });
    });

    it('takes no action when any reconciliation result is unknown', async () => {
        const h = harness();
        h.options.reconcile = vi.fn(async () => ['unknown', null, null]);

        const result = await runJob(h.options);

        expect(result.status).toBe('waiting');
        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(h.store.put).not.toHaveBeenCalled();
    });

    it('caps each funding wave at 24 outputs', async () => {
        const large = plan();
        large.batches = Array.from({ length: 25 }, (_, index) => ({
            index,
            firstRow: index,
            rowCount: 1,
            actionString: `SEND|1|TOKEN|destination-${index}|${index + 1}`,
        }));
        const h = harness({ initial: large });
        h.encoder.getUTXOs = vi.fn(async () => [{
            txid: 'txid-funding', vout: 24, value: 100_000,
        }]);

        // 25 batches need more than one minute's encoder budget; pacing has its own tests.
        await runJob({ ...h.options, encoderPacer: unbudgeted });

        const funding = h.encoder.createTx.mock.calls
            .map(([request]) => request)
            .filter((request) => request.customOutputs);
        expect(funding.map((request) => request.customOutputs.length)).toEqual([24, 1]);
        expect(actionBroadcasts(h)).toHaveLength(25);
    });

    it('recognizes only the tracker code or exact leading reconvergence text', () => {
        expect(isMempoolReconvergenceRefusal(Object.assign(new Error('different'), {
            code: 'UTXO_TRACKER_NOT_READY',
        }))).toBe(true);
        expect(isMempoolReconvergenceRefusal(new Error(
            'Encoder RPC error: utxo-tracker has not reconverged its mempool yet, refreshing',
        ))).toBe(true);
        expect(isMempoolReconvergenceRefusal(new Error(
            'temporary: utxo-tracker has not reconverged its mempool yet',
        ))).toBe(false);
        expect(isMempoolReconvergenceRefusal(Object.assign(new Error('different'), {
            code: 'UTXO_TRACKER_HALTED',
        }))).toBe(false);
    });

    it('waits through reconvergence at the initial unsigned funding build', async () => {
        vi.useFakeTimers();
        try {
            const h = harness();
            const build = h.encoder.createTx;
            let remainingRefusals = 2;
            h.encoder.createTx = vi.fn(async (request) => {
                if (request.customOutputs && remainingRefusals > 0) {
                    remainingRefusals -= 1;
                    throw Object.assign(new Error('tracker refreshing'), { code: 'UTXO_TRACKER_NOT_READY' });
                }
                return build(request);
            });

            const running = runJob({ ...h.options, encoderPacer: unbudgeted });
            await vi.advanceTimersByTimeAsync(10_000);
            await expect(running).resolves.toMatchObject({ status: 'complete' });

            expect(h.encoder.createTx.mock.calls.filter(([request]) => request.customOutputs)).toHaveLength(3);
            expect(h.signer.signPsbt).toHaveBeenCalledTimes(4);
            expect(h.broadcasts).toEqual(['signed-funding', 'signed-0', 'signed-1', 'signed-2']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('waits between batches without signing, sending, skipping, or reusing one', async () => {
        vi.useFakeTimers();
        try {
            const h = harness();
            const build = h.encoder.createTx;
            let remainingRefusals = 2;
            h.encoder.createTx = vi.fn(async (request) => {
                if (request.data === plan().batches[1].actionString && remainingRefusals > 0) {
                    remainingRefusals -= 1;
                    throw new Error(
                        'utxo-tracker has not reconverged its mempool yet, refreshing',
                    );
                }
                return build(request);
            });

            const running = runJob({ ...h.options, encoderPacer: unbudgeted });
            await vi.advanceTimersByTimeAsync(0);
            expect(h.store.value().batches.map((batch) => batch.state))
                .toEqual(['confirmed', 'planned', 'planned']);
            expect(h.broadcasts).toEqual(['signed-funding', 'signed-0']);

            await vi.advanceTimersByTimeAsync(10_000);
            await expect(running).resolves.toMatchObject({ status: 'complete' });
            expect(h.broadcasts).toEqual(['signed-funding', 'signed-0', 'signed-1', 'signed-2']);
            expect(new Set(actionBroadcasts(h)).size).toBe(3);
            const batchInputs = h.encoder.createTx.mock.calls
                .map(([request]) => request)
                .filter((request) => request.data && !request.customOutputs)
                .filter((request) => remainingRefusals === 0 && request.utxos)
                .map((request) => `${request.utxos[0].txid}:${request.utxos[0].vout}`);
            expect(new Set(batchInputs)).toEqual(new Set([
                'txid-funding:0', 'txid-funding:1', 'txid-funding:2',
            ]));
            expect(new Set(h.encoder.createTx.mock.calls
                .map(([request]) => request.feePerKb)
                .filter(Boolean))).toEqual(new Set([2_000]));
            expect(h.encoder.createTx.mock.calls
                .filter(([request]) => request.data === plan().batches[1].actionString)).toHaveLength(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it('bounds reconvergence waits and leaves every other refusal unchanged', async () => {
        vi.useFakeTimers();
        try {
            const h = harness();
            const refusal = Object.assign(new Error('still refreshing'), {
                code: 'UTXO_TRACKER_NOT_READY',
            });
            h.encoder.createTx = vi.fn(async () => { throw refusal; });
            const running = runJob({ ...h.options, encoderPacer: unbudgeted });
            const rejected = expect(running).rejects.toBe(refusal);
            await vi.advanceTimersByTimeAsync(MEMPOOL_RECONVERGENCE_WAIT_MS);
            await rejected;
            expect(h.encoder.createTx).toHaveBeenCalledTimes(8);
            expect(h.signer.signPsbt).not.toHaveBeenCalled();
            expect(h.broadcasts).toEqual([]);

            const other = harness();
            const permanent = new Error('insufficient funds in the funding set');
            other.encoder.createTx = vi.fn(async () => { throw permanent; });
            await expect(runJob({ ...other.options, encoderPacer: unbudgeted })).rejects.toBe(permanent);
            expect(other.encoder.createTx).toHaveBeenCalledOnce();
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('restarts the full reconvergence clock after a different retry answer', async () => {
        vi.useFakeTimers();
        try {
            const h = harness();
            const refreshing = Object.assign(new Error('tracker refreshing'), {
                code: 'UTXO_TRACKER_NOT_READY',
            });
            const held = new Error(
                'options.exactInputs names 1 outpoint reserved by a transaction built in the last 5 minutes',
            );
            let calls = 0;
            h.encoder.createTx = vi.fn(async () => {
                calls += 1;
                if (calls === 2) throw held;
                throw refreshing;
            });
            const running = runJob({ ...h.options, encoderPacer: unbudgeted });
            const rejected = expect(running).rejects.toBe(refreshing);

            await vi.advanceTimersByTimeAsync(MEMPOOL_RECONVERGENCE_WAIT_MS);
            expect(h.encoder.createTx).toHaveBeenCalledTimes(6);
            expect(h.signer.signPsbt).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(35_000);
            await rejected;
            expect(h.encoder.createTx).toHaveBeenCalledTimes(10);
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancels a reconvergence wait unsigned and resumes the stored plan once', async () => {
        vi.useFakeTimers();
        try {
            const h = harness();
            const build = h.encoder.createTx;
            const controller = new AbortController();
            h.encoder.createTx = vi.fn(async (request) => {
                if (request.customOutputs) {
                    throw Object.assign(new Error('tracker refreshing'), {
                        code: 'UTXO_TRACKER_NOT_READY',
                    });
                }
                return build(request);
            });
            const running = runJob({
                ...h.options, signal: controller.signal, encoderPacer: unbudgeted,
            });
            await vi.advanceTimersByTimeAsync(0);
            controller.abort(new Error('wallet locked'));
            await expect(running).rejects.toThrow('wallet locked');
            expect(h.signer.signPsbt).not.toHaveBeenCalled();
            expect(h.broadcasts).toEqual([]);
            expect(h.store.value().batches.every((batch) => batch.state === undefined)).toBe(true);

            h.encoder.createTx = build;
            await expect(runJob({ ...h.options, encoderPacer: unbudgeted }))
                .resolves.toMatchObject({ status: 'complete' });
            expect(h.broadcasts).toEqual(['signed-funding', 'signed-0', 'signed-1', 'signed-2']);
        } finally {
            vi.useRealTimers();
        }
    });
});
