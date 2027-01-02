// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// What a Standard upload sets aside for a piece must pay that piece. An upload
// that falls short stops after the earlier pieces are paid, and Continue stops
// at the same piece, because the coin set aside for it is already on the chain.

import { sha256 } from '@noble/hashes/sha2';
import { concatBytes } from '@noble/hashes/utils';
import { describe, expect, it } from 'vitest';
import { compiledPayloadByteLen } from '../../../packages/core/src/flows/envelopeSelection.js';
import { composeGatedManifestBatch } from '../../../packages/core/src/flows/gatedMultipartBatch.js';
import {
    planMultipartFile,
    planMultipartFileBySize,
    quoteMultipartFile,
} from '../../../packages/core/src/flows/multipartFilePlan.js';
import { multipartQuoteLanes } from '../../../packages/core/src/flows/multipartQuoteLanes.js';
import { multipartPairSizes, uploadMethodSizes } from '../../../packages/core/src/flows/uploadMethod.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const CAPACITY = 8_114;
const HASH = 'ab'.repeat(32);
const RATES = {
    bitcoin: [1, 1.5, 2, 3, 4, 5, 6, 12, 100],
    litecoin: [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 50],
    dogecoin: [100, 500, 1_000, 2_000, 3_500, 5_000, 10_000],
};
// Either side of each 476-byte edge, where one more output is needed.
const LAST_PARTS = [2, 50, 391, 394, 395, 400, 476, 866, 872, 900, 4_000, 7_690, CAPACITY];

/** The commit's outputs, fee and smallest change, by the encoder's own rules. */
function commitNeeds({ payload, rate, floor, input }) {
    const chunks = [];
    for (let left = payload + 4; left > 0; left -= 476) chunks.push(Math.min(left, 476));
    const spend = chunks.map((size) => {
        const redeem = size + (size < 76 ? 1 : size < 256 ? 2 : 3) + 26;
        const script = 73 + 34 + redeem + (redeem < 76 ? 1 : redeem < 256 ? 2 : 3);
        return 40 + (script < 253 ? 1 : 3) + script + 8;
    });
    const legs = spend.reduce((sum, size) => sum + Math.max(Math.ceil(rate * (size + 29)), floor), 0);
    const reveal = Math.ceil(rate * (29 + spend.reduce((sum, size) => sum + size, 0) + 43));
    return Math.max(legs, reveal) + floor + Math.ceil(rate * (10 + input + 32 * chunks.length + 43)) + floor;
}

function planOf(totalParts, last, title = '') {
    return {
        totalParts,
        parts: Array.from({ length: totalParts }, (_, partIndex) => ({
            partIndex, byteLength: partIndex < totalParts - 1 ? CAPACITY : last,
        })),
        manifestParams: {
            fileHash: HASH, totalParts, totalBytes: CAPACITY * (totalParts - 1) + last,
            name: 'photo.png', type: 'image/png', title, memo: '',
        },
    };
}

const manifestText = ({ fileHash, totalParts, totalBytes, name, type, title }) => (
    `FILE|1|${fileHash}|${totalParts}|${totalBytes}|${name}|${type}|${title}`
);

