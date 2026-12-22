// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

const { assertCarrierBinding, assertPhaseFundingBound, carrierActions } = vi.hoisted(() => ({
    carrierActions: new Map(),
    assertPhaseFundingBound: vi.fn(),
    assertCarrierBinding: vi.fn(({ psbt, actionString }) => {
        if (carrierActions.get(psbt) !== actionString) throw new Error('mismatch');
    }),
}));

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding, assertPhaseFundingBound,
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';

const PUBLIC_KEY = `02${'11'.repeat(32)}`;

function harness({ carrier, addressType, chain }) {
    const source = {
        address: `${addressType}-source`,
        publicKey: PUBLIC_KEY,
        addressId: 'source-1',
    };
    const batch = {
        index: 0,
        actionString: 'SEND|1|PEPE|destination|1',
        fundingOutpoint: {
            txid: 'funding-txid',
            vout: 0,
            value: 1200,
            scriptPubKey: 'funding-script',
        },
    };
    const job = {
        jobId: 'job-1',
        chain,
        from: source,
        carrier,
        batches: [batch],
    };
    let stored = structuredClone(job);
    const decomposed = new Map();
    const funding = [{ prevTxHash: batch.fundingOutpoint.txid, prevTxIndex: batch.fundingOutpoint.vout }];
    const createTx = vi.fn(async (request) => {
        if (request.encoding !== 'TAPROOT') {
            carrierActions.set('data-psbt', request.data);
            decomposed.set('data-psbt', {
                actionString: request.data,
                inputs: funding,
                outputs: [{ address: null, value: 0, scriptPubKeyHex: '6a00' }],
            });
            return { psbt: 'data-psbt', encoding: 'OP_RETURN' };
        }
        const envelope = {
            commitTxid: 'commit-txid',
            commitVout: 0,
            commitValue: 900,
            commitAddress: 'envelope-address',
        };
        decomposed.set('commit-psbt', {
            inputs: funding,
            outputs: [{
                address: envelope.commitAddress,
                value: envelope.commitValue,
                scriptPubKeyHex: 'envelope-script',
                scriptType: 'p2tr',
            }],
        });
        decomposed.set('reveal-psbt', {
            actionString: request.data,
            inputs: [{
                prevTxHash: envelope.commitTxid,
                prevTxIndex: envelope.commitVout,
                value: envelope.commitValue,
                scriptPubKeyHex: 'envelope-script',
            }],
            outputs: [{ address: source.address, value: 800 }],
        });
        if (request.options.twoStepEnvelope === true) {
            return { psbt: 'commit-psbt', encoding: 'TAPROOT' };
        }
        if (request.options.envelopeCommitHex) {
            return { psbt: 'reveal-psbt', envelope, encoding: 'TAPROOT' };
        }
        return {
            psbt: 'commit-psbt',
            revealPsbt: 'reveal-psbt',
            envelope,
            encoding: 'TAPROOT',
        };
    });
    const validateAddress = vi.fn(() => ({ valid: true, type: addressType }));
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
        encoder: {
            createTx,
            getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
            broadcastTx: vi.fn(async () => {}),
            getTxBlock: vi.fn(async () => ({ block_height: 1 })),
        },
        wallet: {
            validateAddress,
            decomposePsbt: vi.fn((psbt) => decomposed.get(psbt) ?? { inputs: [{}], outputs: [] }),
        },
        decoder: {
            decodeActionFromPsbt: vi.fn((psbt) => ({
                ok: true,
                actionString: decomposed.get(psbt)?.actionString,
            })),
            assertEnvelopeCarrierBinding: vi.fn(({ revealPsbt, actionString }) => {
                if (decomposed.get(revealPsbt)?.actionString !== actionString) {
                    throw new Error('mismatch');
                }
            }),
        },
        config: { network: chain },
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({
            txHex: `${psbtHex}-hex`,
            txid: `${psbtHex}-txid`,
        })),
    };
    const store = {
        get: vi.fn(async () => structuredClone(stored)),
        put: vi.fn(async (next) => { stored = structuredClone(next); }),
    };
    return {
        createTx,
        options: {
            job,
            store,
            reconcile: vi.fn(async () => [null]),
            estimateFee: vi.fn(),
            signer,
            sdk,
        },
        validateAddress,
    };
}

describe('runJob TAPROOT source selection', () => {
    it('uses the two-step envelope for a legacy P2PKH BTC source', async () => {
        const h = harness({ carrier: 'envelope', addressType: 'p2pkh', chain: 'bitcoin-mainnet' });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            encoding: 'TAPROOT',
            options: {
                exactInputs: true,
                signerSupportsTapscript: true,
                twoStepEnvelope: true,
            },
        }));
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            encoding: 'TAPROOT',
            options: {
                envelopeCommitHex: 'commit-psbt-hex',
                signerSupportsTapscript: true,
            },
        }));
        expect(h.createTx).toHaveBeenCalledTimes(2);
    });

    it('stops a two-step commit that pays an output beside the commitment before signing it', async () => {
        const h = harness({ carrier: 'envelope', addressType: 'p2pkh', chain: 'bitcoin-mainnet' });
        const decompose = h.options.sdk.wallet.decomposePsbt.getMockImplementation();
        h.options.sdk.wallet.decomposePsbt.mockImplementation((psbt) => {
            const decoded = decompose(psbt);
            if (psbt !== 'commit-psbt') return decoded;
            return { ...decoded, outputs: [...decoded.outputs, { address: 'bc1qattacker', value: 5000 }] };
        });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'stopped' });

        expect(h.options.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.createTx).toHaveBeenCalledTimes(1);
    });

    it('keeps the one-call envelope for a native SegWit BTC source', async () => {
        const h = harness({ carrier: 'envelope', addressType: 'p2wpkh', chain: 'bitcoin-mainnet' });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            encoding: 'TAPROOT',
            options: { exactInputs: true, signerSupportsTapscript: true },
        }));
    });

    it('keeps a DOGE source on the standard lane', async () => {
        const h = harness({ carrier: 'data', addressType: 'p2pkh', chain: 'dogecoin-mainnet' });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            options: { exactInputs: true },
        }));
        expect(h.createTx.mock.calls[0][0]).not.toHaveProperty('encoding');
        expect(h.validateAddress).not.toHaveBeenCalled();
    });
});
