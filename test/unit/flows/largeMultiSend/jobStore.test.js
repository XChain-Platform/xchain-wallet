// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { InMemoryBackend, Vault } from '../../../../packages/core/src/storage/index.js';
import {
    LARGE_MULTI_SEND_BATCH_STATES,
    createJobStore,
    hasFeeRate,
    hasIndexerVerdict,
    hasIntactBatches,
} from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import {
    reconcileJob,
} from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';

class CountingBackend extends InMemoryBackend {
    constructor() {
        super();
        this.saves = 0;
    }

    async save(blob, options) {
        this.saves += 1;
        await super.save(blob, options);
    }
}

const KEY = new Uint8Array(32).fill(7);
const TXID = 'a'.repeat(64);
const SECOND_TXID = 'b'.repeat(64);
const FUNDING_TXID = 'c'.repeat(64);
const ADDRESS = 'bcrt1qfunding';

function plan(jobId = 'job-1') {
    return {
        jobId,
        chain: 'bitcoin-regtest',
        from: ADDRESS,
        carrier: 'envelope',
        batches: [
            { index: 0, firstRow: 0, rowCount: 2, actionString: 'SEND|0|A|T|1|B|T|2' },
            { index: 1, firstRow: 2, rowCount: 1, actionString: 'SEND|0|C|T|3' },
        ],
    };
}

async function openVault(backend) {
    const vault = new Vault({ backend, masterKey: KEY });
    await vault.open();
    return vault;
}

function fundingOutpoint() {
    return { txid: FUNDING_TXID, vout: 3, address: ADDRESS };
}

