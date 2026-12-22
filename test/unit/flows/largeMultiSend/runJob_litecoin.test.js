// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import bitcoin from 'bitcoinjs-lib';

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

const PUBLIC_KEY = `02${'11'.repeat(32)}`;

// Real litecoin addresses, built from the parameters the SDK itself signs and validates with.
function litecoinAddresses(chainId) {
    const sdkWallet = new XChainSDK({ network: chainId, preflight: false }).wallet;
    const network = sdkWallet.getBitcoinNetwork();
    const hash = createHash('sha256').update(`source-${chainId}`).digest().subarray(0, 20);
    return {
        sdkWallet,
        p2wpkh: bitcoin.address.toBech32(hash, 0, network.bech32),
        p2pkh: bitcoin.address.toBase58Check(hash, network.pubKeyHash),
    };
}

function harness({ chainId, address, carrier = 'envelope', wallet, declaredType }) {
    const source = {
        address, publicKey: PUBLIC_KEY, addressId: 'source-1',
        ...(declaredType ? { addressType: declaredType } : {}),
    };
    const batch = {
        index: 0,
        actionString: 'SEND|1|XCHAIN|1|recipient',
        fundingOutpoint: { txid: 'funding-txid', vout: 0, value: 40_000, scriptPubKey: 'funding-script' },
    };
    const job = { jobId: 'ltc-job', chain: chainId, from: source, carrier, batches: [batch] };
    let stored = structuredClone(job);
    const decomposed = new Map();
    const funding = [{ prevTxHash: batch.fundingOutpoint.txid, prevTxIndex: batch.fundingOutpoint.vout }];
    const envelope = { commitTxid: 'commit-txid', commitVout: 0, commitValue: 20_000, commitAddress: 'envelope-address' };
    const createTx = vi.fn(async (request) => {
        if (request.encoding !== 'TAPROOT') {
            decomposed.set('data-psbt', {
                actionString: request.data,
                inputs: funding,
                outputs: [{ address: null, value: 0, scriptPubKeyHex: '6a00' }],
            });
            return { psbt: 'data-psbt', encoding: 'OP_RETURN' };
        }
        decomposed.set('commit-psbt', {
            inputs: funding,
            outputs: [{ address: envelope.commitAddress, value: envelope.commitValue, scriptPubKeyHex: 'envelope-script', scriptType: 'p2tr' }],
        });
        decomposed.set('reveal-psbt', {
            actionString: request.data,
            inputs: [{ prevTxHash: envelope.commitTxid, prevTxIndex: envelope.commitVout, value: envelope.commitValue, scriptPubKeyHex: 'envelope-script' }],
            outputs: [{ address: address, value: 14_000 }],
        });
        if (request.options.twoStepEnvelope === true) return { psbt: 'commit-psbt', encoding: 'TAPROOT' };
        if (request.options.envelopeCommitHex) return { psbt: 'reveal-psbt', envelope, encoding: 'TAPROOT' };
        return { psbt: 'commit-psbt', revealPsbt: 'reveal-psbt', envelope, encoding: 'TAPROOT' };
    });
    const sdkWallet = wallet ? Object.create(wallet) : {};
    Object.defineProperty(sdkWallet, 'decomposePsbt', {
        value: vi.fn((psbt) => decomposed.get(psbt) ?? { inputs: [{}], outputs: [] }),
    });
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
        wallet: sdkWallet,
        decoder: {
            decodeActionFromPsbt: vi.fn((psbt) => ({ ok: true, actionString: decomposed.get(psbt)?.actionString })),
            assertEnvelopeCarrierBinding: vi.fn(),
        },
        config: { network: chainId },
    };
    const store = {
        get: vi.fn(async () => structuredClone(stored)),
        put: vi.fn(async (next) => { stored = structuredClone(next); }),
    };
    return {
        createTx,
        options: {
            job, store, reconcile: vi.fn(async () => [null]), estimateFee: vi.fn(), sdk,
            signer: {
                kind: 'software',
                signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `${psbtHex}-hex`, txid: `${psbtHex}-txid` })),
            },
        },
    };
}

const ONE_CALL = { exactInputs: true, signerSupportsTapscript: true };
const TWO_STEP = { exactInputs: true, signerSupportsTapscript: true, twoStepEnvelope: true };

