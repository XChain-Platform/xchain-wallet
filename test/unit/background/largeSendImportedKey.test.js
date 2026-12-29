// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Run Large Send from an imported private key through the real host, vault,
// signer pool, software signer and SDK; only the encoder and explorer are faked.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { encode as encodeWif } from 'wif';
import { importSingleWif } from '../../../packages/core/src/flows/importSingleWif.js';
import { importWif } from '../../../packages/core/src/flows/importWif.js';
import {
    createJobStore,
    LARGE_MULTI_SEND_JOB_KIND,
} from '../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { planBatches } from '../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { sendBatchCapacity } from '../../../packages/core/src/flows/sendBatchCapacity.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { SignerPool } from '../../../packages/core/src/signers/SignerPool.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createRealPsbtEncoder } from '../../helpers/realPsbtEncoder.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

const PASSWORD = 'large-send-imported-key';
// Keep the KDF cheap: its cost is not under test.
const KDF = {
    algorithm: 'argon2id',
    salt: Buffer.alloc(16, 23).toString('base64'),
    iterations: 1,
    memory: 8192,
    parallelism: 1,
};
const KEY = Buffer.alloc(32, 0x21);
const OTHER_KEY = Buffer.alloc(32, 0x42);
// Fill two batches on Dogecoin, each too large for one OP_RETURN.
const ROW_COUNT = 260;

const chainRegistry = defaultRegistry();
const realSdks = new SDKRegistry({
    chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null,
});

function wifFor(chainId, key, compressed) {
    return encodeWif({
        version: chainRegistry.get(chainId).wifVersionByte, privateKey: key, compressed,
    });
}

function addressOf(chainId, key) {
    const { wallet } = realSdks.get(chainId);
    return wallet.deriveAddress(wallet.importWIF(wifFor(chainId, key, true)).publicKeyHex, { type: 'p2pkh' });
}

async function setup(chainId, { compressed = true } = {}) {
    const vault = new Vault({
        backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(29), autoSave: false,
    });
    await vault.open();
    const wif = wifFor(chainId, KEY, compressed);
    const { wallet, address } = await importSingleWif({
        vault,
        password: PASSWORD,
        chainRegistry,
        sdkRegistry: realSdks,
        chainId,
        wif,
        addressType: 'p2pkh',
        kdfParams: KDF,
    });
    const chain = createRealPsbtEncoder({
        network: realSdks.get(chainId).wallet.resolveNet(), address: address.address,
    });
    const sdk = chain.wrapSdk(realSdks.get(chainId));
    const sdkRegistry = { get: () => sdk, for: () => sdk };

    // Unlock into a fresh signer pool behind a fresh host, as a relock does.
    async function unlock() {
        const signerPool = new SignerPool();
        const summary = await signerPool.populate({ vault, password: PASSWORD, chainRegistry, sdkRegistry });
        expect(summary.pooled).toEqual([wallet.id]);
        const host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStorage: null,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        return (type, request) => host.handle({
            type: `largeMultiSend.${type}`, request: { walletId: wallet.id, ...request },
        });
    }

    const request = {
        chainId,
        from: address.address,
        feeRate: 2,
        rows: Array.from({ length: ROW_COUNT }, (_unused, index) => ({
            address: addressOf(chainId, OTHER_KEY), tick: 'XCHAIN', amount: String(index + 1),
        })),
    };
    return { vault, wallet, address, wif, chain, unlock, request };
}

// Compare x coordinates, which every form of one public key shares.
function expectSignedOnlyBy(chain, publicKey) {
    const x = publicKey.slice(2, 66);
    expect(chain.signers.length).toBeGreaterThan(0);
    for (const key of chain.signers) expect(key.length === 64 ? key : key.slice(2, 66)).toBe(x);
}

const CHAINS = ['bitcoin-regtest', 'litecoin-regtest', 'dogecoin-regtest'];
// Name the key forms the indexer credits: a Taproot envelope binds only a
// 33-byte key, while a Dogecoin data carrier binds the address itself.
const KEY_FORMS = [
    ...CHAINS.map((chainId) => [chainId, 'compressed', true]),
    ['dogecoin-regtest', 'uncompressed', false],
];
const ENVELOPE_CHAINS = ['bitcoin-regtest', 'litecoin-regtest'];
const UNCOMPRESSED_REFUSED = /uncompressed public key cannot fund a Taproot envelope job/;

// Store a priced envelope job planned for this key.
async function storeEnvelopeJob(h, chainId) {
    const plan = planBatches({
        rows: h.request.rows,
        chain: chainId,
        from: h.address.address,
        capacity: sendBatchCapacity({ chain: chainRegistry.get(chainId), signerSupportsEnvelope: true }),
    });
    expect(plan.carrier).toBe('envelope');
    const store = createJobStore({ vault: h.vault, walletId: h.wallet.id });
    const job = await store.create(plan);
    const [record] = await store.collection.list();
    await store.collection.put({
        ...record,
        params: {
            ...record.params,
            [LARGE_MULTI_SEND_JOB_KIND]: { ...job, feeRate: h.request.feeRate },
        },
    });
    return plan.jobId;
}

