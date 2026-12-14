// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { compiledPayloadByteLen } from '../../../../packages/core/src/flows/envelopeSelection.js';
import {
    estimateJobFee,
    planBatches,
} from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { quoteMultipartFile } from '../../../../packages/core/src/flows/multipartFilePlan.js';
import { multipartQuoteLanes } from '../../../../packages/core/src/flows/multipartQuoteLanes.js';
import { sendBatchCapacity } from '../../../../packages/core/src/flows/sendBatchCapacity.js';
import { buildSendParams } from '../../../../packages/core/src/flows/sendLegs.js';
import { multipartPairSizes } from '../../../../packages/core/src/flows/uploadMethod.js';

const registry = defaultRegistry();
const BTC = registry.get('bitcoin-regtest');
const DOGE = registry.get('dogecoin-regtest');
const FROM = bitcoin.address.toBech32(Buffer.alloc(20, 5), 0, 'bcrt');
const ADDRESS = bitcoin.address.toBech32(Buffer.alloc(20, 6), 0, 'bcrt');
const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });

function rows(count = 17_000) {
    return Array.from({ length: count }, (_, index) => ({
        line: index + 2,
        address: ADDRESS,
        tick: index % 3 === 0 ? 'PEPE' : 'DANK',
        amount: String(index + 1),
    }));
}

function plainRows(input) {
    return input.map(({ address, tick, amount }) => ({ address, tick, amount }));
}

function rowsFromPlan(plan) {
    return plan.batches.flatMap((batch) => {
        const fields = batch.actionString.split('|');
        expect(fields.slice(0, 2)).toEqual(['SEND', '2']);
        const values = fields.slice(2);
        return Array.from({ length: batch.rowCount }, (_, index) => ({
            tick: values[index * 3],
            amount: values[index * 3 + 1],
            address: values[index * 3 + 2],
        }));
    });
}

function actionParams(input, batch) {
    return buildSendParams(input
        .slice(batch.firstRow, batch.firstRow + batch.rowCount)
        .map(({ address, tick, amount }) => ({ to: address, tick, amount })));
}

