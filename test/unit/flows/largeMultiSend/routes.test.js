// @vitest-environment jsdom
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../../packages/core/src/flows/buildGuards/multipartPiece.js',
    async () => (await import('../buildGuards/guardStubs.js')).multipartPieceStub());

const { assertCarrierBinding, assertPhaseFundingBound, carrierActions } = vi.hoisted(() => ({
    assertCarrierBinding: vi.fn(),
    assertPhaseFundingBound: vi.fn(),
    carrierActions: new Map(),
}));

vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding, assertPhaseFundingBound,
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({
    assertRevealInputsBound: vi.fn(),
}));

import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import {
    handleLargeMultiSendEstimate,
    handleLargeMultiSendList,
    handleLargeMultiSendResume,
    handleLargeMultiSendStart,
    handleLargeMultiSendStatus,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';
import { useLargeMultiSend } from '../../../../packages/core/src/shared/hooks/useLargeMultiSend.js';

const routeMessaging = vi.hoisted(() => ({ current: null }));

vi.mock('../../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: routeMessaging.current }),
}));

const SOURCE = Object.freeze({
    id: 'address-1',
    accountId: 'account-1',
    address: 'nZlargeMultiSendSource',
    publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/44'/1'/0'/0/0",
    source: 'hd',
    signerId: null,
});

function collection(initial = []) {
    const records = new Map(initial.map((record) => [record.id, structuredClone(record)]));
    return {
        get: vi.fn(async (id) => structuredClone(records.get(id) ?? null)),
        list: vi.fn(async () => [...records.values()].map((record) => structuredClone(record))),
        put: vi.fn(async (record) => {
            records.set(record.id, structuredClone(record));
            return structuredClone(record);
        }),
    };
}

function fakeVault(source = SOURCE) {
    const addresses = collection([source]);
    return {
        pendingTxs: collection(),
        addresses: {
            ...addresses,
            findBy: vi.fn(async (field, value) => (
                field === 'address' && value === source.address ? [source] : []
            )),
        },
        accounts: { get: vi.fn(async () => ({ id: 'account-1', walletId: 'wallet-1' })) },
        wallets: collection(),
        settings: { get: vi.fn(async () => ({})) },
    };
}

// The indexer status of each leg of the two-row request below.
function fakeRuntime({ legStatuses = ['valid', 'valid'] } = {}) {
    const composed = new Map();
    const network = new Set();
    const broadcasts = [];
    const encoder = {
        getFeeTiers: vi.fn(async () => ({ high: { rate: 99 } })),
        createTx: vi.fn(async (request) => {
            if (request.customOutputs) {
                return {
                    psbt: 'funding-psbt',
                    outputs: request.customOutputs.map((output, vout) => ({
                        ...output,
                        vout,
                        scriptPubKey: `funding-script-${vout}`,
                    })),
                };
            }
            const psbt = `action-psbt-${composed.size}`;
            composed.set(psbt, request.data);
            carrierActions.set(psbt, request.data);
            return { psbt, encoding: 'OP_RETURN' };
        }),
        broadcastTx: vi.fn(async (hex) => {
            broadcasts.push(hex);
            network.add(hex.replace('signed-', 'txid-'));
        }),
        getTxBlock: vi.fn(async (txid) => (
            network.has(txid) ? { block_height: 10 } : null
        )),
    };
    const signer = {
        kind: 'ledger',
        signPsbt: vi.fn(async ({ psbtHex }) => ({
            txHex: `signed-${psbtHex}`,
            txid: `txid-${psbtHex}`,
        })),
    };
    const sdk = {
        encoder,
        wallet: { decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs: [] })) },
        decoder: {},
        transaction: vi.fn(async (txid) => (
            network.has(txid) ? { block_index: 10 } : null
        )),
        getTransaction: vi.fn(async (txid) => (network.has(txid) ? {
            tx_hash: txid, block_index: 10, actions: [{ action_index: 1, status: legStatuses[0] }],
        } : null)),
        getAction: vi.fn(async (actionIndex) => ({
            action_index: actionIndex,
            action: 'SEND',
            sends: legStatuses.map((status) => ({ status })),
        })),
    };
    return { broadcasts, sdk, signer };
}

