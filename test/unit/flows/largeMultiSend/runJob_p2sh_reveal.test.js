// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const SOURCE = Object.freeze({
    address: 'nZdogeSourceAddress',
    publicKey: `02${'22'.repeat(32)}`,
    addressId: 'doge-address-1',
});
const ACTION = 'SEND|1|DOGECOIN|destination|1';
const FUNDING = Object.freeze({
    txid: 'funding-txid', vout: 0, value: 10_000, address: SOURCE.address,
});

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
            sends: Array.from({ length: 400 }, () => ({ status: 'valid' })),
        })),
        encoder,
        wallet: {
            // The commit spends its funding output into one P2SH carrier plus change;
            // the reveal returns the carrier value to the source.
            decomposePsbt: vi.fn((psbt) => (psbt === 'commit-psbt' ? {
                inputs: [{ prevTxHash: FUNDING.txid, prevTxIndex: FUNDING.vout }],
                outputs: [
                    { address: null, scriptPubKeyHex: `a914${'11'.repeat(20)}87`, scriptType: 'p2sh', value: 546 },
                    { address: SOURCE.address, value: 9000 },
                ],
            } : { inputs: [{}], outputs: [{ address: SOURCE.address, value: 500 }] })),
        },
        decoder: {
            assertCarrierBinding: vi.fn(() => {
                throw new Error('decoder binding must not be used');
            }),
        },
        config: { network: 'dogecoin' },
    };
    const reconcile = vi.fn(async (current) => current.batches.map((batch) => (
        batch.state === 'broadcast' ? 'done' : null
    )));
    const options = {
        job: initial,
        store,
        reconcile,
        estimateFee: vi.fn(),
        signer,
        sdk,
    };
    return { broadcasts, encoder, options, sdk, signer, store };
}

describe('runJob P2SH reveal lifecycle', () => {
    beforeEach(() => {
        assertCarrierBinding.mockClear();
        assertPhaseFundingBound.mockReset();
        assertRevealInputsBound.mockClear();
    });

    it('broadcasts the confirmed commit before its reveal and records both txids', async () => {
        const h = harness();

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['commit-hex', 'reveal-hex']);
        expect(h.encoder.getTxBlock).toHaveBeenCalledWith('commit-txid');
        expect(h.encoder.spendP2sh).toHaveBeenCalledWith(expect.objectContaining({
            p2shHash: 'commit-txid',
            p2shHex: 'commit-hex',
            data: ACTION,
            encoding: 'P2SH',
        }));
        expect(h.signer.signPsbt).toHaveBeenLastCalledWith(expect.objectContaining({
            psbtHex: 'reveal-psbt',
            reveal: true,
        }));
        expect(assertRevealInputsBound).toHaveBeenCalledWith(expect.objectContaining({
            psbt: 'reveal-psbt',
            commitTxHex: 'commit-hex',
            carrierScripts: ['carrier-script'],
            encoding: 'P2SH',
        }));
        expect(h.store.value().batches[0]).toMatchObject({
            state: 'confirmed',
            txid: 'reveal-txid',
            txids: ['commit-txid', 'reveal-txid'],
            commitTxid: 'commit-txid',
            revealTxid: 'reveal-txid',
        });
    });

    it('resumes after commit confirmation by broadcasting only the reveal', async () => {
        const initial = job({
            state: 'broadcast',
            txHex: 'commit-hex',
            signedHex: 'commit-hex',
            txid: 'commit-txid',
            txids: ['commit-txid'],
            encoding: 'P2SH',
            carrierScripts: ['carrier-script'],
        });
        const h = harness(initial);

        await runJob(h.options);

        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.encoder.getTxBlock).toHaveBeenCalledWith('commit-txid');
        expect(h.encoder.getFeeTiers).toHaveBeenCalledTimes(1);
        expect(h.encoder.spendP2sh).toHaveBeenCalledWith(expect.objectContaining({
            feePerKb: 2000,
        }));
        expect(h.broadcasts).toEqual(['reveal-hex']);
        expect(h.store.value().batches[0].txids).toEqual(['commit-txid', 'reveal-txid']);
    });

    it.each([
        ['rebroadcasts a persisted reveal once reconciliation proves it absent', 'rebroadcast', ['reveal-hex']],
        ['never changes a landed reveal back to a rebroadcast', 'done', []],
    ])('%s', async (_name, verdict, sent) => {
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

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual(sent);
    });

    it('checks data carriers through the SDK export with both source identities', async () => {
        const h = harness();

        await runJob(h.options);

        expect(assertCarrierBinding).toHaveBeenNthCalledWith(1, expect.objectContaining({
            psbt: 'commit-psbt',
            actionString: ACTION,
            encoding: 'P2SH',
            carrierScripts: ['carrier-script'],
            callerIdentities: [SOURCE.address, SOURCE.publicKey],
        }));
        expect(assertCarrierBinding).toHaveBeenNthCalledWith(2, expect.objectContaining({
            psbt: 'reveal-psbt',
            actionString: ACTION,
            encoding: 'P2SH',
            callerIdentities: [SOURCE.address, SOURCE.publicKey],
            allowRevealTag: true,
        }));
        expect(h.sdk.decoder.assertCarrierBinding).not.toHaveBeenCalled();
    });

    it('stops before signing a reveal that pays an output beside change', async () => {
        const h = harness();
        const honest = h.sdk.wallet.decomposePsbt.getMockImplementation();
        h.sdk.wallet.decomposePsbt.mockImplementation((psbt) => (psbt === 'reveal-psbt' ? {
            inputs: [{}],
            outputs: [
                { address: SOURCE.address, value: 500 },
                { address: 'nAttackerAddress', value: 9000 },
            ],
        } : honest(psbt)));

        const result = await runJob(h.options);

        expect(result.status).toBe('stopped');
        expect(h.signer.signPsbt.mock.calls.map(([args]) => args.psbtHex)).toEqual(['commit-psbt']);
        expect(h.broadcasts).toEqual(['commit-hex']);
    });

    it('stops before signing when a carrier-shaped output is not bound', async () => {
        const h = harness();
        h.sdk.wallet.decomposePsbt.mockReturnValue({
            inputs: [{}],
            outputs: [
                { address: null, scriptPubKeyHex: `a914${'11'.repeat(20)}87`, scriptType: 'p2sh', value: 546 },
                { address: null, scriptPubKeyHex: `a914${'ff'.repeat(20)}87`, scriptType: 'p2sh', value: 90000 },
            ],
        });
        assertPhaseFundingBound.mockImplementationOnce(() => {
            throw new Error('unbound phase funding');
        });

        const result = await runJob(h.options);

        expect(result.status).toBe('stopped');
        expect(assertPhaseFundingBound).toHaveBeenCalledWith(expect.objectContaining({
            encoding: 'P2SH',
            phaseFunding: expect.any(Array),
        }));
        expect(assertPhaseFundingBound.mock.calls[0][0].phaseFunding).toHaveLength(2);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });
});