describe('large multi-send batch planning', () => {
    it('plans 17,000 rows into seventeen ordered BTC regtest envelope batches', () => {
        const input = rows();
        const plan = planBatches({
            rows: input,
            chain: BTC,
            from: FROM,
            capacity: sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true }),
        });

        expect(plan.chain).toBe('bitcoin-regtest');
        expect(plan.carrier).toBe('envelope');
        expect(plan.batches).toHaveLength(17);
        let firstRow = 0;
        for (const [index, batch] of plan.batches.entries()) {
            expect(batch).toMatchObject({ index, firstRow });
            firstRow += batch.rowCount;
        }
        expect(firstRow).toBe(input.length);
        expect(rowsFromPlan(plan)).toEqual(plainRows(input));
        expect(plan.batches.map((batch) => sdk.actions.createAction({
            action: 'SEND',
            params: actionParams(input, batch),
        }).actionString)).toEqual(plan.batches.map((batch) => batch.actionString));
    });

    it('keeps every DOGE batch at or below the 8 KB data-lane ceiling', () => {
        const input = rows();
        const capacity = sendBatchCapacity({ chain: DOGE, signerSupportsEnvelope: true });
        const plan = planBatches({ rows: input, chain: DOGE.id, from: FROM, capacity });

        expect(plan.carrier).toBe('data');
        expect(plan.batches.length).toBeGreaterThan(3);
        expect(plan.batches.every((batch) => (
            compiledPayloadByteLen(batch.actionString, null, null) <= capacity.maxBytes
        ))).toBe(true);
        expect(rowsFromPlan(plan)).toEqual(plainRows(input));
    });

    it('splits an 8,000-leg BTC envelope send into eight SENDs of 1,000 legs', () => {
        // The launch airdrop shape: one tick, one unit each, which fits all 8,000
        // legs in one envelope by bytes alone. The indexer refuses any SEND over
        // 1,000 legs, so bytes must never be the only limit.
        const input = Array.from({ length: 8_000 }, () => ({
            address: ADDRESS, tick: 'XCHAIN', amount: '1',
        }));
        const capacity = sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true });
        const plan = planBatches({ rows: input, chain: BTC, from: FROM, capacity });

        expect(plan.carrier).toBe('envelope');
        expect(plan.batches.map((batch) => batch.rowCount)).toEqual(Array(8).fill(1000));
        expect(plan.batches.map((batch) => batch.firstRow))
            .toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000]);
    });

    it('never places more than 1,000 legs in one SEND whatever the byte budget', () => {
        for (const carrier of ['envelope', 'data']) {
            const plan = planBatches({
                rows: rows(2_001),
                chain: BTC,
                from: FROM,
                capacity: { carrier, maxBytes: Number.MAX_SAFE_INTEGER },
            });

            expect(plan.batches.map((batch) => batch.rowCount)).toEqual([1000, 1000, 1]);
        }
    });

    it('produces stable job ids and action strings for the same ordered rows', () => {
        const input = rows(200);
        const capacity = sendBatchCapacity({ chain: DOGE, signerSupportsEnvelope: false });
        const first = planBatches({ rows: input, chain: DOGE, from: FROM, capacity });
        const second = planBatches({
            rows: input.map((row) => ({ ...row })), chain: DOGE.id, from: FROM, capacity,
        });

        expect(second.jobId).toMatch(/^[0-9a-f]{64}$/);
        expect(second.jobId).toBe(first.jobId);
        expect(second.batches.map((batch) => batch.actionString))
            .toEqual(first.batches.map((batch) => batch.actionString));
        expect(planBatches({ rows: [...input].reverse(), chain: DOGE, from: FROM, capacity }).jobId)
            .not.toBe(first.jobId);
        expect(planBatches({ rows: input, chain: BTC, from: FROM, capacity }).jobId)
            .not.toBe(first.jobId);
        expect(planBatches({ rows: input, chain: DOGE, from: `${FROM}x`, capacity }).jobId)
            .not.toBe(first.jobId);
    });

    it('matches the multipart upload quote for every envelope payload', () => {
        const input = rows();
        const plan = planBatches({
            rows: input,
            chain: BTC,
            from: FROM,
            capacity: sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true }),
        });
        const rate = 3;
        const quote = estimateJobFee(plan, rate);
        const payloadSizes = plan.batches.map((batch) => (
            compiledPayloadByteLen(batch.actionString, null, null)
        ));
        const lane = multipartQuoteLanes({ descriptor: BTC }).envelope;
        const multipart = quoteMultipartFile({
            parts: payloadSizes.map((byteLength) => ({ byteLength })),
            totalParts: payloadSizes.length,
        }, rate, lane, multipartPairSizes(BTC));
        const expectedOutputs = multipart.outputs.slice(1);
        const expectedBatchFees = expectedOutputs.map((output) => output - 2 * lane.outputFloor);
        const expectedFundingFee = Math.ceil(1.25 * rate * (192 + 34 * expectedOutputs.length));

        expect(quote.outputs).toEqual(expectedOutputs);
        expect(quote.batchFees).toEqual(expectedBatchFees);
        expect(quote.fundingTotal).toBe(expectedOutputs.reduce((sum, value) => sum + value, 0));
        expect(quote.fundingFee).toBe(expectedFundingFee);
        expect(quote.fee).toBe(expectedFundingFee
            + expectedBatchFees.reduce((sum, value) => sum + value, 0));
    });

    it('prices DOGE data batches and their funding transaction from hand-calculated vsizes', () => {
        const plan = planBatches({
            rows: rows(900),
            chain: DOGE,
            from: FROM,
            capacity: sendBatchCapacity({ chain: DOGE, signerSupportsEnvelope: false }),
        });
        const rate = 100;
        const quote = estimateJobFee(plan, rate);
        const sizes = multipartPairSizes(DOGE);
        const lane = multipartQuoteLanes({ descriptor: DOGE }).standard;
        const compiled = plan.batches.map((batch) => (
            compiledPayloadByteLen(batch.actionString, null, null)
        ));
        const pairVsizes = compiled.map((bytes) => sizes.standardPairBytes(bytes));
        const expectedBatchFees = pairVsizes.map((vsize) => (
            Math.max(Math.ceil(1.25 * rate * vsize), lane.outputFloor)
        ));
        const expectedOutputs = expectedBatchFees.map((fee, index) => (
            fee + (Math.ceil(compiled[index] / 476) + 1) * lane.outputFloor
        ));
        const fundingVsize = 192 + 34 * expectedOutputs.length;
        const fundingFee = Math.ceil(1.25 * rate * fundingVsize);

        expect(quote.batchFees).toEqual(expectedBatchFees);
        expect(quote.outputs).toEqual(expectedOutputs);
        expect(quote.fundingFee).toBe(fundingFee);
        expect(quote.fee).toBe(fundingFee
            + expectedBatchFees.reduce((sum, value) => sum + value, 0));
    });

    it('refuses an individual row that cannot fit', () => {
        expect(() => planBatches({
            rows: rows(1),
            chain: DOGE,
            from: FROM,
            capacity: { carrier: 'data', maxBytes: 1 },
        })).toThrow(/rows\[0\] does not fit/);
    });
});
