// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { assertCarrierBinding, assertPhaseFundingBound, assertRevealInputsBound } = vi.hoisted(() => ({
    assertCarrierBinding: vi.fn(),
    assertPhaseFundingBound: vi.fn(),
    assertRevealInputsBound: vi.fn(),
}));

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding, assertPhaseFundingBound,
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound }));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';

const SOURCE = Object.freeze({
    address: 'nZdogeSourceAddress',
    publicKey: `02${'22'.repeat(32)}`,
    addressId: 'doge-address-1',
});
const ACTION = 'SEND|1|DOGECOIN|destination|1';
const FUNDING = Object.freeze({
    txid: 'funding-txid', vout: 0, value: 10_000, address: SOURCE.address,
});

// The SDK's own shape for an encoder 429 that survived its retry budget.
function rateLimited(method, seconds = 59) {
    return Object.assign(
        new Error(`Encoder returned HTTP 429 for method ${method}; retry after ${seconds} seconds`),
        { name: 'SDKRateLimitedError', code: 'RATE_LIMITED', service: 'encoder', retryAfterSeconds: seconds },
    );
}

function job(batch = {}) {
    return {
        jobId: 'doge-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: [{
            index: 0,
            firstRow: 0,
            rowCount: 400,
            actionString: ACTION,
            fundingOutpoint: FUNDING,
            ...batch,
        }],
    };
}

function memoryStore(initial) {
    let value = structuredClone(initial);
    return {
        get: vi.fn(async () => structuredClone(value)),
        put: vi.fn(async (next) => { value = structuredClone(next); }),
        value: () => structuredClone(value),
    };
}

function harness(initial = job()) {
    const store = memoryStore(initial);
    const broadcasts = [];
    const encoder = {
        createTx: vi.fn(async () => ({
            psbt: 'commit-psbt',
            encoding: 'P2SH',
            carrierScripts: ['carrier-script'],
        })),
        spendP2sh: vi.fn(async () => ({ psbt: 'reveal-psbt' })),
        broadcastTx: vi.fn(async (hex) => { broadcasts.push(hex); }),
        getTxBlock: vi.fn(async () => ({ block_height: 100 })),
        getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
        // Answer get_tx_status from what a broadcast handed the node.
        rpc: vi.fn(async (_method, { txid }) => ({
            status: broadcasts.includes(txid.replace('-txid', '-hex')) ? 'mempool' : 'unknown',
        })),
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => (
            psbtHex === 'commit-psbt'
                ? { txHex: 'commit-hex', txid: 'commit-txid' }
                : { txHex: 'reveal-hex', txid: 'reveal-txid' }
        )),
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
            decomposePsbt: vi.fn((psbt) => (psbt === 'commit-psbt' ? {
                inputs: [{ prevTxHash: FUNDING.txid, prevTxIndex: FUNDING.vout }],
                outputs: [
                    { address: null, scriptPubKeyHex: `a914${'11'.repeat(20)}87`, scriptType: 'p2sh', value: 546 },
                    { address: SOURCE.address, value: 9000 },
                ],
            } : { inputs: [{}], outputs: [{ address: SOURCE.address, value: 500 }] })),
        },
        decoder: {},
        config: { network: 'dogecoin' },
    };
    const reconcile = vi.fn(async (current) => current.batches.map((batch) => (
        batch.state === 'broadcast' ? 'done' : null
    )));
    const options = {
        job: initial, store, reconcile, estimateFee: vi.fn(), signer, sdk,
    };
    return { broadcasts, encoder, options, sdk, signer, store };
}

function explorerKnowsOnlyBroadcasts(h) {
    const read = h.sdk.getTransaction.getMockImplementation();
    h.sdk.getTransaction.mockImplementation(async (txid) => {
        if (h.broadcasts.includes(txid.replace('-txid', '-hex'))) return read(txid);
        throw Object.assign(new Error('Explorer returned HTTP 404'), { code: 'EXPLORER_HTTP_404' });
    });
}