describe('runJob device signer reveal lane', () => {
    const CAPABILITY = { name: 'LargeMultiSendSignerCapabilityError', signerKind: 'ledger' };

    beforeEach(() => {
        assertCarrierBinding.mockClear();
        assertPhaseFundingBound.mockReset();
        assertRevealInputsBound.mockClear();
    });

    it.each(['ledger', 'trezor'])('refuses a %s signer before reconciling a batch too large for OP_RETURN', async (kind) => {
        const h = harness(job({ state: 'planned', actionString: `SEND|1|DOGECOIN|${'d'.repeat(80)}|1` }));
        h.signer.kind = kind;

        await expect(runJob(h.options)).rejects.toMatchObject({
            name: 'LargeMultiSendSignerCapabilityError', carrier: 'data', signerKind: kind,
        });
        expect(h.options.reconcile).not.toHaveBeenCalled();
        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual([]);
    });

    it('refuses a ledger signer on a commit awaiting its reveal before waiting or signing', async () => {
        const h = harness(job({
            state: 'broadcast',
            txHex: 'commit-hex',
            txid: 'commit-txid',
            txids: ['commit-txid'],
            encoding: 'P2SH',
            carrierScripts: ['carrier-script'],
        }));
        h.signer.kind = 'ledger';

        await expect(runJob(h.options)).rejects.toMatchObject(CAPABILITY);
        expect(h.encoder.getTxBlock).not.toHaveBeenCalled();
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual([]);
    });

    it('refuses a ledger signer before signing a commit the encoder made P2SH', async () => {
        const h = harness();
        h.signer.kind = 'ledger';

        await expect(runJob(h.options)).rejects.toMatchObject(CAPABILITY);
        expect(h.encoder.createTx).toHaveBeenCalledTimes(1);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcasts).toEqual([]);
        expect(h.store.value().batches[0].commitTxid).toBeUndefined();
        expect(h.store.value().batches[0].txids).toBeUndefined();
    });

    it('lets a ledger signer finish a batch the encoder carries in OP_RETURN', async () => {
        const h = harness();
        h.signer.kind = 'ledger';
        h.encoder.createTx.mockResolvedValue({ psbt: 'commit-psbt', encoding: 'OP_RETURN' });
        h.sdk.wallet.decomposePsbt.mockReturnValue({
            inputs: [{ prevTxHash: FUNDING.txid, prevTxIndex: FUNDING.vout }],
            outputs: [{ address: SOURCE.address, value: 9000 }],
        });

        const result = await runJob(h.options);

        expect(result.status).toBe('complete');
        expect(h.broadcasts).toEqual(['commit-hex']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(1);
        expect(h.signer.signPsbt.mock.calls[0][0].reveal).toBeUndefined();
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
    });
});
