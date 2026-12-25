// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createJobStore } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { planBatches } from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { findPriorPayments } from '../../../../packages/core/src/flows/largeMultiSend/priorPayments.js';
import { handleLargeMultiSendEstimate } from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { sendBatchCapacity } from '../../../../packages/core/src/flows/sendBatchCapacity.js';

const SOURCE = 'nZpriorPaymentSource';
const OTHER_SOURCE = 'nZotherPaymentSource';
const CHAIN_ID = 'dogecoin-regtest';
const chainRegistry = defaultRegistry();

function collection() {
    const records = new Map();
    return {
        get: async (id) => structuredClone(records.get(id) ?? null),
        list: async () => [...records.values()].map((record) => structuredClone(record)),
        put: async (record) => {
            records.set(record.id, structuredClone(record));
            return structuredClone(record);
        },
    };
}

function rows(token = 'DANK') {
    return [
        { address: 'nZrecipientOne', tick: token, amount: '1' },
        { address: 'nZrecipientTwo', tick: token, amount: '2' },
    ];
}

function request(input = rows(), from = SOURCE) {
    return {
        walletId: 'wallet-1',
        chainId: CHAIN_ID,
        from,
        rows: input,
        feeRate: 2,
    };
}

async function priorRun(input = rows(), from = SOURCE, walletId = 'wallet-1') {
    const vault = { pendingTxs: collection() };
    const plan = planBatches({
        rows: input,
        chain: chainRegistry.get(CHAIN_ID),
        from,
        capacity: sendBatchCapacity({
            chain: chainRegistry.get(CHAIN_ID),
            signerSupportsEnvelope: false,
        }),
    });
    const store = createJobStore({ vault, walletId });
    await store.create(plan);
    await store.markSigned(plan.jobId, 0, {
        signedHex: 'signed-prior-batch',
        txids: ['prior-txid'],
        fundingOutpoint: { txid: 'funding-txid', vout: 0, address: from },
    });
    await store.markBroadcast(plan.jobId, 0);
    return { plan, vault };
}

async function estimate(vault, input = rows(), from = SOURCE) {
    return handleLargeMultiSendEstimate(request(input, from), {
        vault,
        chainRegistry,
        signer: { kind: 'software' },
    });
}

describe('large multi-send prior payment estimate', () => {
    it('finds exact and address-only overlaps after one row is edited', async () => {
        const { plan, vault } = await priorRun();
        const edited = [
            rows()[0],
            { ...rows()[1], amount: '9' },
            { address: 'nZrecipientThree', tick: 'DANK', amount: '3' },
        ];

        await expect(estimate(vault, edited)).resolves.toMatchObject({
            overlapCount: 2,
            alreadyPaidCount: 1,
            priorJobIds: [plan.jobId],
        });
    });

    it('finds every prior recipient when an identical list is run again', async () => {
        const { plan, vault } = await priorRun();

        await expect(estimate(vault)).resolves.toMatchObject({
            overlapCount: 2,
            alreadyPaidCount: 2,
            priorJobIds: [plan.jobId],
        });
    });

    it('finds a matching source stored under another local wallet', async () => {
        const { plan, vault } = await priorRun(rows(), SOURCE, 'older-wallet');

        await expect(estimate(vault)).resolves.toMatchObject({
            overlapCount: 2,
            alreadyPaidCount: 2,
            priorJobIds: [plan.jobId],
        });
    });

    it('reports no overlap for a different source or token', async () => {
        const { vault } = await priorRun();

        await expect(estimate(vault, rows(), OTHER_SOURCE)).resolves.toMatchObject({
            overlapCount: 0,
            alreadyPaidCount: 0,
            priorJobIds: [],
        });
        await expect(estimate(vault, rows('OTHER'))).resolves.toMatchObject({
            overlapCount: 0,
            alreadyPaidCount: 0,
            priorJobIds: [],
        });
    });
});

describe('findPriorPayments', () => {
    it('includes sent batches from running, stopped, done and failed jobs', () => {
        const sentStates = ['broadcast', 'stopped', 'confirmed', 'failed'];
        const jobs = sentStates.map((state) => ({
            jobId: `prior-${state}`,
            approvedPlan: { chain: CHAIN_ID, from: SOURCE },
            batches: [{
                state,
                rowCount: 1,
                actionString: 'SEND|0|DANK|1|nZrecipientOne',
                txids: ['sent-txid'],
            }],
        }));
        jobs.push({
            jobId: 'not-sent',
            approvedPlan: { chain: CHAIN_ID, from: SOURCE },
            batches: [{
                state: 'planned',
                rowCount: 1,
                actionString: 'SEND|0|DANK|1|nZrecipientOne',
                txids: [],
            }],
        });

        expect(findPriorPayments(jobs, {
            network: 'regtest',
            sourceAddress: SOURCE,
            token: 'DANK',
            rows: [rows()[0]],
        })).toEqual({
            overlapCount: 1,
            alreadyPaidCount: 1,
            priorJobIds: sentStates.map((state) => `prior-${state}`),
        });
    });

    it('scans several 50,000-row jobs in linear time', { timeout: 15_000 }, () => {
        const count = 50_000;
        const candidates = Array.from({ length: count }, (_, index) => ({
            address: `recipient-${index}`,
            amount: String(index + 1),
        }));
        const jobs = Array.from({ length: 3 }, (_, jobIndex) => {
            const fields = ['SEND', '1', 'DANK'];
            for (let index = 0; index < count; index += 1) {
                fields.push(String(index + 1 + jobIndex), `recipient-${index}`);
            }
            return {
                jobId: `prior-job-${jobIndex}`,
                approvedPlan: { chain: 'dogecoin-regtest', from: SOURCE },
                batches: [{
                    state: 'confirmed',
                    rowCount: count,
                    actionString: fields.join('|'),
                }],
            };
        });

        const startedAt = performance.now();
        const result = findPriorPayments(jobs, {
            network: 'regtest',
            sourceAddress: SOURCE,
            token: 'DANK',
            rows: candidates,
        });
        const elapsedMs = performance.now() - startedAt;

        expect(result).toEqual({
            overlapCount: count,
            alreadyPaidCount: count,
            priorJobIds: ['prior-job-0', 'prior-job-1', 'prior-job-2'],
        });
        expect(elapsedMs).toBeLessThan(5_000);
    });
});
