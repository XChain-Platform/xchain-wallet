// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { compiledPayloadByteLen } from '../../../../packages/core/src/flows/envelopeSelection.js';
import { ENVELOPE_MAX_PAYLOAD } from '../../../../packages/core/src/flows/fileSizeLimits.js';
import {
    estimateJobFee,
    planBatches,
} from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { MAX_SEND_LEGS, sendBatchCapacity } from '../../../../packages/core/src/flows/sendBatchCapacity.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

const registry = defaultRegistry();
const LITECOIN = ['litecoin-mainnet', 'litecoin-testnet'];
const FEE_RATE = 2;
const LTC_DUST = 5_460;
const BTC_DUST = 546;
// The SEND leg cap the airdrop plan is sized against, kept as a literal so a
// changed cap fails here.
const RECIPIENT_CAP = 1_000;

function networkOf(chainId) {
    return new XChainSDK({ network: chainId, preflight: false }).wallet.getBitcoinNetwork();
}

function recipients(count, chainId, amountOf = () => '1') {
    const network = networkOf(chainId);
    return Array.from({ length: count }, (_unused, index) => ({
        address: bitcoin.address.toBech32(
            createHash('sha256').update(`airdrop-recipient-${index}`).digest().subarray(0, 20),
            0,
            network.bech32,
        ),
        tick: 'XCHAIN',
        amount: amountOf(index),
    }));
}

function envelopePlan(chainId, rows, from = 'source') {
    const chain = registry.get(chainId);
    return planBatches({
        rows, chain, from, capacity: sendBatchCapacity({ chain, signerSupportsEnvelope: true }),
    });
}

describe('large multi-send planning on litecoin', () => {
    it.each(LITECOIN)('carries %s in the Taproot envelope when the signer can reveal one', (chainId) => {
        const plan = envelopePlan(chainId, recipients(3, chainId));
        expect(plan.carrier).toBe('envelope');
        expect(plan.chain).toBe(chainId);
    });

    it.each(LITECOIN)('falls back to the data lane on %s for a signer that cannot reveal', (chainId) => {
        const chain = registry.get(chainId);
        const plan = planBatches({
            rows: recipients(300, chainId), chain, from: 'source', capacity: sendBatchCapacity({ chain }),
        });
        expect(plan.carrier).toBe('data');
        expect(plan.batches.length).toBeGreaterThan(1);
    });

    it('cuts 1,001 same-tick litecoin recipients into a 1,000-leg SEND v1 batch and a single-leg remainder', () => {
        expect(MAX_SEND_LEGS).toBe(RECIPIENT_CAP);
        const rows = recipients(RECIPIENT_CAP + 1, 'litecoin-mainnet');
        const plan = envelopePlan('litecoin-mainnet', rows);

        expect(plan.batches.map((batch) => batch.rowCount)).toEqual([RECIPIENT_CAP, 1]);
        expect(plan.batches[0].actionString.startsWith('SEND|1|XCHAIN|1|ltc1q')).toBe(true);
        expect(plan.batches[1].actionString).toBe(`SEND|0|XCHAIN|1|${rows.at(-1).address}`);
        expect(compiledPayloadByteLen(plan.batches[0].actionString, null, null))
            .toBeLessThanOrEqual(ENVELOPE_MAX_PAYLOAD);
    });

    it('holds long-amount litecoin batches at the 1,000-leg SEND cap, inside the payload byte limit', () => {
        const rows = recipients(2 * RECIPIENT_CAP + 1, 'litecoin-mainnet', () => '123456789.12345678');
        const plan = envelopePlan('litecoin-mainnet', rows);
        const [first] = plan.batches;
        const bytes = compiledPayloadByteLen(first.actionString, null, null);

        expect(plan.batches.map((batch) => batch.rowCount)).toEqual([RECIPIENT_CAP, RECIPIENT_CAP, 1]);
        expect(bytes).toBeLessThanOrEqual(ENVELOPE_MAX_PAYLOAD);
        expect(plan.batches.reduce((sum, batch) => sum + batch.rowCount, 0)).toBe(rows.length);
    });

    it('sends mixed ticks as SEND v2 legs', () => {
        const rows = recipients(4, 'litecoin-testnet').map((row, index) => ({
            ...row, tick: index % 2 ? 'DANK' : 'XCHAIN',
        }));
        const plan = envelopePlan('litecoin-testnet', rows);
        expect(plan.batches).toHaveLength(1);
        expect(plan.batches[0].actionString.startsWith('SEND|2|XCHAIN|1|tltc1q')).toBe(true);
    });
});

describe('large multi-send fee quote on litecoin', () => {
    it.each(LITECOIN)('funds each %s envelope batch with three dust floors of 5,460', (chainId) => {
        const plan = envelopePlan(chainId, recipients(300, chainId));
        const quote = estimateJobFee(plan, FEE_RATE);

        expect(plan.batches).toHaveLength(1);
        expect(quote.outputs[0] - quote.batchFees[0]).toBe(3 * LTC_DUST);
        expect(quote.outputs[0]).toBeGreaterThanOrEqual(21_840);
        expect(quote.transactions).toBe(3);
    });

    it('prices a litecoin envelope batch above the same batch on bitcoin', () => {
        const rows = recipients(300, 'litecoin-mainnet');
        const bitcoinPlan = envelopePlan('bitcoin-mainnet', rows);
        const litecoinPlan = envelopePlan('litecoin-mainnet', rows);
        const onBitcoin = estimateJobFee(bitcoinPlan, FEE_RATE);
        const onLitecoin = estimateJobFee(litecoinPlan, FEE_RATE);

        expect(onBitcoin.outputs[0] - onBitcoin.batchFees[0]).toBe(2 * BTC_DUST);
        expect(onLitecoin.outputs[0]).toBeGreaterThan(onBitcoin.outputs[0]);
    });

    it('funds each litecoin data-lane batch with one dust floor per chunk plus one', () => {
        const chain = registry.get('litecoin-mainnet');
        const plan = planBatches({
            rows: recipients(300, 'litecoin-mainnet'), chain, from: 'source', capacity: sendBatchCapacity({ chain }),
        });
        const quote = estimateJobFee(plan, FEE_RATE);

        plan.batches.forEach((batch, index) => {
            const chunks = Math.ceil(compiledPayloadByteLen(batch.actionString, null, null) / 476);
            expect(quote.outputs[index] - quote.batchFees[index]).toBe((chunks + 1) * LTC_DUST);
        });
    });
});
