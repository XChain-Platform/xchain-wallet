// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A large multi-send decodes the funding split and every batch commit before
// signing: an output the job never asked for, or a coin beside the batch's own
// funding output, is refused unsigned.

import { describe, expect, it, vi } from 'vitest';

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(),
    assertPhaseFundingBound: vi.fn(),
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
const ATTACKER = { address: 'bcrt1qattacker', value: 900000, scriptType: 'p2wpkh' };
const DATA_OUTPUT = { address: null, value: 0, scriptPubKeyHex: '6a0c53454e447c317c544f4b454e', scriptType: 'unknown' };

// Fake encoder whose answers are recorded as the decompositions the SDK would return.
function fakeCreateTx(decoded, {
    fundingExtra, fundingNoChange, batchExtraOutput, batchExtraInput,
}) {
    return vi.fn(async (request) => {
        if (request.customOutputs) {
            const outputs = request.customOutputs.map((output, vout) => ({ ...output, vout }));
            const change = { address: SOURCE.address, value: 3790, vout: outputs.length };
            const fundingOutputs = fundingNoChange ? outputs : [...outputs, change];
            decoded.set('funding-psbt', {
                inputs: [{ prevTxHash: 'aa'.repeat(32), prevTxIndex: 0, value: 5000 }],
                outputs: fundingExtra ? [...fundingOutputs, ATTACKER] : fundingOutputs,
            });
            return { psbt: 'funding-psbt', outputs };
        }
        const funding = request.utxos[0];
        decoded.set('batch-psbt-0', {
            inputs: [
                { prevTxHash: funding.txid, prevTxIndex: funding.vout },
                ...(batchExtraInput ? [{ prevTxHash: 'ee'.repeat(32), prevTxIndex: 2 }] : []),
            ],
            outputs: [
                DATA_OUTPUT,
                { address: SOURCE.address, value: 800, scriptType: 'p2wpkh' },
                ...(batchExtraOutput ? [ATTACKER] : []),
            ],
        });
        return { psbt: 'batch-psbt-0', encoding: 'OP_RETURN' };
    });
}

function harness({
    fundingExtra = false, fundingNoChange = false, batchExtraOutput = false, batchExtraInput = false,
} = {}) {
    const decoded = new Map();
    const createTx = fakeCreateTx(decoded, {
        fundingExtra, fundingNoChange, batchExtraOutput, batchExtraInput,
    });
    const broadcasts = [];
    const sdk = {
        getTransaction: vi.fn(async (txid) => ({
            tx_hash: txid, block_index: 1, actions: [{ action_index: 1, status: 'valid' }],
        })),
        // The indexer records every planned leg valid.
        getAction: vi.fn(async (actionIndex) => ({
            action_index: actionIndex,
            action: 'SEND',
            sends: Array.from({ length: 10 }, () => ({ status: 'valid' })),
        })),
        encoder: {
            createTx,
            getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
            broadcastTx: vi.fn(async (hex) => { broadcasts.push(hex); }),
            getTxBlock: vi.fn(async () => ({ block_height: 1 })),
        },
        wallet: { decomposePsbt: vi.fn((psbt) => decoded.get(psbt)) },
        decoder: {},
        config: { network: 'regtest' },
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({
            txHex: `signed-${psbtHex}`,
            txid: psbtHex === 'funding-psbt' ? 'ab'.repeat(32) : 'cd'.repeat(32),
        })),
    };
    let stored = {
        jobId: 'job-1',
        chain: 'bitcoin-regtest',
        from: SOURCE,
        carrier: 'data',
        batches: [{ index: 0, firstRow: 0, rowCount: 10, actionString: 'SEND|1|TOKEN|destination-0|1' }],
    };
    const store = {
        get: vi.fn(async () => structuredClone(stored)),
        put: vi.fn(async (next) => { stored = structuredClone(next); }),
    };
    const options = {
        job: structuredClone(stored),
        store,
        reconcile: vi.fn(async (job) => job.batches.map(() => null)),
        estimateFee: vi.fn(async () => ({ batchValues: [1200] })),
        signer,
        sdk,
    };
    return { broadcasts, options, signer };
}

function signed(h) {
    return h.signer.signPsbt.mock.calls.map(([args]) => args.psbtHex);
}

describe('runJob binds each encoder answer before signing', () => {
    it('refuses a funding split that pays an output the job never asked for', async () => {
        const h = harness({ fundingExtra: true });
        const outcome = await runJob(h.options).then((result) => result, (error) => error);
        expect(outcome).toMatchObject({ name: 'TamperDetectedError' });
        expect(signed(h)).toEqual([]);
        expect(h.broadcasts).toEqual([]);
    });

    it('refuses a funding split that omits change before the signer sees it', async () => {
        const h = harness({ fundingNoChange: true });
        await expect(runJob(h.options)).rejects.toMatchObject({
            name: 'TamperDetectedError',
            details: expect.objectContaining({ reason: 'fee-over-ceiling' }),
        });
        expect(signed(h)).toEqual([]);
        expect(h.broadcasts).toEqual([]);
    });

    it('stops a batch whose commit pays an output beside change and the carrier', async () => {
        const h = harness({ batchExtraOutput: true });
        const result = await runJob(h.options);
        expect(result.status).toBe('stopped');
        expect(signed(h)).toEqual(['funding-psbt']);
        expect(h.broadcasts).toEqual(['signed-funding-psbt']);
    });

    it('stops a batch whose commit spends a coin beside its funding output', async () => {
        const h = harness({ batchExtraInput: true });
        const result = await runJob(h.options);
        expect(result.status).toBe('stopped');
        expect(signed(h)).toEqual(['funding-psbt']);
    });

    it('signs and broadcasts an honest funding split and batch', async () => {
        const h = harness();
        const result = await runJob(h.options);
        expect(result.status).toBe('complete');
        expect(signed(h)).toEqual(['funding-psbt', 'batch-psbt-0']);
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-batch-psbt-0']);
    });
});