describe('runJob under the encoder rate limit', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        assertCarrierBinding.mockClear();
        assertPhaseFundingBound.mockReset();
        assertRevealInputsBound.mockClear();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('waits out Retry-After and resends a refused reveal instead of stranding the slice', async () => {
        const h = harness();
        let refused = false;
        h.encoder.broadcastTx.mockImplementation(async (hex) => {
            if (hex === 'reveal-hex' && !refused) {
                refused = true;
                throw rateLimited('broadcast_tx');
            }
            h.broadcasts.push(hex);
        });
        const progress = vi.fn();
        let settled = false;
        const running = runJob({ ...h.options, onProgress: progress })
            .then((value) => { settled = true; return value; }, (error) => { settled = true; throw error; });
        running.catch(() => {});

        await vi.advanceTimersByTimeAsync(0);
        expect(progress).toHaveBeenCalledWith('rate-limited', {
            method: 'broadcast_tx', retryAfterSeconds: 59, attempt: 1,
        });
        // Nothing is resent before the encoder's window has passed.
        await vi.advanceTimersByTimeAsync(58_000);
        expect(settled).toBe(false);
        expect(h.broadcasts).toEqual(['commit-hex']);

        await vi.advanceTimersByTimeAsync(1_000);
        await expect(running).resolves.toMatchObject({ status: 'complete' });
        expect(h.broadcasts).toEqual(['commit-hex', 'reveal-hex']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(2);
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'confirmed', txids: ['commit-txid', 'reveal-txid'],
        });
    });

    it('waits out Retry-After on a refused build and on a refused reveal build', async () => {
        const h = harness();
        h.encoder.createTx.mockRejectedValueOnce(rateLimited('create_tx', 30));
        h.encoder.spendP2sh.mockRejectedValueOnce(rateLimited('spend_p2sh', 20));
        const running = runJob(h.options);
        running.catch(() => {});

        await vi.advanceTimersByTimeAsync(30_000);
        await vi.advanceTimersByTimeAsync(20_000);
        await expect(running).resolves.toMatchObject({ status: 'complete' });
        expect(h.encoder.createTx).toHaveBeenCalledTimes(2);
        expect(h.encoder.spendP2sh).toHaveBeenCalledTimes(2);
        expect(h.broadcasts).toEqual(['commit-hex', 'reveal-hex']);
    });

    it('gives up after a bounded number of refusals and keeps the signed reveal for resume', async () => {
        const h = harness();
        h.encoder.broadcastTx.mockImplementation(async (hex) => {
            if (hex === 'reveal-hex') throw rateLimited('broadcast_tx', 1);
            h.broadcasts.push(hex);
        });
        const running = runJob(h.options);
        running.catch(() => {});

        await vi.advanceTimersByTimeAsync(10_000);
        await expect(running).rejects.toThrow(/HTTP 429 for method broadcast_tx/);
        expect(h.encoder.broadcastTx.mock.calls.filter(([hex]) => hex === 'reveal-hex')).toHaveLength(5);
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'signed', revealTxHex: 'reveal-hex', commitTxid: 'commit-txid',
        });
    });

    it('resends a stored envelope reveal on resume when its commit confirmed and the funding reads spent', async () => {
        const initial = job({
            state: 'signed',
            signedHex: 'reveal-hex',
            txHex: 'reveal-hex',
            txid: 'reveal-txid',
            txids: ['commit-txid', 'reveal-txid'],
            commitTxHex: 'commit-hex',
            commitTxid: 'commit-txid',
        });
        initial.carrier = 'envelope';
        const h = harness(initial);
        h.encoder.getTxBlock.mockImplementation(async (txid) => (
            txid === 'commit-txid' || h.broadcasts.includes('reveal-hex') ? { block_height: 100 } : null
        ));
        h.encoder.rpc.mockImplementation(async (_method, { txid }) => ({
            status: txid === 'commit-txid' ? 'chain' : 'unknown',
        }));
        // Show the funding output spent by this batch's own commit, so only the
        // node's answers for the reveal and the commit can clear the resend.
        h.encoder.getUTXOs = vi.fn(async () => []);
        explorerKnowsOnlyBroadcasts(h);
        h.options.reconcile = reconcileJob;

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['reveal-hex']);
        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.store.value().batches[0]).toMatchObject({ state: 'confirmed', commitConfirmed: true });
    });

    it('re-sends the stored commit and reveal, never stopping, when the node holds neither', async () => {
        const initial = job({
            state: 'signed',
            signedHex: 'reveal-hex',
            txHex: 'reveal-hex',
            txid: 'reveal-txid',
            txids: ['commit-txid', 'reveal-txid'],
            commitTxHex: 'commit-hex',
            commitTxid: 'commit-txid',
        });
        initial.carrier = 'envelope';
        const h = harness(initial);
        h.encoder.getTxBlock.mockImplementation(async () => (
            h.broadcasts.includes('reveal-hex') ? { block_height: 101 } : null
        ));
        explorerKnowsOnlyBroadcasts(h);
        h.options.reconcile = reconcileJob;

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['commit-hex', 'reveal-hex']);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it.each(['unknown', 'stop'])('keeps a stored reveal waiting on a "%s" verdict, which proves no absence', async (verdict) => {
        const initial = job({
            state: 'signed',
            signedHex: 'reveal-hex',
            txHex: 'reveal-hex',
            txid: 'reveal-txid',
            txids: ['commit-txid', 'reveal-txid'],
            encoding: 'P2SH',
            carrierScripts: ['carrier-script'],
            commitTxHex: 'commit-hex',
            commitTxid: 'commit-txid',
            commitConfirmed: true,
            revealTxHex: 'reveal-hex',
            revealTxid: 'reveal-txid',
        });
        const h = harness(initial);
        h.options.reconcile = vi.fn(async () => [verdict]);

        const result = await runJob(h.options);

        expect(result.status).toBe('waiting');
        expect(h.broadcasts).toEqual([]);
        expect(h.store.value()).toEqual(initial);
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });
});

