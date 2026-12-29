// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(),
    assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { handleLargeMultiSendStart } from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';

const TXID = 'ab'.repeat(32);

function settingsRecord() {
    return {
        activeNetwork: 'mainnet',
        fiatCurrency: 'USD',
        ads: {
            perTransaction: '0.05', sendAt: '5', recipient: 'protocol', currency: 'USD',
            queued: '0', donated: '0', donationCount: 0,
        },
    };
}

function adsVault(putSettings) {
    let settings = settingsRecord();
    return {
        ads: () => settings.ads,
        vault: {
            settings: {
                get: vi.fn(async () => structuredClone(settings)),
                put: vi.fn(async (next) => {
                    if (putSettings) return putSettings(next);
                    settings = structuredClone(next);
                }),
            },
        },
    };
}

function signedJob() {
    return {
        jobId: 'ads-job',
        chain: 'bitcoin-mainnet',
        carrier: 'data',
        from: { address: 'bc1qsource', publicKey: `02${'11'.repeat(32)}` },
        batches: [{
            index: 0, rowCount: 1, actionString: 'SEND|1|TOKEN|destination|1',
            state: 'signed', encoding: 'OP_RETURN',
            fundingOutpoint: { txid: 'cd'.repeat(32), vout: 0, value: 1000 },
            txHex: 'signed-carrier', txid: TXID, txids: [TXID],
        }],
    };
}

function harness({ verdict = 'rebroadcast', putSettings } = {}) {
    const ads = adsVault(putSettings);
    let stored = signedJob();
    const broadcastTx = vi.fn(async () => ({}));
    const progress = vi.fn();
    const options = {
        job: stored,
        store: {
            get: vi.fn(async () => structuredClone(stored)),
            put: vi.fn(async (next) => { stored = structuredClone(next); }),
        },
        reconcile: vi.fn(async () => [verdict]),
        estimateFee: vi.fn(),
        signer: { kind: 'software', signPsbt: vi.fn() },
        sdk: {
            encoder: {
                broadcastTx,
                getTxBlock: vi.fn(async () => ({ block_height: 10 })),
            },
            wallet: {},
            explorer: { coin: 'BTC' },
            getTransaction: vi.fn(async () => ({
                tx_hash: TXID,
                block_index: 10,
                actions: [{ action_index: 7, status: 'valid' }],
            })),
            getAction: vi.fn(async () => ({
                action_index: 7,
                action: 'SEND',
                sends: [{ status: 'valid' }],
            })),
        },
        onProgress: progress,
        ads: { vault: ads.vault, counts: true },
    };
    return { ads: ads.ads, broadcastTx, options, progress, vault: ads.vault };
}

const ROUTE_SOURCE = Object.freeze({
    id: 'route-address',
    accountId: 'route-account',
    address: 'bc1qroute-source',
    publicKey: `02${'22'.repeat(32)}`,
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: null,
});

function collection(initial = []) {
    const rows = new Map(initial.map((row) => [row.id, structuredClone(row)]));
    return {
        get: vi.fn(async (id) => structuredClone(rows.get(id) ?? null)),
        list: vi.fn(async () => [...rows.values()].map((row) => structuredClone(row))),
        put: vi.fn(async (row) => { rows.set(row.id, structuredClone(row)); }),
    };
}