function harness(runtimeOptions) {
    const runtime = fakeRuntime(runtimeOptions);
    const vault = fakeVault();
    return {
        ...runtime,
        vault,
        deps: {
            vault,
            chainRegistry: defaultRegistry(),
            sdkRegistry: { get: () => runtime.sdk },
            signer: runtime.signer,
        },
    };
}

function request() {
    return {
        walletId: 'wallet-1',
        chainId: 'dogecoin-regtest',
        from: SOURCE.address,
        rows: [
            { address: 'nZrecipientOne', tick: 'DANK', amount: '1' },
            { address: 'nZrecipientTwo', tick: 'DANK', amount: '2' },
        ],
        feeRate: 2,
    };
}

function backgroundHost(vault) {
    return createBackgroundHost({
        vault,
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => ({}), for: () => ({}) },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

describe('large multi-send host routes', () => {
    beforeEach(() => {
        carrierActions.clear();
        assertCarrierBinding.mockReset();
        assertCarrierBinding.mockImplementation(({ psbt, actionString }) => {
            if (carrierActions.get(psbt) !== actionString) throw new Error('carrier mismatch');
        });
    });

    afterEach(() => { routeMessaging.current = null; });

    it.each([
        ['bitcoin-mainnet', '1', 'software', 'bc1q'.padEnd(42, 'q'), 5, 233_548],
        ['bitcoin-mainnet', '100', 'software', 'bc1q'.padEnd(42, 'q'), 5, 243_820],
        ['bitcoin-mainnet', '100', 'ledger', 'bc1q'.padEnd(42, 'q'), 194, 1_463_187],
        ['dogecoin-mainnet', '1', 'software', 'D'.padEnd(34, 'o'), 154, 82_900_000],
        ['dogecoin-mainnet', '100', 'software', 'D'.padEnd(34, 'o'), 162, 87_300_000],
    ])('quotes the %s launch plan at amount %s for a %s signer', (
        chainId,
        amount,
        signerKind,
        address,
        transactions,
        fee,
    ) => {
        const rows = Array.from({ length: 16_343 }, () => ({
            address, tick: 'XCHAIN', amount,
        }));

        expect(handleLargeMultiSendEstimate({
            walletId: 'wallet-1',
            chainId,
            from: SOURCE.address,
            rows,
            feeRate: 1,
        }, {
            chainRegistry: defaultRegistry(),
            signer: { kind: signerKind },
        })).toMatchObject({ transactions, fee });
    });

    it('keeps same-list comparison ids stable when the sending address changes', () => {
        const first = handleLargeMultiSendEstimate(request(), harness().deps);
        const second = handleLargeMultiSendEstimate({
            ...request(),
            from: 'nZanotherWalletAddress'.padEnd(34, 'x'),
        }, harness().deps);

        expect(first.jobId).not.toBe(second.jobId);
        expect(first.listComparisonIds).toEqual(second.listComparisonIds);
        expect(first.listComparisonIds).toHaveLength(1);
    });

    it('plans, stores, signs and broadcasts a start through the real flow modules', async () => {
        const h = harness();
        const result = await handleLargeMultiSendStart(request(), h.deps);

        expect(result).toEqual({ jobId: expect.stringMatching(/^[0-9a-f]{64}$/) });
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-action-psbt-0']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(2);
        expect(h.vault.pendingTxs.put).toHaveBeenCalled();
        expect(h.sdk.encoder.createTx.mock.calls.map(([input]) => input.feePerKb))
            .toEqual([2000, 2000]);

        await expect(handleLargeMultiSendStatus({
            walletId: 'wallet-1', jobId: result.jobId,
        }, h.deps)).resolves.toEqual({
            state: 'complete',
            running: false,
            batchIndex: 0,
            batchCount: 1,
            batches: [{
                index: 0,
                state: 'confirmed',
                fundingTxid: 'txid-funding-psbt',
                fundingState: 'broadcast',
                commitConfirmed: false,
                rowCount: 2,
                peopleCount: 2,
                mined: true,
                txids: ['txid-action-psbt-0'],
            }],
            stoppedReason: null,
            failedReason: null,
            attentionReason: null,
        });
    });

    it.each(['ledger', 'trezor'])('refuses a %s signer before storing or funding a job whose batch needs a reveal', async (kind) => {
        const h = harness();
        h.signer.kind = kind;
        const rows = ['One', 'Two', 'Three'].map((name, index) => ({
            address: `nZrecipient${name}`.padEnd(34, 'x'), tick: 'DANK', amount: String(index + 1),
        }));

        await expect(handleLargeMultiSendStart({ ...request(), rows }, h.deps))
            .rejects.toMatchObject({ name: 'LargeMultiSendSignerCapabilityError' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.sdk.encoder.createTx).not.toHaveBeenCalled();
        await expect(handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps))
            .resolves.toEqual({ jobs: [] });
    });

    it('reports a SEND the indexer refused as a failed job, never complete', async () => {
        const refusal = 'invalid: SEND (too many legs)';
        const h = harness({ legStatuses: [refusal] });
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);

        await expect(handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toEqual({
                state: 'failed',
                running: false,
                batchIndex: 0,
                batchCount: 1,
                batches: [{
                    index: 0,
                    state: 'failed',
                    fundingTxid: 'txid-funding-psbt',
                    fundingState: 'broadcast',
                    commitConfirmed: false,
                    rowCount: 2,
                    peopleCount: 2,
                    mined: true,
                    txids: ['txid-action-psbt-0'],
                }],
                stoppedReason: null,
                failedReason: refusal,
                attentionReason: null,
            });
        const listed = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);
        expect(listed.jobs.map((job) => job.state)).toEqual(['failed']);
    });

    it('reports a SEND with one refused leg as failed, though its first leg was credited', async () => {
        const shortBalance = 'invalid: insufficient funds';
        const h = harness({ legStatuses: ['valid', shortBalance] });
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);

        await expect(handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toMatchObject({
                state: 'failed',
                batches: [{ index: 0, state: 'failed', txids: ['txid-action-psbt-0'] }],
                failedReason: `1 of 2 legs refused (${shortBalance}); 1 credited`,
            });
        expect(h.sdk.getAction).toHaveBeenCalledWith(1);
    });

    it('lists only unfinished jobs for the requested wallet', async () => {
        const h = harness();
        assertCarrierBinding.mockImplementation(() => {
            throw new Error('changed carrier');
        });
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);

        await expect(handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps))
            .resolves.toEqual({
                jobs: [{
                    jobId,
                    chainId: 'dogecoin-regtest',
                    listComparisonIds: [expect.stringMatching(/^[0-9a-f]{64}$/)],
                    state: 'stopped',
                    running: false,
                    batchIndex: 0,
                    batchCount: 1,
                    batches: [{
                        index: 0,
                        state: 'stopped',
                        fundingTxid: 'txid-funding-psbt',
                        fundingState: 'broadcast',
                        commitConfirmed: false,
                        rowCount: 2,
                        peopleCount: 2,
                        mined: false,
                        txids: [],
                    }],
                    stoppedReason: 'LARGE_MULTI_SEND_ACTION_MISMATCH',
                    failedReason: null,
                    attentionReason: null,
                }],
            });
        await expect(handleLargeMultiSendList({ walletId: 'another-wallet' }, h.deps))
            .resolves.toEqual({ jobs: [] });
    });

    it('keeps a job whose P2SH commit went out without its reveal unfinished and listed', async () => {
        const h = harness();
        h.signer.kind = 'software';
        const build = h.sdk.encoder.createTx.getMockImplementation();
        h.sdk.encoder.createTx.mockImplementation(async (input) => {
            const built = await build(input);
            return input.customOutputs ? built : { ...built, encoding: 'P2SH', carrierScripts: ['carrier'] };
        });
        h.sdk.encoder.spendP2sh = vi.fn(async () => {
            throw Object.assign(new Error('Encoder returned HTTP 500 for method spend_p2sh'), {
                code: 'ENCODER_HTTP_500',
            });
        });

        await expect(handleLargeMultiSendStart(request(), h.deps)).rejects.toThrow(/spend_p2sh/);
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-action-psbt-0']);

        const { jobs } = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);
        expect(jobs).toEqual([expect.objectContaining({
            state: 'running',
            batchIndex: 0,
            batches: [{
                index: 0,
                state: 'awaiting-reveal',
                fundingTxid: 'txid-funding-psbt',
                fundingState: 'broadcast',
                commitConfirmed: true,
                rowCount: 2,
                peopleCount: 2,
                mined: false,
                txids: ['txid-action-psbt-0'],
            }],
        })]);
    });

    it('keeps a job listed while its last carrier is relayed but not yet in a block', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.jobId === jobId);
        record.params[kind].batches[0].state = 'broadcast';
        await h.vault.pendingTxs.put(record);

        await expect(handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toMatchObject({ state: 'running', batchIndex: 0 });
        const { jobs } = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);
        expect(jobs).toEqual([expect.objectContaining({ jobId, state: 'running' })]);
    });

    it('reports the first group that is not mined instead of the next unsent group', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.jobId === jobId);
        const first = record.params[kind].batches[0];
        delete first.indexerCarrierBlock;
        first.state = 'broadcast';
        record.params[kind].approvedPlan.batches.push({ ...record.params[kind].approvedPlan.batches[0], index: 1 });
        record.params[kind].batches.push({
            ...structuredClone(first),
            index: 1,
            state: 'planned',
            fundingState: null,
            fundingTxid: null,
            fundingOutpoint: null,
            signedHex: null,
            txHex: null,
            txid: null,
            txids: [],
        });
        await h.vault.pendingTxs.put(record);

        await expect(handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toMatchObject({
                state: 'running',
                batchIndex: 0,
                batches: [
                    { index: 0, state: 'broadcast', mined: false },
                    { index: 1, state: 'planned', mined: false },
                ],
            });
    });

    it('counts legacy confirmed batches without saved block numbers as mined', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.jobId === jobId);
        const confirmed = record.params[kind].batches[0];
        delete confirmed.indexerCarrierBlock;
        record.params[kind].batches.push(
            { ...structuredClone(confirmed), index: 1 },
            {
                ...structuredClone(confirmed),
                index: 2,
                state: 'planned',
                fundingState: null,
                fundingTxid: null,
                fundingOutpoint: null,
                signedHex: null,
                txids: [],
            },
        );
        const { batches: approved } = record.params[kind].approvedPlan;
        approved.push({ ...approved[0], index: 1 }, { ...approved[0], index: 2 });
        await h.vault.pendingTxs.put(record);

        await expect(handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toMatchObject({
                state: 'running',
                batchIndex: 2,
                batches: [
                    { index: 0, state: 'confirmed', mined: true },
                    { index: 1, state: 'confirmed', mined: true },
                    { index: 2, state: 'planned', mined: false },
                ],
            });
    });

    async function change(h, edit) {
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.batches);
        edit(record.params[kind]);
        await h.vault.pendingTxs.put(record);
        return async () => (await h.vault.pendingTxs.get(record.id)).params[kind];
    }

    it('stores the fee rate and the source with the job in its first write', async () => {
        const h = harness();
        await handleLargeMultiSendStart(request(), h.deps);
        const [[first]] = h.vault.pendingTxs.put.mock.calls;
        const job = Object.values(first.params).find((value) => value?.batches);
        expect(job).toMatchObject({
            feeRate: 2,
            executionSource: { address: SOURCE.address },
            batches: [{ state: 'planned', txids: [] }],
        });
    });

    it('asks for a rate when the stored job has none, then goes on with the one given', async () => {
        const h = harness();
        h.sdk.encoder.createTx.mockRejectedValueOnce(new Error('encoder is away'));
        const { feeRate, ...rest } = request();
        await expect(handleLargeMultiSendStart({ ...rest, feeRate }, h.deps)).rejects.toThrow(/away/);
        const stored = await change(h, (job) => { delete job.feeRate; });
        const { jobId } = await stored();
        const id = { walletId: 'wallet-1', jobId };

        await expect(handleLargeMultiSendStatus(id, h.deps))
            .resolves.toMatchObject({ state: 'running', needsFeeRate: true });
        const estimate = await handleLargeMultiSendEstimate({ ...id, feeRate: 3 }, h.deps);
        expect(estimate).toMatchObject({ jobId });
        expect(estimate.fee).toBeGreaterThan(0);
        await expect((async () => handleLargeMultiSendEstimate(id, h.deps))()).rejects.toThrow(/feeRate/);
        await expect(handleLargeMultiSendResume(id, h.deps)).rejects.toThrow(/feeRate must be positive/);
        expect(h.broadcasts).toEqual([]);
        expect((await stored()).feeRate).toBeUndefined();

        await handleLargeMultiSendResume({ ...id, feeRate: 3 }, h.deps);
        expect((await stored()).feeRate).toBe(3);
        const status = await handleLargeMultiSendStatus(id, h.deps);
        expect(status.state).toBe('complete');
        expect(status).not.toHaveProperty('needsFeeRate');
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-action-psbt-0']);
    });

    it('keeps the stored rate when a resume names another', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const stored = await change(h, () => {});
        await handleLargeMultiSendResume({ walletId: 'wallet-1', jobId, feeRate: 50 }, h.deps);
        expect((await stored()).feeRate).toBe(2);
    });

    it.each([
        ['accepted', ['valid', 'valid'], 'complete'],
        ['refused', ['invalid: insufficient funds', 'invalid: insufficient funds'], 'failed'],
    ])('checks a confirmed batch without a stored answer again and reads it %s', async (_name, legs, end) => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const id = { walletId: 'wallet-1', jobId };
        await change(h, (job) => {
            for (const name of Object.keys(job.batches[0])) if (/^indexer/.test(name)) delete job.batches[0][name];
        });
        const sent = [...h.broadcasts];
        h.sdk.getTransaction.mockImplementation(async (txid) => ({
            tx_hash: txid, block_index: 10, actions: [{ action_index: 1, status: legs[0] }],
        }));
        h.sdk.getAction.mockImplementation(async (index) => ({
            action_index: index, action: 'SEND', sends: legs.map((status) => ({ status })),
        }));

        await expect(handleLargeMultiSendStatus(id, h.deps)).resolves.toMatchObject({ state: 'running' });
        const { jobs } = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);
        expect(jobs).toEqual([expect.objectContaining({ jobId, state: 'running' })]);

        const put = h.vault.pendingTxs.put.getMockImplementation() ?? h.vault.pendingTxs.put;
        const seen = [];
        const watched = vi.spyOn(h.vault.pendingTxs, 'put').mockImplementation(async (record) => {
            const job = Object.values(record.params).find((value) => value?.batches);
            seen.push([job.batches[0].state, Number.isSafeInteger(job.batches[0].indexerCarrierBlock)]);
            return put.call(h.vault.pendingTxs, record);
        });
        await handleLargeMultiSendResume(id, h.deps).catch(() => {});
        watched.mockRestore();
        // Until the answer is in, the record stays confirmed and unanswered.
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.slice(0, -1).every(([state, answered]) => state === 'confirmed' && !answered)).toBe(true);
        expect(seen.at(-1)).toEqual([end === 'failed' ? 'failed' : 'confirmed', true]);
        await expect(handleLargeMultiSendStatus(id, h.deps)).resolves.toMatchObject({ state: end });
        expect(h.broadcasts).toEqual(sent);
    });

    it.each([
        ['no batches', (job) => { job.batches = []; }],
        ['a missing batch list', (job) => { delete job.batches; }],
        ['a batch without its action', (job) => { delete job.batches[0].actionString; }],
        ['fewer batches than approved', (job) => { job.approvedPlan.batches.push(job.approvedPlan.batches[0]); }],
    ])('holds a job with %s as it is and still lists the others', async (_name, damage) => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const id = { walletId: 'wallet-1', jobId };
        const stored = await change(h, damage);
        const held = await stored();
        const [record] = await h.vault.pendingTxs.list();
        const good = harness();
        good.sdk.encoder.createTx.mockRejectedValueOnce(new Error('encoder is away'));
        const other = request();
        other.rows[0].amount = '5';
        await handleLargeMultiSendStart(other, good.deps).catch(() => {});
        const [goodRecord] = await good.vault.pendingTxs.list();
        await h.vault.pendingTxs.put(goodRecord);

        const { jobs } = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);
        expect(jobs.map(({ state }) => state)).toEqual(['running', 'needs-attention']);
        expect(jobs[1].jobId).toBe(jobId);
        await expect(handleLargeMultiSendStatus(id, h.deps))
            .resolves.toMatchObject({ state: 'needs-attention', batchCount: 0 });
        const sent = [...h.broadcasts];
        await expect(handleLargeMultiSendResume(id, h.deps)).rejects.toThrow(/stored job is damaged/);
        await expect(handleLargeMultiSendStart(request(), h.deps)).rejects.toThrow();
        expect(h.broadcasts).toEqual(sent);
        expect(await h.vault.pendingTxs.get(record.id)).toEqual(record);
        expect(await stored()).toEqual(held);
    });

    it('resumes from the stored plan and reconciles without signing a paid batch again', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const signCount = h.signer.signPsbt.mock.calls.length;

        await expect(handleLargeMultiSendResume({ walletId: 'wallet-1', jobId }, h.deps))
            .resolves.toEqual({ jobId });
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(signCount);
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-action-psbt-0']);
        const status = await handleLargeMultiSendStatus({ walletId: 'wallet-1', jobId }, h.deps);
        expect(status.batches).toEqual([{
            index: 0,
            state: 'confirmed',
            fundingTxid: 'txid-funding-psbt',
            fundingState: 'broadcast',
            commitConfirmed: false,
            rowCount: 2,
            peopleCount: 2,
            mined: true,
            txids: ['txid-action-psbt-0'],
        }]);
    });

    it('keeps a batch resend count through the stored job, so a Resume cannot reset the cap', async () => {
        const h = harness();
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.jobId === jobId);
        Object.assign(record.params[kind].batches[0], {
            state: 'broadcast',
            resends: { 'txid-action-psbt-0': 2 },
            absentSince: 1_700_000_000_000,
            absentTxid: 'txid-action-psbt-0',
        });
        await h.vault.pendingTxs.put(record);

        await handleLargeMultiSendResume({ walletId: 'wallet-1', jobId }, h.deps);
        const [after] = await h.vault.pendingTxs.list();
        expect(after.params[kind].batches[0]).toMatchObject({
            state: 'confirmed',
            resends: { 'txid-action-psbt-0': 2 },
            absentSince: null,
            absentTxid: null,
        });
    });

    it('runs the job from the address type the wallet recorded for its source', async () => {
        const h = harness();
        h.vault.addresses.findBy.mockImplementation(async (field, value) => (
            field === 'address' && value === SOURCE.address ? [{ ...SOURCE, addressType: 'p2sh-p2wpkh' }] : []
        ));
        const { jobId } = await handleLargeMultiSendStart(request(), h.deps);
        const [record] = await h.vault.pendingTxs.list();
        const kind = Object.keys(record.params).find((name) => record.params[name]?.jobId === jobId);

        expect(record.params[kind].executionSource).toMatchObject({
            address: SOURCE.address, addressType: 'p2sh-p2wpkh',
        });
    });

    it('joins a resume to the run already going for that job instead of starting a second', async () => {
        const h = harness();
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        const sign = h.signer.signPsbt.getMockImplementation();
        let holding = false;
        h.signer.signPsbt.mockImplementation(async (input) => {
            if (input.psbtHex.startsWith('action-psbt') && !holding) {
                holding = true;
                await held;
            }
            return sign(input);
        });
        const started = handleLargeMultiSendStart(request(), h.deps);
        await vi.waitFor(() => expect(holding).toBe(true));
        const { jobs: [{ jobId }] } = await handleLargeMultiSendList({ walletId: 'wallet-1' }, h.deps);

        const resumed = handleLargeMultiSendResume({ walletId: 'wallet-1', jobId }, h.deps);
        release();
        await expect(Promise.all([started, resumed])).resolves.toEqual([{ jobId }, { jobId }]);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(2);
        expect(h.broadcasts).toEqual(['signed-funding-psbt', 'signed-action-psbt-0']);
    });

    it('reports a live run after unmount and remount, then the existing poll follows its end', async () => {
        const h = harness();
        const planned = handleLargeMultiSendEstimate(request(), h.deps);
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        const sign = h.signer.signPsbt.getMockImplementation();
        let holding = false;
        h.signer.signPsbt.mockImplementation(async (input) => {
            if (input.psbtHex.startsWith('action-psbt') && !holding) {
                holding = true;
                await held;
            }
            return sign(input);
        });
        routeMessaging.current = {
            largeMultiSendStart: vi.fn((input) => handleLargeMultiSendStart(input, h.deps)),
            largeMultiSendStatus: vi.fn((input) => handleLargeMultiSendStatus(input, h.deps)),
            largeMultiSendResume: vi.fn((input) => handleLargeMultiSendResume(input, h.deps)),
            largeMultiSendList: vi.fn((input) => handleLargeMultiSendList(input, h.deps)),
        };

        const first = renderHook(() => useLargeMultiSend('wallet-1', { intervalMs: 5 }));
        await waitFor(() => expect(first.result.current.busy).toBe(false));
        let starting;
        act(() => {
            const input = request();
            starting = first.result.current.start({
                chainId: input.chainId,
                from: input.from,
                rows: input.rows,
                feeRate: input.feeRate,
                jobId: planned.jobId,
            });
        });
        await waitFor(() => expect(holding).toBe(true));
        await waitFor(() => expect(first.result.current.job).toMatchObject({
            jobId: planned.jobId, state: 'running', running: true,
        }));

        first.unmount();
        const second = renderHook(() => useLargeMultiSend('wallet-1', { intervalMs: 5 }));
        await waitFor(() => expect(second.result.current.unfinished).toEqual([
            expect.objectContaining({ jobId: planned.jobId, running: true }),
        ]));
        await act(async () => {
            await second.result.current.open(planned.jobId, 'dogecoin-regtest');
        });
        expect(second.result.current.job).toMatchObject({ state: 'running', running: true });
        await expect(handleLargeMultiSendStatus({
            walletId: 'wallet-1', jobId: planned.jobId,
        }, { ...h.deps, vault: { ...h.vault } })).resolves.toMatchObject({ running: false });

        release();
        await starting;
        await waitFor(() => expect(second.result.current.job).toMatchObject({
            state: 'complete', running: false,
        }));
        expect(routeMessaging.current.largeMultiSendResume).not.toHaveBeenCalled();
        second.unmount();
    });

    it('dispatches largeMultiSend.list through the real background host', async () => {
        const host = backgroundHost(fakeVault());
        expect(host.types()).toEqual(expect.arrayContaining([
            'largeMultiSend.start',
            'largeMultiSend.status',
            'largeMultiSend.resume',
            'largeMultiSend.list',
        ]));

        await expect(host.handle({
            type: 'largeMultiSend.list',
            request: { walletId: 'wallet-1' },
        })).resolves.toEqual({ ok: true, result: { jobs: [] } });
    });

    it('binds a string source to its stored device record before start', async () => {
        const vault = fakeVault({ ...SOURCE, source: 'ledger', signerId: 'device-1' });
        const host = backgroundHost(vault);
        const res = await host.handle({ type: 'largeMultiSend.start', request: request() });

        expect(res.ok).toBe(false);
        expect(res.error.message).toMatch(/ledger address; sign it with its own device/);
        expect(await vault.pendingTxs.list()).toEqual([]);
    });
});
