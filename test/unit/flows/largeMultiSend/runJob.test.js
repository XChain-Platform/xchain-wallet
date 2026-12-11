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

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';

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
    getTxBlock = vi.fn(async () => ({ block_height: 1 })), getTransaction,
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

    it('selects getTxBlock once and never falls through to getTransaction', async () => {
        vi.useFakeTimers();
        try {
            let reads = 0;
            const getTxBlock = vi.fn(async () => (
                ++reads >= 2 ? { block_index: 7 } : null
            ));
            const getTransaction = vi.fn(async () => ({ block_index: 7 }));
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
            expect(getTransaction).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('uses getTransaction when getTxBlock is unavailable', async () => {
        const getTransaction = vi.fn(async () => ({ block_index: 7 }));
        const h = harness({ getTxBlock: null, getTransaction });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(getTransaction).toHaveBeenCalledTimes(3);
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

    it('accepts reconciler confirmation when no polling reader is available', async () => {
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

        await runJob(h.options);

        const funding = h.encoder.createTx.mock.calls
            .map(([request]) => request)
            .filter((request) => request.customOutputs);
        expect(funding.map((request) => request.customOutputs.length)).toEqual([24, 1]);
        expect(actionBroadcasts(h)).toHaveLength(25);
    });
});