describe('large multi-send job storage', () => {
    it('persists every state with exactly one awaited write per transition', async () => {
        const backend = new CountingBackend();
        const vault = await openVault(backend);
        const store = createJobStore({
            vault,
            walletId: 'wallet-1',
            now: () => '2026-11-30T12:00:00.000Z',
        });

        let job = await store.create(plan());
        expect(job.approvedPlan).toEqual(plan());
        expect(job.batches.map((batch) => batch.state)).toEqual(['planned', 'planned']);
        expect(job.batches[0]).toMatchObject({ signedHex: null, txids: [], fundingOutpoint: null });
        expect(backend.saves).toBe(1);

        job = await store.setFundingOutpoint('job-1', 0, fundingOutpoint());
        expect(job.batches[0].fundingOutpoint).toEqual(fundingOutpoint());
        expect(backend.saves).toBe(2);

        job = await store.markSigned('job-1', 0, { signedHex: '02000000', txids: [TXID] });
        expect(job.batches[0]).toMatchObject({ state: 'signed', signedHex: '02000000', txids: [TXID] });
        expect(backend.saves).toBe(3);

        job = await store.markBroadcast('job-1', 0, { txids: [TXID, SECOND_TXID] });
        expect(job.batches[0]).toMatchObject({ state: 'broadcast', txids: [TXID, SECOND_TXID] });
        expect(backend.saves).toBe(4);

        job = await store.markConfirmed('job-1', 0);
        expect(job.batches[0].state).toBe('confirmed');
        expect(backend.saves).toBe(5);

        job = await store.markStopped('job-1', 1, 'funding input spent');
        expect(job.batches[1]).toMatchObject({ state: 'stopped', stoppedReason: 'funding input spent' });
        expect(backend.saves).toBe(6);
        expect(new Set(job.batches.map((batch) => batch.state))).toEqual(new Set(['confirmed', 'stopped']));
        expect(LARGE_MULTI_SEND_BATCH_STATES).toEqual([
            'planned', 'signed', 'broadcast', 'confirmed', 'stopped', 'failed',
            'needs-attention', 'skipped',
        ]);
    });

    it('writes the plan and its choices as one record', async () => {
        const backend = new CountingBackend();
        const store = createJobStore({ vault: await openVault(backend), walletId: 'wallet-1' });
        await store.create(plan(), { feeRate: 7, executionSource: { address: ADDRESS } });

        expect(backend.saves).toBe(1);
        await expect(store.get('job-1')).resolves.toMatchObject({
            feeRate: 7, executionSource: { address: ADDRESS }, approvedPlan: plan(),
        });
    });

    it('stores a fee rate only for a job without one', async () => {
        const store = createJobStore({
            vault: await openVault(new CountingBackend()), walletId: 'wallet-1',
        });
        await store.create(plan());
        for (const bad of [undefined, null, 0, -1, 'fast', Infinity]) {
            await expect(store.setFeeRate('job-1', bad)).rejects.toThrow(/feeRate must be positive/);
        }
        expect(hasFeeRate(await store.get('job-1'))).toBe(false);

        await expect(store.setFeeRate('job-1', 4)).resolves.toMatchObject({ feeRate: 4 });
        await expect(store.setFeeRate('job-1', 9)).resolves.toMatchObject({ feeRate: 4 });
        await expect(store.get('job-1')).resolves.toMatchObject({ feeRate: 4 });
    });

    it('tells an intact job from one that lost or changed its batches', async () => {
        const store = createJobStore({
            vault: await openVault(new CountingBackend()), walletId: 'wallet-1',
        });
        const job = await store.create(plan());
        const [first, second] = job.batches;
        expect(hasIntactBatches(job)).toBe(true);
        expect(hasIntactBatches({ ...job, approvedPlan: undefined })).toBe(true);
        for (const batches of [
            undefined, null, {}, [], [first], [first, null], [first, first],
            [first, { ...second, state: 'other' }], [first, { ...second, actionString: '' }],
            [first, { ...second, index: undefined }],
        ]) {
            expect(hasIntactBatches({ ...job, batches })).toBe(false);
        }
    });

    it('needs a stored indexer block before a confirmed batch counts as answered', () => {
        expect(hasIndexerVerdict({ state: 'confirmed', indexerCarrierBlock: 0 })).toBe(true);
        for (const batch of [
            null, { state: 'confirmed' }, { state: 'confirmed', indexerCarrierBlock: null },
            { state: 'confirmed', indexerCarrierBlock: -1 }, { state: 'broadcast', indexerCarrierBlock: 9 },
        ]) {
            expect(hasIndexerVerdict(batch)).toBe(false);
        }
    });

    it('records an indexer refusal of a broadcast batch as failed and final', async () => {
        const vault = await openVault(new CountingBackend());
        const store = createJobStore({ vault, walletId: 'wallet-1' });
        await store.create(plan());
        await store.setFundingOutpoint('job-1', 0, fundingOutpoint());
        await store.markSigned('job-1', 0, { signedHex: '00', txids: [TXID] });
        await store.markBroadcast('job-1', 0);

        const job = await store.markFailed('job-1', 0, 'invalid: SEND (too many legs)');
        expect(job.batches[0]).toMatchObject({
            state: 'failed', failedReason: 'invalid: SEND (too many legs)',
        });
        await expect(store.markConfirmed('job-1', 0))
            .rejects.toThrow(/cannot transition failed to confirmed/);
    });

    it('fails a planned batch before it is signed', async () => {
        const vault = await openVault(new CountingBackend());
        const store = createJobStore({ vault, walletId: 'wallet-1' });
        await store.create(plan());

        const job = await store.markFailed('job-1', 0, 'network refused batch');
        expect(job.batches[0]).toMatchObject({
            state: 'failed', failedReason: 'network refused batch',
        });
        await expect(store.markSigned('job-1', 0, { signedHex: '00', txids: [TXID] }))
            .rejects.toThrow(/cannot transition failed to signed/);
    });

    it('holds a broadcast batch for attention and never moves it again', async () => {
        const vault = await openVault(new CountingBackend());
        const store = createJobStore({ vault, walletId: 'wallet-1' });
        await store.create(plan());
        await store.setFundingOutpoint('job-1', 0, fundingOutpoint());
        await store.markSigned('job-1', 0, { signedHex: '00', txids: [TXID] });
        await store.markBroadcast('job-1', 0);

        const job = await store.markNeedsAttention('job-1', 0, 'no indexer verdict');
        expect(job.batches[0]).toMatchObject({
            state: 'needs-attention', attentionReason: 'no indexer verdict',
        });
        await expect(store.markBroadcast('job-1', 0))
            .rejects.toThrow(/cannot transition needs-attention to broadcast/);
        await expect(store.markConfirmed('job-1', 0))
            .rejects.toThrow(/cannot transition needs-attention to confirmed/);
    });

    it('loads the approved plan and batch checkpoints through a fresh vault and store', async () => {
        const backend = new CountingBackend();
        const firstVault = await openVault(backend);
        const firstStore = createJobStore({ vault: firstVault, walletId: 'wallet-1' });
        await firstStore.create(plan());
        await firstStore.markSigned('job-1', 0, {
            signedHex: 'deadbeef',
            txids: [TXID],
            fundingOutpoint: fundingOutpoint(),
        });
        firstVault.close();

        const secondVault = await openVault(backend);
        const secondStore = createJobStore({ vault: secondVault, walletId: 'wallet-1' });
        const restored = await secondStore.get('job-1');
        expect(restored.approvedPlan).toEqual(plan());
        expect(restored.batches[0]).toMatchObject({
            state: 'signed',
            signedHex: 'deadbeef',
            txids: [TXID],
            fundingOutpoint: fundingOutpoint(),
        });
        expect(await secondStore.list()).toEqual([restored]);
        expect(await createJobStore({ vault: secondVault, walletId: 'wallet-2' }).list()).toEqual([]);
    });

    it('refuses invalid and backward state changes', async () => {
        const vault = await openVault(new CountingBackend());
        const store = createJobStore({ vault, walletId: 'wallet-1' });
        await store.create(plan());
        await expect(store.markBroadcast('job-1', 0, { txids: [TXID] }))
            .rejects.toThrow(/cannot transition planned to broadcast/);
        await store.setFundingOutpoint('job-1', 0, fundingOutpoint());
        await store.markSigned('job-1', 0, { signedHex: '00', txids: [TXID] });
        await expect(store.transition('job-1', 0, 'planned'))
            .rejects.toThrow(/cannot transition signed to planned/);
    });
});
function batch(index, overrides = {}) {
    return {
        index,
        state: 'signed',
        signedHex: `hex-${index}`,
        txids: [String(index + 1).repeat(64)],
        fundingOutpoint: {
            txid: String.fromCharCode(100 + index).repeat(64),
            vout: index,
            address: `${ADDRESS}-${index}`,
        },
        ...overrides,
    };
}