describe('runJob resume of stored signed bytes', () => {
    function stored(batch) {
        return job({
            state: 'signed',
            signedHex: 'carrier-hex',
            txHex: 'carrier-hex',
            txid: 'carrier-txid',
            txids: ['carrier-txid'],
            ...batch,
        });
    }

    it('resends a signed single-transaction batch the reconciler cannot place, signing nothing', async () => {
        const h = harness(stored());
        h.options.reconcile = vi.fn(async () => ['unknown']);

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['carrier-hex']);
        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.store.value().batches[0]).toMatchObject({ state: 'confirmed', txid: 'carrier-txid' });
    });

    it('resends a relayed batch the reconciler reads as stopped instead of stopping the job', async () => {
        const h = harness(stored({ state: 'broadcast' }));
        h.options.reconcile = vi.fn(async () => ['stop']);

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['carrier-hex']);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.store.value().batches[0].state).toBe('confirmed');
    });

    it('takes a resent transaction refused as spent for delivered when a block already holds it', async () => {
        const h = harness(stored());
        h.options.reconcile = vi.fn(async () => ['unknown']);
        h.encoder.broadcastTx.mockRejectedValue(Object.assign(
            new Error('Encoder RPC error: bad-txns-inputs-missingorspent'),
            { code: 'ENCODER_RPC_ERROR' },
        ));

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.encoder.getTxBlock).toHaveBeenCalledWith('carrier-txid');
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('surfaces a resent transaction refused as spent when no block holds it', async () => {
        const h = harness(stored());
        h.options.reconcile = vi.fn(async () => ['unknown']);
        h.encoder.getTxBlock.mockResolvedValue(null);
        h.encoder.broadcastTx.mockRejectedValue(Object.assign(
            new Error('Encoder RPC error: bad-txns-inputs-missingorspent'),
            { code: 'ENCODER_RPC_ERROR' },
        ));

        await expect(runJob(h.options)).rejects.toThrow(/missingorspent/);
        expect(h.store.value().batches[0]).toMatchObject({ state: 'signed', txHex: 'carrier-hex' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });
});

describe('runJob funding-change wait pacing', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('reads the source UTXOs well under the encoder budget between funding waves', async () => {
        vi.useFakeTimers();
        const batches = Array.from({ length: 25 }, (_, index) => ({
            index, firstRow: index, rowCount: 1, actionString: `${ACTION}-${index}`,
        }));
        const h = harness({ ...job(), batches });
        let fundingBuilds = 0;
        const built = new Map();
        h.encoder.createTx.mockImplementation(async (request) => {
            fundingBuilds += 1;
            const psbt = `funding-psbt-${fundingBuilds}`;
            const outputs = request.customOutputs.map((output, vout) => ({
                ...output, vout, scriptPubKey: `funding-script-${vout}`,
            }));
            const outputValue = outputs.reduce((sum, output) => sum + output.value, 0);
            built.set(psbt, { inputs: [{ value: outputValue + 100 }], outputs });
            return { psbt, outputs };
        });
        h.sdk.wallet.decomposePsbt.mockImplementation((psbt) => built.get(psbt) ?? { inputs: [{}], outputs: [] });
        h.signer.signPsbt.mockImplementation(async ({ psbtHex }) => ({
            txHex: `signed-${psbtHex}`, txid: `txid-${psbtHex}`,
        }));
        h.encoder.getUTXOs = vi.fn(async () => []);
        h.options.estimateFee = vi.fn(async (current) => ({
            batchValues: current.batches.map(() => 1_000),
        }));
        const running = runJob(h.options);
        running.catch(() => {});

        await vi.advanceTimersByTimeAsync(60_000);
        // One minute of waiting for the first wave's change to show must leave
        // most of the encoder's 60-a-minute budget for the builds around it.
        expect(h.encoder.getUTXOs.mock.calls.length).toBeLessThanOrEqual(15);
        await vi.advanceTimersByTimeAsync(61_000);
        await expect(running).rejects.toThrow(/change output did not appear/);
    });
});
