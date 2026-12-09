// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { defaultRegistry } from '../../registry/index.js';
import { compiledPayloadByteLen } from '../envelopeSelection.js';
import { quoteMultipartFile } from '../multipartFilePlan.js';
import { multipartQuoteLanes } from '../multipartQuoteLanes.js';
import { legsThatFit } from '../sendBatchCapacity.js';
import { buildSendParams } from '../sendLegs.js';
import { multipartPairSizes } from '../uploadMethod.js';
import { variadicActionString } from '../variadicActionSize.js';

const textEncoder = new TextEncoder();
const FUNDING_TX_BASE_VBYTES = 192;
const FUNDING_OUTPUT_VBYTES = 34;
const STANDARD_CHUNK_BYTES = 476;
const FEE_MARGIN = 1.25;

export const MAX_RECIPIENTS_PER_BLOCK = 8_000;

function chainIdOf(chain) {
    if (typeof chain === 'string') return chain.trim();
    return typeof chain?.id === 'string' ? chain.id.trim() : '';
}

function rowLeg(row, index) {
    const address = String(row?.address ?? row?.to ?? '').trim();
    const tick = String(row?.tick ?? '').trim();
    const amount = String(row?.amount ?? '').trim();
    if (!address || !tick || !amount) {
        throw new TypeError(`planBatches: rows[${index}] must have address, tick and amount`);
    }
    return { to: address, tick, amount };
}

function canonicalJobInput(rows, chain, from) {
    const lines = rows.map((row) => `${row.to},${row.tick},${row.amount}`).join('\n');
    return `${chain}\n${from}\n${lines}`;
}

/**
 * Pack a validated send list into deterministic SEND actions.
 *
 * @param {object} args
 * @param {Array<{address?: string, to?: string, tick: string, amount: string}>} args.rows
 * @param {string|{id: string}} args.chain
 * @param {string} args.from
 * @param {{carrier: 'envelope'|'data', maxBytes: number}} args.capacity
 * @returns {{jobId: string, chain: string, from: string, carrier: string,
 *   batches: Array<{index: number, firstRow: number, rowCount: number, actionString: string}>}}
 */
export function planBatches({ rows, chain, from, capacity } = {}) {
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new TypeError('planBatches: rows must be a non-empty array');
    }
    const chainId = chainIdOf(chain);
    if (!chainId) throw new TypeError('planBatches: chain id is required');
    const sender = String(from ?? '').trim();
    if (!sender) throw new TypeError('planBatches: from is required');
    if (!['envelope', 'data'].includes(capacity?.carrier)
        || !Number.isSafeInteger(capacity?.maxBytes)
        || capacity.maxBytes <= 0) {
        throw new TypeError('planBatches: capacity must have a carrier and positive maxBytes');
    }

    const legs = rows.map(rowLeg);
    const batches = [];
    for (let firstRow = 0; firstRow < legs.length;) {
        const candidates = legs.slice(firstRow, firstRow + MAX_RECIPIENTS_PER_BLOCK);
        const rowCount = legsThatFit(candidates, capacity);
        if (rowCount === 0) {
            throw new RangeError(`planBatches: rows[${firstRow}] does not fit capacity.maxBytes`);
        }
        const params = buildSendParams(legs.slice(firstRow, firstRow + rowCount));
        batches.push({
            index: batches.length,
            firstRow,
            rowCount,
            actionString: variadicActionString('SEND', params),
        });
        firstRow += rowCount;
    }

    return {
        jobId: bytesToHex(sha256(textEncoder.encode(canonicalJobInput(legs, chainId, sender)))),
        chain: chainId,
        from: sender,
        carrier: capacity.carrier,
        batches,
    };
}

function floorCount(compiledBytes, lane) {
    if (lane.type === 'standard') return Math.ceil(compiledBytes / STANDARD_CHUNK_BYTES) + 1;
    return 2 + (lane.revealPad ? 1 : 0);
}

function quoteBatches(plan, rate, descriptor) {
    const sizes = multipartPairSizes(descriptor);
    const lanes = multipartQuoteLanes({ descriptor });
    const lane = plan.carrier === 'envelope' ? lanes.envelope : lanes.standard;
    const compiledBytes = plan.batches.map(({ actionString }) => (
        compiledPayloadByteLen(actionString, null, null)
    ));
    const multipart = quoteMultipartFile({
        parts: compiledBytes.map((byteLength) => ({ byteLength })),
        totalParts: compiledBytes.length,
    }, rate, lane, sizes);
    const outputs = multipart.outputs.slice(1);
    const batchFees = outputs.map((output, index) => (
        output - floorCount(compiledBytes[index], lane) * lane.outputFloor
    ));
    return { outputs, batchFees };
}

/**
 * Estimate carrier fees and the fan-out funding transaction for a plan.
 *
 * @param {ReturnType<typeof planBatches>} plan
 * @param {number} feeRate smallest units per vbyte, or per raw byte on Dogecoin
 * @returns {{parts: number, transactions: number, outputs: number[], fundingTotal: number,
 *   fee: number, fundingFee: number, batchFees: number[]}}
 */
export function estimateJobFee(plan, feeRate) {
    if (!plan || !Array.isArray(plan.batches) || plan.batches.length === 0) {
        throw new TypeError('estimateJobFee: plan.batches must be a non-empty array');
    }
    if (!['envelope', 'data'].includes(plan.carrier)) {
        throw new TypeError('estimateJobFee: plan.carrier must be envelope or data');
    }
    const rate = Number(feeRate);
    if (!Number.isFinite(rate) || rate <= 0) {
        throw new TypeError('estimateJobFee: feeRate must be positive');
    }
    const descriptor = defaultRegistry().get(chainIdOf(plan.chain));
    if (!descriptor) throw new TypeError('estimateJobFee: plan.chain is not registered');

    const { outputs, batchFees } = quoteBatches(plan, rate, descriptor);
    const fundingTotal = outputs.reduce((sum, value) => sum + value, 0);
    const fundingVbytes = FUNDING_TX_BASE_VBYTES + FUNDING_OUTPUT_VBYTES * outputs.length;
    const fundingFee = Math.ceil(FEE_MARGIN * rate * fundingVbytes);
    return {
        parts: outputs.length,
        transactions: 1 + 2 * outputs.length,
        outputs,
        fundingTotal,
        fee: batchFees.reduce((sum, value) => sum + value, fundingFee),
        fundingFee,
        batchFees,
    };
}