describe('large multi-send job reconciliation', () => {
    it('returns done when a signed or broadcast transaction is included or in mempool', async () => {
        const included = batch(0);
        const mempool = batch(1, { state: 'broadcast' });
        const chainRead = {
            transaction: vi.fn(async (txid) => (
                txid === included.txids[0] ? { block_index: 42 } : { status: 'mempool' }
            )),
            utxos: vi.fn(),
        };
        await expect(reconcileJob({ batches: [included, mempool] }, chainRead)).resolves.toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [
                { index: 0, verdict: 'done' },
                { index: 1, verdict: 'done' },
            ],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('returns done when an envelope reveal is found while the commit lookup throws', async () => {
        const pending = batch(10, { txids: [TXID, SECOND_TXID] });
        const chainRead = {
            transaction: vi.fn(async (txid) => {
                if (txid === TXID) throw new Error('commit lookup failed');
                return { block_height: 43 };
            }),
            utxos: vi.fn(),
        };
        await expect(reconcileJob({
            approvedPlan: { carrier: 'envelope' },
            batches: [pending],
        }, chainRead)).resolves.toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [{ index: 10, verdict: 'done' }],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('returns unknown when only the envelope commit is found and the reveal lookup throws', async () => {
        const pending = batch(11, { txids: [TXID, SECOND_TXID] });
        const chainRead = {
            transaction: vi.fn(async (txid) => {
                if (txid === SECOND_TXID) throw new Error('reveal lookup failed');
                return { block_height: 44 };
            }),
            utxos: vi.fn(),
        };
        await expect(reconcileJob({
            approvedPlan: { carrier: 'envelope' },
            batches: [pending],
        }, chainRead)).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 11, verdict: 'unknown' }],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('returns unknown when both envelope transaction lookups throw', async () => {
        const pending = batch(12, { txids: [TXID, SECOND_TXID] });
        const chainRead = {
            transaction: vi.fn(async () => { throw new Error('lookup failed'); }),
            utxos: vi.fn(),
        };
        await expect(reconcileJob({
            approvedPlan: { carrier: 'envelope' },
            batches: [pending],
        }, chainRead)).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 12, verdict: 'unknown' }],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('does not let another stored txid hide a single-transaction carrier lookup error', async () => {
        const pending = batch(14, { txids: [TXID, SECOND_TXID] });
        const chainRead = {
            transaction: vi.fn(async (txid) => {
                if (txid === TXID) throw new Error('carrier lookup failed');
                return { block_height: 46 };
            }),
            utxos: vi.fn(),
        };
        await expect(reconcileJob({ batches: [pending] }, chainRead)).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 14, verdict: 'unknown' }],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('does not settle an envelope batch when only its commit is found', async () => {
        const pending = batch(13, { txids: [TXID, SECOND_TXID] });
        const chainRead = {
            transaction: vi.fn(async (txid) => (
                txid === TXID ? { block_height: 45 } : null
            )),
            utxos: vi.fn(async () => [
                { txid: pending.fundingOutpoint.txid, vout: pending.fundingOutpoint.vout },
            ]),
        };
        await expect(reconcileJob({
            approvedPlan: { carrier: 'envelope' },
            batches: [pending],
        }, chainRead)).resolves.toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [{ index: 13, verdict: 'rebroadcast' }],
            actions: [{ index: 13, verdict: 'rebroadcast' }],
        });
    });

    it('returns rebroadcast when the transaction is absent and its funding input is live', async () => {
        const pending = batch(2);
        const chainRead = {
            transaction: vi.fn(async () => null),
            utxos: vi.fn(async () => [
                { txid: pending.fundingOutpoint.txid, vout: pending.fundingOutpoint.vout },
            ]),
        };
        const result = await reconcileJob({ batches: [pending] }, chainRead);
        expect(result).toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [{ index: 2, verdict: 'rebroadcast' }],
            actions: [{ index: 2, verdict: 'rebroadcast' }],
        });
        expect(result.batches.some(({ verdict }) => verdict === 'resign')).toBe(false);
        expect(pending.signedHex).toBe('hex-2');
    });

    it('returns stop when an absent transaction funding input was spent elsewhere', async () => {
        const pending = batch(3, { state: 'broadcast' });
        const chainRead = {
            transaction: vi.fn(async () => ({ status: 'absent' })),
            utxos: vi.fn(async () => []),
        };
        await expect(reconcileJob({ batches: [pending] }, chainRead)).resolves.toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [{ index: 3, verdict: 'stop' }],
            actions: [{ index: 3, verdict: 'stop' }],
        });
    });

    it('waits without actions when input liveness cannot be proven', async () => {
        const pending = batch(4);
        await expect(reconcileJob({ batches: [pending] }, {
            transaction: async () => null,
            utxos: async () => null,
        })).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 4, verdict: 'unknown' }],
            actions: [],
        });
    });

    it('treats a timed out input lookup as unknown and returns no action', async () => {
        const pending = batch(9);
        await expect(reconcileJob({ batches: [pending] }, {
            timeoutMs: 5,
            transaction: async () => null,
            utxos: async () => new Promise(() => {}),
        })).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 9, verdict: 'unknown' }],
            actions: [],
        });
    });

    it('treats a throwing transaction lookup as unknown and does not probe inputs', async () => {
        const pending = batch(5);
        const chainRead = {
            transaction: vi.fn(async () => { throw new Error('offline'); }),
            utxos: vi.fn(async () => []),
        };
        await expect(reconcileJob({ batches: [pending] }, chainRead)).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 5, verdict: 'unknown' }],
            actions: [],
        });
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });

    it('treats a timed out transaction lookup as unknown and returns no job actions', async () => {
        const timedOut = batch(6);
        const absentAndLive = batch(7);
        const chainRead = {
            timeoutMs: 5,
            transaction: vi.fn((txid) => (
                txid === timedOut.txids[0] ? new Promise(() => {}) : Promise.resolve(null)
            )),
            utxos: vi.fn(async (address) => {
                const point = absentAndLive.fundingOutpoint;
                return address === point.address ? [{ txid: point.txid, vout: point.vout }] : [];
            }),
        };
        const result = await reconcileJob({ batches: [timedOut, absentAndLive] }, chainRead);
        expect(result).toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [
                { index: 6, verdict: 'unknown' },
                { index: 7, verdict: 'rebroadcast' },
            ],
            actions: [],
        });
        expect(result.actions.some(({ verdict }) => verdict === 'rebroadcast' || verdict === 'stop'))
            .toBe(false);
    });

    it('treats an unexpected transaction reply as unknown', async () => {
        const pending = batch(8);
        await expect(reconcileJob({ batches: [pending] }, {
            transaction: async () => ({ response: 'ok' }),
            utxos: async () => [],
        })).resolves.toEqual({
            status: 'waiting-to-retry',
            waitingToRetry: true,
            batches: [{ index: 8, verdict: 'unknown' }],
            actions: [],
        });
    });

    it('ignores terminal and not-yet-signed batches', async () => {
        const chainRead = { transaction: vi.fn(), utxos: vi.fn() };
        await expect(reconcileJob({ batches: [
            batch(0, { state: 'planned', signedHex: null }),
            batch(1, { state: 'confirmed' }),
            batch(2, { state: 'stopped' }),
        ] }, chainRead)).resolves.toEqual({
            status: 'ready',
            waitingToRetry: false,
            batches: [],
            actions: [],
        });
        expect(chainRead.transaction).not.toHaveBeenCalled();
        expect(chainRead.utxos).not.toHaveBeenCalled();
    });
});
