// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createJobStore } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { handleLargeMultiSendList } from '../../../../packages/core/src/flows/largeMultiSend/routes.js';

const WALLET = 'wallet-1';
const CHAIN = 'bitcoin-mainnet';

function memoryVault() {
    const records = new Map();
    return {
        records,
        pendingTxs: {
            get: async (id) => structuredClone(records.get(id) ?? null),
            list: async () => [...records.values()].map((record) => structuredClone(record)),
            put: async (record) => { records.set(record.id, structuredClone(record)); },
        },
    };
}

async function vaultWithJob() {
    const vault = memoryVault();
    await createJobStore({ vault, walletId: WALLET }).create({
        jobId: 'job-1',
        chain: CHAIN,
        from: 'source-address',
        carrier: 'data',
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: 'SEND|0|DANK|recipient|1' }],
    });
    return vault;
}

describe('large multi-send list chain id', () => {
    it('names the stored chain of an unfinished job', async () => {
        const vault = await vaultWithJob();

        const { jobs } = await handleLargeMultiSendList({ walletId: WALLET }, { vault });
        expect(jobs).toEqual([expect.objectContaining({ jobId: 'job-1', chainId: CHAIN })]);
    });

    it('still lists a stored job that has no chain id, and names none', async () => {
        const vault = await vaultWithJob();
        const [record] = vault.records.values();
        delete record.params.largeMultiSendJob.approvedPlan.chain;

        const { jobs } = await handleLargeMultiSendList({ walletId: WALLET }, { vault });
        expect(jobs).toEqual([expect.objectContaining({ jobId: 'job-1', state: 'running' })]);
        expect(jobs[0]).not.toHaveProperty('chainId');
    });
});