function routeHarness() {
    const ads = adsVault();
    const addresses = collection([ROUTE_SOURCE]);
    Object.assign(ads.vault, {
        pendingTxs: collection(),
        addresses: {
            ...addresses,
            findBy: vi.fn(async (field, value) => (
                field === 'address' && value === ROUTE_SOURCE.address ? [ROUTE_SOURCE] : []
            )),
        },
        accounts: { get: vi.fn(async () => ({ id: 'route-account', walletId: 'wallet-1' })) },
    });
    const network = new Set();
    let signed = 0;
    const encoder = {
        getFeeTiers: vi.fn(async () => ({ high: { rate: 2 } })),
        createTx: vi.fn(async (input) => {
            if (!input.customOutputs) return { psbt: 'route-action', encoding: 'OP_RETURN' };
            return {
                psbt: 'route-funding',
                outputs: input.customOutputs.map((output, vout) => ({
                    ...output, vout, scriptPubKey: `script-${vout}`,
                })),
            };
        }),
        broadcastTx: vi.fn(async (hex) => { network.add(hex.slice('signed-'.length)); }),
        getTxBlock: vi.fn(async (txid) => (network.has(txid) ? { block_height: 10 } : null)),
    };
    // A device signs a small send as one OP_RETURN transaction after its funding,
    // so the job relays exactly two transactions.
    const signer = {
        kind: 'ledger',
        signPsbt: vi.fn(async () => {
            signed += 1;
            const txid = signed.toString(16).padStart(64, '0');
            return { txid, txHex: `signed-${txid}` };
        }),
    };
    const sdk = {
        encoder,
        wallet: { decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs: [] })) },
        decoder: {},
        transaction: vi.fn(async (txid) => (network.has(txid) ? { block_index: 10 } : null)),
        getTransaction: vi.fn(async (txid) => (network.has(txid) ? {
            tx_hash: txid,
            block_index: 10,
            actions: [{ action_index: 1, status: 'valid' }],
        } : null)),
        getAction: vi.fn(async () => ({
            action_index: 1,
            action: 'SEND',
            sends: [{ status: 'valid' }],
        })),
    };
    const registry = defaultRegistry();
    const chainRegistry = {
        get: vi.fn((chainId) => registry.get(chainId)),
    };
    const sdkRegistry = { get: vi.fn(() => sdk), for: vi.fn(() => sdk) };
    return {
        ads: ads.ads,
        chainRegistry,
        sdk,
        sdkRegistry,
        signer,
        vault: ads.vault,
    };
}

function routeRequest() {
    return {
        walletId: 'wallet-1',
        chainId: 'bitcoin-mainnet',
        from: ROUTE_SOURCE.address,
        rows: [{ address: 'bc1qroute-destination', tick: 'TOKEN', amount: '1' }],
        feeRate: 2,
    };
}

function backgroundHost(h) {
    return createBackgroundHost({
        vault: h.vault,
        chainRegistry: h.chainRegistry,
        sdkRegistry: h.sdkRegistry,
        signerPool: { get: () => h.signer, has: () => true },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

describe('large multi-send ADS accrual', () => {
    it('books a relayed mainnet transaction once and releases its booking scope', async () => {
        const h = harness();
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.ads().queued).toBe('0.05');
        expect(h.ads().bookedKeys).toBeUndefined();
        expect(h.broadcastTx).toHaveBeenCalledWith('signed-carrier');
    });

    it('books signed bytes reconciliation found on chain without relaying them', async () => {
        const h = harness({ verdict: 'done' });
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.ads().queued).toBe('0.05');
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('books a commit the node still holds without relaying it beside its reveal', async () => {
        const h = harness();
        const commitTxid = 'ef'.repeat(32);
        const [stored] = h.options.job.batches;
        Object.assign(stored, { txids: [commitTxid, TXID], commitTxid, commitTxHex: 'signed-commit' });
        h.options.sdk.encoder.getTxBlock.mockImplementation(async (txid) => (
            txid === TXID ? { block_height: 10 } : null
        ));
        h.options.sdk.encoder.getTxStatus = vi.fn(async () => ({ status: 'mempool' }));
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.ads().queued).toBe('0.10');
        expect(h.broadcastTx.mock.calls).toEqual([['signed-carrier']]);
    });

    it('reports a booking failure without stopping the send', async () => {
        const h = harness({ putSettings: async () => { throw new Error('settings unavailable'); } });
        await expect(runJob(h.options)).resolves.toMatchObject({ status: 'complete' });

        expect(h.progress).toHaveBeenCalledWith('ads-commit-failed', expect.objectContaining({
            jobId: 'ads-job', txid: TXID, error: 'settings unavailable',
        }));
        expect(h.broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('derives mainnet accrual in the route and preserves the chain registry on host resume', async () => {
        const h = routeHarness();
        const deps = {
            vault: h.vault,
            chainRegistry: h.chainRegistry,
            sdkRegistry: h.sdkRegistry,
            signer: h.signer,
        };
        const { jobId } = await handleLargeMultiSendStart(routeRequest(), deps);

        expect(h.ads().queued).toBe('0.10');
        expect(h.ads().bookedKeys).toBeUndefined();
        h.chainRegistry.get.mockClear();

        const result = await backgroundHost(h).handle({
            type: 'largeMultiSend.resume',
            request: { walletId: 'wallet-1', jobId },
        });
        expect(result).toEqual({ ok: true, result: { jobId } });
        expect(h.chainRegistry.get).toHaveBeenCalledWith('bitcoin-mainnet');
    });
});
