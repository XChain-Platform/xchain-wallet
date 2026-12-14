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
    INDEXER_VERDICT_TIMEOUT_MS,
    runJob,
} from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';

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
            composed.set(psbt, { inputs: [{}], outputs });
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
        ...(getTransaction ? { getTransaction } : {}),
        ...(getAction ? { getAction } : {}),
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

    it('fails a stored batch over the SEND leg cap before funding or signing it', async () => {
        const stored = plan();
        stored.batches[0] = { ...stored.batches[0], state: 'confirmed', txid: 'txid-0', txids: ['txid-0'] };
        stored.batches[1] = { ...stored.batches[1], rowCount: 8000 };
        const h = harness({ initial: stored });
        const progress = vi.fn();

        const result = await runJob({ ...h.options, onProgress: progress });

        expect(result.status).toBe('failed');
        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['confirmed', 'failed', 'planned']);
        expect(h.store.value().batches[1].failedReason).toBe(
            'LARGE_MULTI_SEND_BATCH_OVER_SEND_CAP: batch carries 8000 legs, over the 1000-leg SEND cap',
        );
        expect(progress).toHaveBeenCalledWith('failed', expect.objectContaining({ batchIndex: 1 }));
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual([]);

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual([]);
    });

    it('fails a signed over-cap batch the network never saw instead of relaying it', async () => {
        const stored = plan();
        stored.batches[0] = {
            ...stored.batches[0],
            rowCount: 8000,
            state: 'signed',
            signedHex: 'signed-0',
            txHex: 'signed-0',
            txid: 'txid-0',
            txids: ['txid-0'],
            fundingOutpoint: { txid: 'txid-funding', vout: 0, value: 1200 },
        };
        const h = harness({ initial: stored });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'failed' });

        expect(h.store.value().batches.map((batch) => batch.state))
            .toEqual(['failed', 'planned', 'planned']);
        expect(h.store.value().batches[0].failedReason)
            .toMatch(/^LARGE_MULTI_SEND_BATCH_OVER_SEND_CAP: /);
        expect(h.broadcasts).toEqual([]);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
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

    it('marks a batch needs-attention when no full verdict arrives by the deadline, and never resends it', async () => {
        vi.useFakeTimers();
        try {
            // One leg still without a status: never a verdict.
            let answer = [...allValid(9), ''];
            const getAction = vi.fn(async (actionIndex) => sendRecord(actionIndex, answer));
            const h = harness({ getAction });
            const progress = vi.fn();
            let settled = false;
            const running = runJob({ ...h.options, onProgress: progress })
                .finally(() => { settled = true; });

            await vi.advanceTimersByTimeAsync(INDEXER_VERDICT_TIMEOUT_MS / 2);
            expect(settled).toBe(false);
            expect(h.store.value().batches[0].state).toBe('broadcast');

            await vi.advanceTimersByTimeAsync(INDEXER_VERDICT_TIMEOUT_MS / 2);
            expect(settled).toBe(true);
            await expect(running).resolves.toMatchObject({ status: 'needs-attention' });
            const held = h.store.value().batches;
            expect(held.map((batch) => batch.state)).toEqual(['needs-attention', 'planned', 'planned']);
            expect(held[0].attentionReason).toMatch(/^LARGE_MULTI_SEND_INDEXER_VERDICT_TIMEOUT: /);
            expect(progress).toHaveBeenCalledWith('needs-attention', expect.objectContaining({ batchIndex: 0 }));
            expect(progress).not.toHaveBeenCalledWith('complete', expect.anything());

            // Terminal: resumes send nothing, fund nothing and never complete,
            // even once the indexer would answer.
            const signs = h.signer.signPsbt.mock.calls.length;
            const builds = h.createTx.mock.calls.length;
            answer = allValid();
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

    it('counts the verdict deadline from the first wait, across a resume and read errors', async () => {
        vi.useFakeTimers();
        try {
            const getTransaction = vi.fn(async () => { throw new Error('explorer unavailable'); });
            const h = harness({ getTransaction });
            const controller = new AbortController();
            const first = runJob({ ...h.options, signal: controller.signal })
                .then(() => 'finished', (error) => error.name);

            await vi.advanceTimersByTimeAsync(INDEXER_VERDICT_TIMEOUT_MS - 60_000);
            controller.abort();
            await expect(first).resolves.toBe('AbortError');
            expect(h.store.value().batches[0].state).toBe('broadcast');

            let settled = false;
            const resumed = runJob(h.options).finally(() => { settled = true; });
            await vi.advanceTimersByTimeAsync(60_000);
            expect(settled).toBe(true);
            await expect(resumed).resolves.toMatchObject({ status: 'needs-attention' });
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
});