describe('runJob envelope source selection on litecoin', () => {
    it.each(['litecoin-mainnet', 'litecoin-testnet'])('builds the one-call envelope for a native SegWit %s source', async (chainId) => {
        const { sdkWallet, p2wpkh } = litecoinAddresses(chainId);
        const h = harness({ chainId, address: p2wpkh, wallet: sdkWallet });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledTimes(1);
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({ encoding: 'TAPROOT', options: ONE_CALL }));
    });

    it.each(['litecoin-mainnet', 'litecoin-testnet'])('builds the two-step envelope for a legacy %s P2PKH source', async (chainId) => {
        const { sdkWallet, p2pkh } = litecoinAddresses(chainId);
        const h = harness({ chainId, address: p2pkh, wallet: sdkWallet });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.createTx).toHaveBeenNthCalledWith(1, expect.objectContaining({ encoding: 'TAPROOT', options: TWO_STEP }));
        expect(h.createTx).toHaveBeenNthCalledWith(2, expect.objectContaining({
            encoding: 'TAPROOT',
            options: { envelopeCommitHex: 'commit-psbt-hex', signerSupportsTapscript: true },
        }));
    });

    it.each([
        ['litecoin-mainnet', 'ltc1q'],
        ['litecoin-testnet', 'tltc1q'],
        ['litecoin-regtest', 'rltc1q'],
    ])('reads a %s bech32 source as native SegWit when the SDK has no address validator', async (chainId, prefix) => {
        const { p2wpkh } = litecoinAddresses(chainId);
        expect(p2wpkh.startsWith(prefix)).toBe(true);
        const h = harness({ chainId, address: p2wpkh });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({ encoding: 'TAPROOT', options: ONE_CALL }));
    });

    it('prefers the address type the wallet recorded over a re-read of the address', async () => {
        const { sdkWallet, p2pkh } = litecoinAddresses('litecoin-mainnet');
        const validate = vi.spyOn(sdkWallet, 'validateAddress');
        const h = harness({ chainId: 'litecoin-mainnet', address: p2pkh, wallet: sdkWallet, declaredType: 'p2wpkh' });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({ options: ONE_CALL }));
        expect(validate).not.toHaveBeenCalled();
    });

    it('builds the two-step envelope for a nested SegWit source only from the type the wallet recorded', async () => {
        const { sdkWallet } = litecoinAddresses('litecoin-mainnet');
        const network = sdkWallet.getBitcoinNetwork();
        const hash = createHash('sha256').update('nested-source').digest().subarray(0, 20);
        const nested = bitcoin.payments.p2sh({ redeem: bitcoin.payments.p2wpkh({ hash, network }), network }).address;

        const unrecorded = harness({ chainId: 'litecoin-mainnet', address: nested, wallet: sdkWallet });
        await expect(runJob(unrecorded.options)).rejects.toThrow(/address type "p2sh" cannot carry a TAPROOT batch/);

        const recorded = harness({
            chainId: 'litecoin-mainnet', address: nested, wallet: sdkWallet, declaredType: 'p2sh-p2wpkh',
        });
        await expect(runJob(recorded.options)).resolves.toMatchObject({ status: 'complete' });
        expect(recorded.createTx).toHaveBeenCalledWith(expect.objectContaining({ encoding: 'TAPROOT', options: TWO_STEP }));
    });

    it('keeps a litecoin P2PKH source on the standard lane when the signer cannot reveal an envelope', async () => {
        const { sdkWallet, p2pkh } = litecoinAddresses('litecoin-mainnet');
        const validate = vi.spyOn(sdkWallet, 'validateAddress');
        const h = harness({ chainId: 'litecoin-mainnet', address: p2pkh, carrier: 'data', wallet: sdkWallet });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({ options: { exactInputs: true } }));
        expect(h.createTx.mock.calls[0][0]).not.toHaveProperty('encoding');
        expect(validate).not.toHaveBeenCalled();
    });
});

describe('runJob batch builds on litecoin pay no native fee', () => {
    it.each(['p2wpkh', 'p2pkh'])('asks the encoder for no fee quote and no extra output from a %s source', async (kind) => {
        const { sdkWallet, ...addresses } = litecoinAddresses('litecoin-mainnet');
        const h = harness({ chainId: 'litecoin-mainnet', address: addresses[kind], wallet: sdkWallet });

        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.createTx.mock.calls.length).toBeGreaterThan(0);
        for (const [request] of h.createTx.mock.calls) {
            expect(request).not.toHaveProperty('feeQuote');
            expect(request).not.toHaveProperty('customOutputs');
            expect(request.utxos).toEqual([expect.objectContaining({ txid: 'funding-txid', vout: 0 })]);
            expect(request.change).toBe(addresses[kind]);
        }
    });
});
