// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Watch a Large Send through the real host, vault, signer and SDK while its
// start request is still open; only the encoder and explorer are faked.

import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { encode as encodeWif } from 'wif';
import { importSingleWif } from '../../../packages/core/src/flows/importSingleWif.js';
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

const CHAIN = 'dogecoin-regtest';
const PASSWORD = 'large-send-start-progress';
// Keep the KDF cheap: its cost is not under test.
const KDF = {
    algorithm: 'argon2id',
    salt: Buffer.alloc(16, 23).toString('base64'),
    iterations: 1,
    memory: 8192,
    parallelism: 1,
};
// Fill two batches on Dogecoin, each with a commit and a reveal.
const ROW_COUNT = 260;
const ALL_BROADCASTS = 5;

const chainRegistry = defaultRegistry();
const realSdks = new SDKRegistry({
    chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null,
});

function wifFor(key) {
    return encodeWif({
        version: chainRegistry.get(CHAIN).wifVersionByte, privateKey: key, compressed: true,
    });
}

async function setup() {
    const vault = new Vault({
        backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(29), autoSave: false,
    });
    await vault.open();
    const real = realSdks.get(CHAIN);
    const { wallet, address } = await importSingleWif({
        vault,
        password: PASSWORD,
        chainRegistry,
        sdkRegistry: realSdks,
        chainId: CHAIN,
        wif: wifFor(Buffer.alloc(32, 0x21)),
        addressType: 'p2pkh',
        kdfParams: KDF,
    });
    const chain = createRealPsbtEncoder({ network: real.wallet.resolveNet(), address: address.address });
    const sdk = chain.wrapSdk(real);
    const sdkRegistry = { get: () => sdk, for: () => sdk };
    const signerPool = new SignerPool();
    await signerPool.populate({ vault, password: PASSWORD, chainRegistry, sdkRegistry });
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
    const { wallet: keys } = real;
    const recipient = keys.deriveAddress(
        keys.importWIF(wifFor(Buffer.alloc(32, 0x42))).publicKeyHex, { type: 'p2pkh' },
    );
    return {
        vault,
        chain,
        send: (type, request) => host.handle({
            type: `largeMultiSend.${type}`, request: { walletId: wallet.id, ...request },
        }),
        request: {
            chainId: CHAIN,
            from: address.address,
            feeRate: 2,
            rows: Array.from({ length: ROW_COUNT }, (_unused, index) => ({
                address: recipient, tick: 'XCHAIN', amount: String(index + 1),
            })),
        },
    };
}

// Hold the build of the second batch, so the run stays between two batches.
function holdSecondBatch({ encoder }) {
    const build = encoder.createTx;
    let builds = 0;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const hold = { reached: false, release };
    encoder.createTx = async (params) => {
        if (!params.customOutputs) {
            builds += 1;
            if (builds === 2) {
                hold.reached = true;
                await held;
            }
        }
        return build(params);
    };
    return hold;
}

describe('Large Send while its start request is open', () => {
    it('names the job in the estimate and lists its running batch before the start answers', async () => {
        const h = await setup();
        const hold = holdSecondBatch(h.chain);
        const { result: estimate } = await h.send('estimate', h.request);
        let answered = false;
        const started = h.send('start', h.request).finally(() => { answered = true; });
        await vi.waitFor(() => expect(hold.reached).toBe(true), { timeout: 20_000 });

        const { result: { jobs } } = await h.send('list', {});
        expect(answered).toBe(false);
        expect(jobs).toEqual([expect.objectContaining({
            jobId: estimate.jobId, chainId: CHAIN, state: 'running', batchIndex: 1, batchCount: 2,
        })]);

        hold.release();
        await expect(started).resolves.toEqual({ ok: true, result: { jobId: estimate.jobId } });
        expect(h.chain.broadcastCount()).toBe(ALL_BROADCASTS);
    });

    it('joins a repeated start and a resume to the live run without writing over its stored progress', async () => {
        const h = await setup();
        const hold = holdSecondBatch(h.chain);
        const started = h.send('start', h.request);
        await vi.waitFor(() => expect(hold.reached).toBe(true), { timeout: 20_000 });
        const before = await h.vault.pendingTxs.list();
        const put = vi.spyOn(h.vault.pendingTxs, 'put');

        const repeated = h.send('start', { ...h.request, feeRate: 9 });
        const { result: { jobs: [{ jobId }] } } = await h.send('list', {});
        const resumed = h.send('resume', { jobId });
        await expect(h.vault.pendingTxs.list()).resolves.toEqual(before);

        hold.release();
        await expect(Promise.all([started, repeated, resumed]))
            .resolves.toEqual(Array(3).fill({ ok: true, result: { jobId } }));
        expect(h.chain.broadcastCount()).toBe(ALL_BROADCASTS);
        // Tell the repeated start's writes apart by the fee rate only it carried.
        const rates = put.mock.calls.map(([record]) => record.params.largeMultiSendJob?.feeRate);
        expect(rates.length).toBeGreaterThan(0);
        expect(new Set(rates)).toEqual(new Set([h.request.feeRate]));
    });
});
