// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Refuse an envelope job from a 65-byte key before anything is built; keep
// Dogecoin data jobs and compressed keys running.

import { secp256k1 } from '@noble/curves/secp256k1';
import { describe, expect, it, vi } from 'vitest';
import {
    createJobStore,
    LARGE_MULTI_SEND_JOB_KIND,
} from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import {
    handleLargeMultiSendResume,
    handleLargeMultiSendStart,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createAddress } from '../../../../packages/core/src/schemas/address.js';

const WALLET = 'wallet-1';
const REFUSED = /uncompressed public key cannot fund a Taproot envelope job/;
const FUNDING = 'reached the funding build';
const KEY = new Uint8Array(32).fill(0x21);
const COMPRESSED = Buffer.from(secp256k1.getPublicKey(KEY, true)).toString('hex');
const UNCOMPRESSED = Buffer.from(secp256k1.getPublicKey(KEY, false)).toString('hex');

function importedAddress(chain, address, publicKey) {
    return createAddress({
        accountId: null,
        chain,
        network: 'mainnet',
        source: 'imported-wif',
        addressType: 'p2pkh',
        derivationPath: null,
        address,
        publicKey,
        signerId: WALLET,
    });
}

function holding(address) {
    const pending = new Map();
    const read = (rows) => ({
        get: vi.fn(async (id) => rows.find((row) => row.id === id) ?? null),
        list: vi.fn(async () => rows),
        findBy: vi.fn(async (field, value) => rows.filter((row) => row[field] === value)),
    });
    return {
        addresses: read([address]),
        accounts: read([]),
        wallets: read([{ id: WALLET, importedKeys: [{ addressId: address.id }] }]),
        settings: { get: async () => ({}) },
        pendingTxs: {
            get: async (id) => structuredClone(pending.get(id) ?? null),
            list: async () => [...pending.values()].map((row) => structuredClone(row)),
            put: async (row) => { pending.set(row.id, structuredClone(row)); },
        },
    };
}

function harness(chainId, chain, address, publicKey) {
    const vault = holding(importedAddress(chain, address, publicKey));
    const sdk = {
        encoder: {
            getFeeTiers: async () => ({ high: { rate: 1 } }),
            createTx: vi.fn(async () => { throw new Error(FUNDING); }),
            broadcastTx: vi.fn(async () => { throw new Error('broadcast'); }),
        },
        wallet: {},
        getTransaction: async () => null,
        getAction: async () => null,
    };
    const signer = { kind: 'software', signPsbt: vi.fn(async () => { throw new Error('signed'); }) };
    const deps = {
        vault, chainRegistry: defaultRegistry(), sdkRegistry: { get: () => sdk }, signer,
    };
    const request = {
        walletId: WALLET,
        chainId,
        from: address,
        rows: [{ address: 'recipient', tick: 'XCHAIN', amount: '1' }],
        feeRate: 1,
    };
    const jobs = () => createJobStore({ vault, walletId: WALLET }).list();
    return { vault, sdk, signer, deps, request, jobs };
}

// Store a priced job whose source is named by its compressed key.
async function storeJob(h, chainId, address, carrier) {
    const store = createJobStore({ vault: h.vault, walletId: WALLET });
    const job = await store.create({
        jobId: 'job-1',
        chain: chainId,
        from: address,
        carrier,
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: 'SEND|1|XCHAIN|recipient|1' }],
    });
    const [record] = await store.collection.list();
    const executionSource = {
        address, publicKey: COMPRESSED, addressId: 'old-id', derivationPath: null, addressType: 'p2pkh',
    };
    await store.collection.put({
        ...record,
        params: {
            ...record.params,
            [LARGE_MULTI_SEND_JOB_KIND]: { ...job, feeRate: 1, executionSource },
        },
    });
    return store;
}

function expectNothingBuilt(h) {
    expect(h.sdk.encoder.createTx).not.toHaveBeenCalled();
    expect(h.signer.signPsbt).not.toHaveBeenCalled();
    expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
}

const ENVELOPE_CHAINS = [
    ['bitcoin-mainnet', 'bitcoin', '1UncompressedBitcoinSource'],
    ['litecoin-mainnet', 'litecoin', 'LUncompressedLitecoinSource'],
];
const DATA_CHAIN = ['dogecoin-mainnet', 'dogecoin', 'DUncompressedDogecoinSource'];

describe.each(ENVELOPE_CHAINS)('Large Send from an uncompressed key on %s', (chainId, chain, address) => {
    it('refuses the start before the job is stored or anything is composed', async () => {
        const h = harness(chainId, chain, address, UNCOMPRESSED);
        await expect(handleLargeMultiSendStart(h.request, h.deps)).rejects.toThrow(REFUSED);
        expectNothingBuilt(h);
        await expect(h.jobs()).resolves.toEqual([]);
    });

    it('refuses to resume a stored envelope job and leaves it as stored', async () => {
        const h = harness(chainId, chain, address, UNCOMPRESSED);
        const store = await storeJob(h, chainId, address, 'envelope');
        const before = await store.get('job-1');
        await expect(handleLargeMultiSendResume({ walletId: WALLET, jobId: 'job-1' }, h.deps))
            .rejects.toThrow(REFUSED);
        expectNothingBuilt(h);
        await expect(store.get('job-1')).resolves.toEqual(before);
    });

    it('still starts and resumes from the compressed form of the same key', async () => {
        const h = harness(chainId, chain, address, COMPRESSED);
        await expect(handleLargeMultiSendStart(h.request, h.deps)).rejects.toThrow(FUNDING);
        const [{ jobId }] = await h.jobs();
        h.sdk.encoder.createTx.mockClear();
        await expect(handleLargeMultiSendResume({ walletId: WALLET, jobId }, h.deps)).rejects.toThrow(FUNDING);
        expect(h.sdk.encoder.createTx).toHaveBeenCalled();
    });
});

describe('Large Send from an uncompressed key on a data-carrier chain', () => {
    const [chainId, chain, address] = DATA_CHAIN;

    it('starts on dogecoin and reaches the funding build', async () => {
        const h = harness(chainId, chain, address, UNCOMPRESSED);
        await expect(handleLargeMultiSendStart(h.request, h.deps)).rejects.toThrow(FUNDING);
        const [job] = await h.jobs();
        expect(job.approvedPlan.carrier).toBe('data');
    });

    it('resumes a stored dogecoin job and reaches the funding build', async () => {
        const h = harness(chainId, chain, address, UNCOMPRESSED);
        await storeJob(h, chainId, address, 'data');
        await expect(handleLargeMultiSendResume({ walletId: WALLET, jobId: 'job-1' }, h.deps))
            .rejects.toThrow(FUNDING);
        expect(h.sdk.encoder.createTx).toHaveBeenCalled();
    });
});