describe('Large Send from an imported private key', () => {
    it.each(KEY_FORMS)('starts, signs and finishes a job on %s with a %s key', async (chainId, _form, compressed) => {
        const h = await setup(chainId, { compressed });
        const send = await h.unlock();

        const estimate = await send('estimate', h.request);
        expect(estimate.ok, estimate.error?.message).toBe(true);
        const started = await send('start', h.request);
        expect(started.ok, started.error?.message).toBe(true);

        const status = await send('status', started.result);
        const batches = chainId.startsWith('dogecoin') ? 2 : 1;
        expect(status.result).toMatchObject({ state: 'complete', batchCount: batches });
        // Expect one funding transaction, then a commit and a reveal for each batch.
        expect(h.chain.broadcastCount()).toBe(1 + 2 * batches);
        expectSignedOnlyBy(h.chain, h.address.publicKey);
        await expect(send('list', {})).resolves.toEqual({ ok: true, result: { jobs: [] } });
    });

    it.each(KEY_FORMS)('resumes a stopped job on %s with a %s key after a relock', async (chainId, _form, compressed) => {
        const h = await setup(chainId, { compressed });
        h.chain.refuseNextBatch(new Error('encoder offline'));
        const before = await h.unlock();
        const started = await before('start', h.request);
        expect(started.error?.message).toMatch(/encoder offline/);

        const after = await h.unlock();
        const { result: { jobs } } = await after('list', {});
        expect(jobs).toHaveLength(1);
        expect(h.chain.broadcastCount()).toBe(1);
        const resumed = await after('resume', { jobId: jobs[0].jobId });
        expect(resumed.ok, resumed.error?.message).toBe(true);
        const status = await after('status', { jobId: jobs[0].jobId });
        expect(status.result.state).toBe('complete');
        expectSignedOnlyBy(h.chain, h.address.publicKey);
    });

    it.each(CHAINS)('resumes on %s after the key was removed and imported again', async (chainId) => {
        const h = await setup(chainId);
        h.chain.refuseNextBatch(new Error('encoder offline'));
        const before = await h.unlock();
        expect((await before('start', h.request)).error?.message).toMatch(/encoder offline/);

        await h.vault.addresses.delete(h.address.id);
        const again = await importWif({
            vault: h.vault,
            walletId: h.wallet.id,
            password: PASSWORD,
            chainRegistry,
            sdkRegistry: realSdks,
            chainId,
            wif: h.wif,
            addressType: 'p2pkh',
        });
        expect(again.address.address).toBe(h.address.address);
        expect(again.address.id).not.toBe(h.address.id);

        const after = await h.unlock();
        const { result: { jobs: [{ jobId }] } } = await after('list', {});
        const resumed = await after('resume', { jobId });
        expect(resumed.ok, resumed.error?.message).toBe(true);
        expect((await after('status', { jobId })).result.state).toBe('complete');
        expectSignedOnlyBy(h.chain, h.address.publicKey);
    });

    it.each(CHAINS)('refuses an address the wallet does not hold on %s, storing and signing nothing', async (chainId) => {
        const h = await setup(chainId);
        const send = await h.unlock();
        const refused = await send('start', { ...h.request, from: addressOf(chainId, OTHER_KEY) });
        expect(refused.ok).toBe(false);
        expect(refused.error.message).toMatch(/source address record is required/);
        expect(h.chain.requests).toEqual([]);
        expect(h.chain.broadcastCount()).toBe(0);
        await expect(send('list', {})).resolves.toEqual({ ok: true, result: { jobs: [] } });
    });

    it.each(ENVELOPE_CHAINS)('refuses to start from an uncompressed key on %s, storing and signing nothing', async (chainId) => {
        const h = await setup(chainId, { compressed: false });
        const send = await h.unlock();
        const refused = await send('start', h.request);
        expect(refused.ok).toBe(false);
        expect(refused.error.message).toMatch(UNCOMPRESSED_REFUSED);
        expect(h.chain.requests).toEqual([]);
        expect(h.chain.signers).toEqual([]);
        expect(h.chain.broadcastCount()).toBe(0);
        await expect(send('list', {})).resolves.toEqual({ ok: true, result: { jobs: [] } });
    });

    it.each(ENVELOPE_CHAINS)('refuses to resume an envelope job from an uncompressed key on %s', async (chainId) => {
        const h = await setup(chainId, { compressed: false });
        const jobId = await storeEnvelopeJob(h, chainId);
        const send = await h.unlock();
        const before = await send('status', { jobId });
        const refused = await send('resume', { jobId });
        expect(refused.ok).toBe(false);
        expect(refused.error.message).toMatch(UNCOMPRESSED_REFUSED);
        expect(h.chain.requests).toEqual([]);
        expect(h.chain.signers).toEqual([]);
        expect(h.chain.broadcastCount()).toBe(0);
        await expect(send('status', { jobId })).resolves.toEqual(before);
    });

    it.each(ENVELOPE_CHAINS)('refuses an uncompressed key removed and imported again on %s', async (chainId) => {
        const h = await setup(chainId, { compressed: false });
        await h.vault.addresses.delete(h.address.id);
        const again = await importWif({
            vault: h.vault,
            walletId: h.wallet.id,
            password: PASSWORD,
            chainRegistry,
            sdkRegistry: realSdks,
            chainId,
            wif: h.wif,
            addressType: 'p2pkh',
        });
        expect(again.address.address).toBe(h.address.address);
        const send = await h.unlock();
        const refused = await send('start', h.request);
        expect(refused.error?.message).toMatch(UNCOMPRESSED_REFUSED);
        expect(h.chain.requests).toEqual([]);
        expect(h.chain.broadcastCount()).toBe(0);
    });
});

