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
import { variadicActionBytes } from '../../../../packages/core/src/flows/variadicActionSize.js';
import {
    assertSignerCanRunJob,
    assertSignerCanSignCommit,
    batchNeedsChunkReveal,
} from '../../../../packages/core/src/flows/largeMultiSend/signerLane.js';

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
    it('plans 17,000 rows into ordered BTC regtest envelope batches', () => {
        const input = rows();
        const plan = planBatches({
            rows: input,
            chain: BTC,
            from: FROM,
            capacity: sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true }),
        });

        expect(plan.chain).toBe('bitcoin-regtest');
        expect(plan.carrier).toBe('envelope');
        expect(plan.batches.length).toBeGreaterThan(1);
        expect(plan.batches.length).toBeLessThan(17);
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

    it('packs the 16,343-recipient BTC launch send by relay-safe envelope size', () => {
        const input = Array.from({ length: 16_343 }, () => ({
            address: ADDRESS, tick: 'XCHAIN', amount: '1',
        }));
        const capacity = sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true });
        const plan = planBatches({ rows: input, chain: BTC, from: FROM, capacity });

        expect(plan.carrier).toBe('envelope');
        expect(plan.batches.length).toBeGreaterThan(1);
        expect(plan.batches.every((batch) => batch.rowCount > 1_000)).toBe(true);
        for (const [index, batch] of plan.batches.entries()) {
            expect(compiledPayloadByteLen(batch.actionString, null, null))
                .toBeLessThanOrEqual(capacity.maxBytes);
            if (index < plan.batches.length - 1) {
                const nextParams = actionParams(input, { ...batch, rowCount: batch.rowCount + 1 });
                expect(variadicActionBytes('SEND', nextParams)).toBeGreaterThan(capacity.maxBytes);
            }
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
        // Count only the reveal's change output as sure to come back from a batch.
        const expectedBatchFees = expectedOutputs.map((output) => output - lane.outputFloor);
        const expectedFundingFee = Math.ceil(
            1.25 * rate * (10 + 5 * 69 + 43 * expectedOutputs.length + 43),
        );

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
        const expectedPairFees = pairVsizes.map((vsize) => (
            Math.max(Math.ceil(1.25 * rate * vsize), lane.outputFloor)
        ));
        const expectedOutputs = expectedPairFees.map((fee, index) => (
            fee + (Math.ceil(compiled[index] / 476) + 1) * lane.outputFloor
        ));
        // Price a 180-byte input and 43-byte change slots, 50 bytes over the signed pair,
        // and floor the commit fee and the reveal fee one by one, as the encoder does.
        const expectedBatchFees = pairVsizes.map((vsize, index) => {
            const commit = 10 + 180 + 32 * Math.ceil((compiled[index] + 4) / 476) + 43;
            return Math.max(Math.ceil(1.25 * rate * commit), 100_000)
                + Math.max(Math.ceil(1.25 * rate * (vsize + 50 - commit)), 100_000);
        });
        const fundingVsize = 10 + 5 * 180 + 43 * expectedOutputs.length + 43;
        const fundingFee = Math.max(Math.ceil(1.25 * rate * fundingVsize), 100_000);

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

describe('large multi-send signer lane', () => {
    const LEDGER = { kind: 'ledger' };
    const SOFTWARE = { kind: 'software' };
    // A 75-byte action compiles to 76 bytes, the most OP_RETURN carries beside the magic.
    const FITS = { state: 'planned', actionString: 'a'.repeat(75) };
    const CHUNKED = { state: 'planned', actionString: 'a'.repeat(76) };
    const job = (...batches) => ({ carrier: 'data', batches });

    it('predicts a reveal exactly when the action leaves the OP_RETURN lane', () => {
        expect(batchNeedsChunkReveal(FITS)).toBe(false);
        expect(batchNeedsChunkReveal(CHUNKED)).toBe(true);
        expect(batchNeedsChunkReveal({ actionString: 'a'.repeat(76) })).toBe(true);
        expect(batchNeedsChunkReveal({ ...CHUNKED, state: 'confirmed' })).toBe(false);
        expect(batchNeedsChunkReveal({ state: 'broadcast', encoding: 'p2wsh' })).toBe(true);
        expect(batchNeedsChunkReveal({ state: 'signed', encoding: 'P2SH', revealTxHex: 'ab' })).toBe(false);
    });

    it('keeps a device signer on a job whose every batch fits OP_RETURN', () => {
        expect(() => assertSignerCanRunJob(LEDGER, job(FITS, { ...CHUNKED, state: 'confirmed' })))
            .not.toThrow();
        expect(() => assertSignerCanRunJob(SOFTWARE, job(FITS, CHUNKED))).not.toThrow();
        expect(() => assertSignerCanRunJob(SOFTWARE, { carrier: 'envelope', batches: [CHUNKED] }))
            .not.toThrow();
    });

    it.each([
        ['ledger', LEDGER, job(FITS, CHUNKED), 'data'],
        ['trezor', { kind: 'trezor' }, job({ state: 'broadcast', encoding: 'P2SH' }), 'data'],
        ['ledger', LEDGER, { carrier: 'envelope', batches: [FITS] }, 'envelope'],
    ])('refuses a %s signer that cannot finish the job', (kind, signer, planned, carrier) => {
        expect(() => assertSignerCanRunJob(signer, planned)).toThrow(expect.objectContaining({
            name: 'LargeMultiSendSignerCapabilityError',
            code: 'LARGE_MULTI_SEND_SIGNER_UNSUPPORTED',
            userFacing: true,
            carrier,
            signerKind: kind,
        }));
    });

    it('fails closed when the signer kind is missing or throws', () => {
        for (const signer of [{}, null, { get kind() { throw new Error('abstract'); } }]) {
            expect(() => assertSignerCanRunJob(signer, job(CHUNKED))).toThrow(/software wallet key/);
        }
    });

    it('checks a composed commit on its actual encoding', () => {
        expect(() => assertSignerCanSignCommit(LEDGER, 'OP_RETURN')).not.toThrow();
        expect(() => assertSignerCanSignCommit(SOFTWARE, 'P2SH')).not.toThrow();
        for (const encoding of ['P2SH', 'p2wsh']) {
            expect(() => assertSignerCanSignCommit(LEDGER, encoding))
                .toThrow(expect.objectContaining({ name: 'LargeMultiSendSignerCapabilityError' }));
        }
    });
});
