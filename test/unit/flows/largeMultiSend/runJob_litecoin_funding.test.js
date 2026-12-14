// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import bitcoin from 'bitcoinjs-lib';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import { estimateJobFee, planBatches } from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { sendBatchCapacity } from '../../../../packages/core/src/flows/sendBatchCapacity.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createFakeUtxoChain } from './fakeUtxoChain.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

const unbudgeted = { call: (_method, invoke) => invoke() };

function recipients(count, network) {
    return Array.from({ length: count }, (_unused, index) => ({
        address: bitcoin.address.toBech32(createHash('sha256').update(`ltc-${index}`).digest().subarray(0, 20), 0, network.bech32),
        tick: 'XCHAIN',
        amount: String(index + 1),
    }));
}

describe('runJob funding on litecoin testnet', () => {
    it('funds every batch from the source itself, quotes no fee and adds no output beside the carrier', async () => {
        const network = new XChainSDK({ network: 'litecoin-testnet', preflight: false }).wallet.getBitcoinNetwork();
        const sourceAddress = bitcoin.address.toBech32(Buffer.alloc(20, 7), 0, network.bech32);
        const source = { address: sourceAddress, publicKey: `02${'44'.repeat(32)}`, addressId: 'ltc-source' };
        const chain = defaultRegistry().get('litecoin-testnet');
        const plan = planBatches({
            rows: recipients(40, network), chain, from: source,
            capacity: { carrier: 'data', maxBytes: 120 },
        });
        expect(plan.batches.length).toBeGreaterThan(3);

        const fake = createFakeUtxoChain({ source, sourceValue: 50_000_000 });
        const requests = [];
        const createTx = fake.encoder.createTx;
        fake.encoder.createTx = (params) => { requests.push(params); return createTx(params); };
        let stored = structuredClone({ ...plan, from: source });
        const store = {
            get: async () => structuredClone(stored),
            put: async (next) => { stored = structuredClone(next); },
        };

        const result = await runJob({
            job: stored, store, reconcile: reconcileJob,
            estimateFee: (job) => estimateJobFee(job, 2),
            signer: fake.signer, sdk: fake.sdk, encoderPacer: unbudgeted,
        });

        expect(result.status).toBe('complete');
        const fundingBuilds = requests.filter((request) => request.customOutputs);
        expect(fundingBuilds).toHaveLength(1);
        expect(fundingBuilds[0].customOutputs).toHaveLength(plan.batches.length);
        for (const output of fundingBuilds[0].customOutputs) expect(output.address).toBe(sourceAddress);
        expect(fundingBuilds[0].customOutputs.map((output) => output.value))
            .toEqual(estimateJobFee(plan, 2).outputs);
        for (const request of requests) expect(request).not.toHaveProperty('feeQuote');
        for (const request of requests.filter((entry) => !entry.customOutputs)) {
            expect(request).not.toHaveProperty('customOutputs');
        }
        expect(fake.deliveries).toHaveLength(plan.batches.length);
        expect(new Set(fake.deliveries).size).toBe(plan.batches.length);
    });
});
