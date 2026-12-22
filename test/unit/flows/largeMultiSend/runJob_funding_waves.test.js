// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());

const { assertCarrierBinding, assertPhaseFundingBound } = vi.hoisted(() => ({
    assertCarrierBinding: vi.fn(),
    assertPhaseFundingBound: vi.fn(),
}));

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding, assertPhaseFundingBound,
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { createFakeLargeMultiSendHost } from '../../../helpers/fakeLargeMultiSendHost.js';

// Passes every encoder call straight through, for suites whose subject is not the budget.
const unbudgeted = { call: (_method, invoke) => invoke() };

const SOURCE = Object.freeze({
    address: 'bcrt1qfundingwavesource',
    publicKey: `02${'22'.repeat(32)}`,
    addressId: 'funding-wave-source',
});

async function plan(batchCount = 25) {
    const host = createFakeLargeMultiSendHost({ batchSize: 1 });
    const rows = Array.from({ length: batchCount }, (_, index) => ({
        to: `recipient-${index}`,
    }));
    const { jobId } = await host.messaging.largeMultiSendStart({
        walletId: 'wallet-funding-wave',
        chainId: 'bitcoin-regtest',
        from: SOURCE.address,
        rows,
        feeRate: 2,
    });
    const status = await host.messaging.largeMultiSendStatus({
        walletId: 'wallet-funding-wave', jobId,
    });
    return {
        jobId,
        chain: 'bitcoin-regtest',
        from: SOURCE,
        carrier: 'data',
        batches: status.batches.map((batch) => ({
            ...batch,
            actionString: `SEND|1|TOKEN|recipient-${batch.index}|1`,
        })),
    };
}

function memoryStore(initial) {
    let value = structuredClone(initial);
    return {
        get: vi.fn(async () => structuredClone(value)),
        put: vi.fn(async (next) => { value = structuredClone(next); }),
    };
}

async function harness({ batchCount = 25, getUTXOs } = {}) {
    const job = await plan(batchCount);
    const store = memoryStore(job);
    const broadcasts = [];
    let fundingBuild = 0;
    const createTx = vi.fn(async (request) => {
        if (request.customOutputs) {
            const number = fundingBuild;
            fundingBuild += 1;
            return {
                psbt: `funding-${number}`,
                outputs: [
                    ...request.customOutputs.map((output, vout) => ({
                        ...output, vout, scriptPubKey: `funding-script-${number}-${vout}`,
                    })),
                    {
                        address: SOURCE.address,
                        value: 900_000,
                        vout: request.customOutputs.length,
                        scriptPubKey: `change-script-${number}`,
                    },
                ],
            };
        }
        return {
            psbt: `batch-${request.data.split('-').at(-1).split('|')[0]}`,
            encoding: 'OP_RETURN',
        };
    });
    const encoder = {
        createTx,
        getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
        getTxBlock: vi.fn(async () => ({ block_height: 1 })),
        broadcastTx: vi.fn(async (txHex) => { broadcasts.push(txHex); }),
        ...(getUTXOs ? { getUTXOs } : {}),
    };
    const sdk = {
        getTransaction: vi.fn(async (txid) => ({
            tx_hash: txid, block_index: 1, actions: [{ action_index: 1, status: 'valid' }],
        })),
        // The indexer records every planned leg valid.
        getAction: vi.fn(async (actionIndex) => ({
            action_index: actionIndex,
            action: 'SEND',
            sends: Array.from({ length: 1 }, () => ({ status: 'valid' })),
        })),
        encoder,
        wallet: {
            decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs: [] })),
        },
        decoder: {},
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({
            txHex: `signed-${psbtHex}`,
            txid: `txid-${psbtHex}`,
        })),
    };
    const options = {
        job,
        store,
        sdk,
        signer,
        reconcile: vi.fn(async () => job.batches.map(() => null)),
        // Two waves of batches need more than one minute's encoder budget; pacing has its own tests.
        encoderPacer: unbudgeted,
        estimateFee: vi.fn(async (current) => ({
            batchValues: current.batches.map((_batch, index) => 1_200 + index),
        })),
    };
    return { broadcasts, createTx, encoder, options };
}

function fundingRequests(createTx) {
    return createTx.mock.calls
        .map(([request]) => request)
        .filter((request) => request.customOutputs);
}

describe('runJob funding waves', () => {
    it('waits for the previous funding change before building the next wave', async () => {
        vi.useFakeTimers();
        try {
            let reads = 0;
            const getUTXOs = vi.fn(async () => {
                reads += 1;
                return reads === 1 ? [] : [{
                    txid: 'txid-funding-0', vout: 24, value: 900_000,
                }];
            });
            const h = await harness({ getUTXOs });
            const running = runJob(h.options);

            await vi.advanceTimersByTimeAsync(0);
            expect(fundingRequests(h.createTx)).toHaveLength(1);
            expect(getUTXOs).toHaveBeenCalledTimes(1);
            expect(getUTXOs).toHaveBeenCalledWith(SOURCE.address);

            await vi.advanceTimersByTimeAsync(4_999);
            expect(fundingRequests(h.createTx)).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(1);

            await expect(running).resolves.toMatchObject({ status: 'complete' });
            expect(fundingRequests(h.createTx).map((request) => request.customOutputs.length))
                .toEqual([24, 1]);
            expect(getUTXOs).toHaveBeenCalledTimes(2);
            expect(h.broadcasts.slice(0, 2)).toEqual(['signed-funding-0', 'signed-funding-1']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('requires encoder.getUTXOs only when another funding wave remains', async () => {
        const h = await harness();

        await expect(runJob(h.options)).rejects.toThrow(
            'runJob: sdk.encoder.getUTXOs is required between funding waves',
        );
        expect(fundingRequests(h.createTx)).toHaveLength(1);

        const singleWave = await harness({ batchCount: 24 });
        await expect(runJob(singleWave.options)).resolves.toMatchObject({ status: 'complete' });
        expect(fundingRequests(singleWave.createTx)).toHaveLength(1);
    });

    it('fails clearly when the source UTXO read stalls through the bound', async () => {
        vi.useFakeTimers();
        try {
            const getUTXOs = vi.fn(() => new Promise(() => {}));
            const h = await harness({ getUTXOs });
            const running = runJob(h.options);
            const rejected = expect(running).rejects.toThrow(
                'change output did not appear in source UTXOs within 120000ms',
            );

            await vi.advanceTimersByTimeAsync(120_000);

            await rejected;
            expect(fundingRequests(h.createTx)).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