describe.each(Object.keys(RATES))('what a %s Standard upload sets aside', (coin) => {
    const descriptor = defaultRegistry().get(`${coin}-mainnet`);
    const lane = multipartQuoteLanes({ descriptor }).standard;
    const input = coin === 'dogecoin' ? 180 : 68;
    const sizes = multipartPairSizes(descriptor);

    it.each(RATES[coin])('pays every piece at rate %s, for 2 to 12 parts', (rate) => {
        const short = [];
        for (let parts = 2; parts <= 12; parts += 1) {
            for (const last of LAST_PARTS) {
                for (const title of ['', 't'.repeat(370), 't'.repeat(1_500)]) {
                    const plan = planOf(parts, last, title);
                    const { outputs } = quoteMultipartFile(plan, rate, lane, sizes);
                    const payloads = [
                        compiledPayloadByteLen(manifestText(plan.manifestParams), null),
                        ...plan.parts.map(({ byteLength, partIndex }) => (
                            compiledPayloadByteLen(`FILE|2|${HASH}|${partIndex}`, { byteLength }))),
                    ];
                    payloads.forEach((payload, slot) => {
                        const needed = commitNeeds({ payload, rate, floor: lane.outputFloor, input });
                        if (outputs[slot] < needed) short.push({ parts, last, title: title.length, slot, by: needed - outputs[slot] });
                    });
                }
            }
        }
        expect(short).toEqual([]);
    });

    it('never holds more than the fee margin and one output above the need', () => {
        for (const rate of RATES[coin]) {
            const plan = planOf(3, 4_000);
            const { outputs } = quoteMultipartFile(plan, rate, lane, sizes);
            const payload = compiledPayloadByteLen(manifestText(plan.manifestParams), null);
            const needed = commitNeeds({ payload, rate, floor: lane.outputFloor, input });
            expect(outputs[0] - needed).toBeLessThanOrEqual(lane.outputFloor + Math.ceil(0.25 * rate * 700));
        }
    });
});

describe('the quote the forms show', () => {
    const descriptor = defaultRegistry().get('litecoin-mainnet');
    const lane = multipartQuoteLanes({ descriptor }).standard;
    const formSizes = {
        envelopePairVbytes: (bytes) => uploadMethodSizes({ compiledBytes: bytes, descriptor }).taproot,
        standardPairBytes: (bytes) => uploadMethodSizes({ compiledBytes: bytes, descriptor }).standard,
    };

    it('is the one the upload funds', () => {
        const plan = planOf(3, 400);
        expect(quoteMultipartFile(plan, 2, lane, formSizes))
            .toEqual(quoteMultipartFile(plan, 2, lane, multipartPairSizes(descriptor)));
    });

    it('prices the manifest of a file known only by its size', () => {
        const meta = { name: 'photo.png', type: 'image/png', title: 'Photo', memo: 'm'.repeat(250) };
        const bySize = planMultipartFileBySize(20_000, meta, { carrier: 'standard' });
        const exact = { ...bySize, manifestParams: { ...bySize.manifestParams, fileHash: HASH } };
        expect(quoteMultipartFile(bySize, 2, lane, formSizes)).toEqual(quoteMultipartFile(exact, 2, lane, formSizes));
        const bare = planMultipartFileBySize(20_000, {}, { carrier: 'standard' });
        expect(quoteMultipartFile(bySize, 20, lane, formSizes).outputs[0])
            .toBeGreaterThan(quoteMultipartFile(bare, 20, lane, formSizes).outputs[0]);
    });
});

describe('a gated manifest', () => {
    it('is priced with the key message it carries', async () => {
        const descriptor = defaultRegistry().get('litecoin-mainnet');
        const lane = multipartQuoteLanes({ descriptor }).standard;
        const priced = [];
        const sizes = { ...multipartPairSizes(descriptor), standardPairBytes: (bytes) => { priced.push(bytes); return bytes; } };
        // Bytes that do not compress, so the file stays in several parts.
        const noise = concatBytes(...Array.from({ length: 625 }, (_, i) => sha256(Uint8Array.of(i % 256, i >> 8))));
        const plan = await planMultipartFile(
            noise,
            { name: 'photo.png', type: 'image/png', title: 'Photo', memo: 'hi' },
            { carrier: 'standard', gate: { key: new Uint8Array(32).fill(3), ticker: 'DANK', minAmount: '5' } },
        );
        quoteMultipartFile(plan, 2, lane, sizes);
        const { params } = composeGatedManifestBatch({
            manifest: plan.manifestParams, keyHandoffCiphertext: 'e'.repeat(190), coin: 'LTC', sourceAddress: `ltc1q${'a'.repeat(38)}`,
        });
        const published = compiledPayloadByteLen(`BATCH|0|${params.COMMAND}`, null);
        expect(priced[0]).toBeGreaterThanOrEqual(published);
        expect(priced[0] - published).toBeLessThanOrEqual(25);
    });
});
