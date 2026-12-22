// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { createJobStore } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { largeMultiSendSigningSource } from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';

const ADDRESS = {
    id: 'address-1',
    accountId: 'account-1',
    address: 'bcrt1qsource',
    publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'ledger',
    signerId: 'device-1',
};

function collection(initial = []) {
    const rows = new Map(initial.map((row) => [row.id, structuredClone(row)]));
    return {
        get: vi.fn(async (id) => structuredClone(rows.get(id) ?? null)),
        list: vi.fn(async () => [...rows.values()].map((row) => structuredClone(row))),
        put: vi.fn(async (row) => { rows.set(row.id, structuredClone(row)); }),
    };
}

function vault() {
    const addresses = collection([ADDRESS]);
    return {
        pendingTxs: collection(),
        addresses: {
            ...addresses,
            findBy: vi.fn(async (field, value) => (
                field === 'address' && value === ADDRESS.address ? [ADDRESS] : []
            )),
        },
        accounts: { get: vi.fn(async () => ({ id: 'account-1', walletId: 'wallet-1' })) },
    };
}

function backgroundHost(store, signerPool) {
    return createBackgroundHost({
        vault: store,
        chainRegistry: { get: () => ({ networkKind: 'regtest' }) },
        sdkRegistry: { get: () => ({}), for: () => ({}) },
        signerPool,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

function plan(jobId) {
    return {
        jobId,
        chain: 'bitcoin-regtest',
        from: ADDRESS.address,
        carrier: 'data',
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: 'SEND|1|TOKEN|to|1' }],
    };
}

describe('largeMultiSendSigningSource', () => {
    it('resolves a start string to the wallet stored address record', async () => {
        const store = vault();
        await expect(largeMultiSendSigningSource('start', {
            walletId: 'wallet-1', from: ADDRESS.address,
        }, { vault: store })).resolves.toMatchObject({
            addressId: ADDRESS.id,
            address: ADDRESS.address,
        });
    });

    it('resolves an older resume job from its approved plan', async () => {
        const store = vault();
        const jobs = createJobStore({ vault: store, walletId: 'wallet-1' });
        await jobs.create(plan('old-job'));

        await expect(largeMultiSendSigningSource('resume', {
            walletId: 'wallet-1', jobId: 'old-job',
        }, { vault: store })).resolves.toMatchObject({
            addressId: ADDRESS.id,
            address: ADDRESS.address,
        });
    });

    it('refuses resume when the saved source no longer resolves', async () => {
        const store = vault();
        const jobs = createJobStore({ vault: store, walletId: 'wallet-1' });
        await jobs.create(plan('missing-source'));
        store.addresses.findBy.mockResolvedValue([]);

        await expect(largeMultiSendSigningSource('resume', {
            walletId: 'wallet-1', jobId: 'missing-source',
        }, { vault: store })).rejects.toThrow(/source address record is required/);
    });

    it('runs the stored device binding check before dispatching resume', async () => {
        const store = vault();
        const jobs = createJobStore({ vault: store, walletId: 'wallet-1' });
        await jobs.create(plan('device-job'));
        const signerPool = { get: vi.fn(() => ({ kind: 'software' })) };
        const host = backgroundHost(store, signerPool);

        const result = await host.handle({
            type: 'largeMultiSend.resume',
            request: { walletId: 'wallet-1', jobId: 'device-job' },
        });

        expect(result.ok).toBe(false);
        expect(result.error.message).toMatch(/ledger address; sign it with its own device/);
        expect(signerPool.get).not.toHaveBeenCalled();
        await expect(jobs.get('device-job')).resolves.toMatchObject({ jobId: 'device-job' });
    });
});
