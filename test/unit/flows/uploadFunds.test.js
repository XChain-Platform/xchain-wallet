// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    largestCoveredFile, multipartUploadNeed, singleUploadNeed,
} from '../../../packages/core/src/flows/uploadFunds.js';
import { multipartPairSizes, publicFileCompiledBytes, uploadMethodSizes } from '../../../packages/core/src/flows/uploadMethod.js';
import { multipartQuoteLanes } from '../../../packages/core/src/flows/multipartQuoteLanes.js';
import { planMultipartFile, planMultipartFileBySize, quoteMultipartFile } from '../../../packages/core/src/flows/multipartFilePlan.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const registry = defaultRegistry();
const descriptor = (coin) => registry.get(`${coin}-regtest`);
const compiled = (size) => publicFileCompiledBytes({ name: 'art.bin', type: 'application/octet-stream' }, size);

// What xchain-encoder answered as required for one coin and bytes deflate
// cannot shrink: [coin, method, file bytes, rate per byte, required].
const ENCODER_REQUIRED = [
    ['bitcoin', 'taproot', 200, 1, 894],
    ['bitcoin', 'taproot', 2000, 20, 16566],
    ['bitcoin', 'taproot', 300000, 150, 11360346],
    ['bitcoin', 'standard', 200, 1, 1246],
    ['bitcoin', 'standard', 7000, 20, 219146],
    ['litecoin', 'standard', 200, 1, 11074],
    ['litecoin', 'standard', 2000, 3, 33606],
    ['litecoin', 'standard', 7000, 150, 1644960],
    ['dogecoin', 'standard', 200, 1000, 2265000],
    ['dogecoin', 'standard', 7000, 100000, 1105100000],
];

describe('singleUploadNeed', () => {
    it.each(ENCODER_REQUIRED)('%s %s, %i bytes at %i: never above what the encoder requires, and close', (coin, method, size, perByte, required) => {
        const sums = singleUploadNeed({ method, descriptor: descriptor(coin), perByte, compiledBytes: compiled(size) });
        expect(sums.need).toBeLessThanOrEqual(required);
        expect(sums.need).toBeGreaterThan(required * 0.93);
        expect(sums.minimum).toBe(sums.need);
    });

    it('judges by the compressed size but names the sum of the fee line', () => {
        const args = { method: 'taproot', descriptor: descriptor('bitcoin'), perByte: 10 };
        const plain = singleUploadNeed({ ...args, compiledBytes: compiled(20_000) });
        const packed = singleUploadNeed({ ...args, compiledBytes: compiled(20_000), leastCompiledBytes: compiled(2_000) });
        expect(packed.need).toBe(plain.need);
        expect(packed.minimum).toBe(singleUploadNeed({ ...args, compiledBytes: compiled(2_000) }).need);
    });

    it('never falls as the file grows', () => {
        for (const [coin, method, top] of [['bitcoin', 'taproot', 9000], ['bitcoin', 'standard', 7500], ['dogecoin', 'standard', 7500]]) {
            for (const perByte of [1, 40]) {
                let last = 0;
                for (let size = 1; size < top; size += 7) {
                    const { need } = singleUploadNeed({ method, descriptor: descriptor(coin), perByte, compiledBytes: compiled(size) });
                    expect(need).toBeGreaterThanOrEqual(last);
                    last = need;
                }
            }
        }
    });

    it('adds the LINK an artwork still needs, paid in part by the returned coins', () => {
        const args = { method: 'taproot', descriptor: descriptor('bitcoin'), perByte: 50, compiledBytes: compiled(2000) };
        const alone = singleUploadNeed(args).need;
        const linked = singleUploadNeed({ ...args, extraVbytes: 180 }).need;
        expect(linked - alone).toBeGreaterThan(5000);
        expect(linked - alone).toBeLessThan(50 * 190);
    });

    it('keeps the fee and what it names together at every rate', () => {
        for (const coin of ['bitcoin', 'litecoin', 'dogecoin']) {
            for (const perByte of [1, 6.5, 150]) {
                for (const extraVbytes of [0, 170]) {
                    const args = { method: 'standard', descriptor: descriptor(coin), perByte, compiledBytes: compiled(3000) };
                    const sums = singleUploadNeed({ ...args, extraVbytes });
                    const { standard } = uploadMethodSizes({ compiledBytes: compiled(3000), descriptor: descriptor(coin) });
                    expect(sums.fee).toBe(Math.ceil(perByte * (standard + extraVbytes)));
                    expect(sums.need).toBeGreaterThanOrEqual(sums.fee);
                }
            }
        }
    });

    it('prices the input of the address that pays', () => {
        const args = { method: 'standard', descriptor: descriptor('bitcoin'), perByte: 5, compiledBytes: compiled(3000) };
        const { need } = singleUploadNeed(args);
        expect(singleUploadNeed({ ...args, source: { address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT' } }).need - need).toBe(112 * 5);
        expect(singleUploadNeed({ ...args, source: { address: '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', addressType: 'p2sh-p2wpkh' } }).need - need).toBe(23 * 5);
    });

    it('answers nothing without a rate or over the method\'s ceiling', () => {
        const args = { method: 'standard', descriptor: descriptor('bitcoin'), perByte: 5 };
        expect(singleUploadNeed({ ...args, perByte: null, compiledBytes: 100 })).toBeNull();
        expect(singleUploadNeed({ ...args, compiledBytes: 50_000 })).toBeNull();
    });
});

describe('multipartUploadNeed', () => {
    it('is the form\'s own quote plus the transaction that funds it', async () => {
        const bytes = new Uint8Array(30_000);
        let x = 7;
        for (let i = 0; i < bytes.length; i += 1) { x = (x * 1103515245 + 12345) % 2147483648; bytes[i] = x >> 16; }
        const coin = descriptor('bitcoin');
        const meta = { name: 'a', type: 'b' };
        const plan = await planMultipartFile(bytes, meta, { carrier: 'standard' });
        const quote = quoteMultipartFile(plan, 3, multipartQuoteLanes({ descriptor: coin }).standard, multipartPairSizes(coin));
        const sums = multipartUploadNeed({
            method: 'standard', descriptor: coin, perByte: 3, pricedBytes: plan.totalBytes, meta, compression: plan.compression,
        });
        expect(sums.need).toBeGreaterThan(quote.fundingTotal + 3 * 31 * quote.outputs.length);
        expect(sums.need).toBeLessThan(quote.fundingTotal + 3 * (34 * quote.outputs.length + 200));
        expect(sums.minimum).toBe(sums.need);
        expect(sums.fee).toBe(quote.fee);
    });

    it.each([
        ['a long name, title and memo', null],
        ['a gated file', { ticker: 'DANK', minAmount: '5', key: new Uint8Array(32) }],
    ])('counts the manifest of %s as the form does', async (_what, gate) => {
        const bytes = new Uint8Array(30_000);
        let x = 7;
        for (let i = 0; i < bytes.length; i += 1) { x = (x * 1103515245 + 12345) % 2147483648; bytes[i] = x >> 16; }
        const meta = { name: 'n'.repeat(240), type: 'image/png', title: 't'.repeat(200), memo: 'm'.repeat(300) };
        for (const [chain, perByte] of [['bitcoin', 3], ['litecoin', 2.5], ['dogecoin', 1000]]) {
            const coin = descriptor(chain);
            const plan = await planMultipartFile(bytes, meta, { carrier: 'standard', gate });
            const quote = quoteMultipartFile(plan, perByte, multipartQuoteLanes({ descriptor: coin }).standard, multipartPairSizes(coin));
            const args = {
                method: 'standard', descriptor: coin, perByte, pricedBytes: plan.totalBytes, compression: plan.compression, meta, gate,
            };
            const sums = multipartUploadNeed(args);
            expect(sums.fee).toBe(quote.fee);
            expect(sums.need).toBeGreaterThan(quote.fundingTotal);
            expect(sums.fee).toBeGreaterThan(multipartUploadNeed({ ...args, meta: {} }).fee);
        }
    });

    it('names at least the fee when a dear LINK follows the parts', () => {
        const args = { method: 'standard', descriptor: descriptor('bitcoin'), perByte: 400, pricedBytes: 30_000 };
        const linked = multipartUploadNeed({ ...args, extraVbytes: 170 });
        expect(linked.fee - multipartUploadNeed(args).fee).toBe(400 * 170);
        expect(linked.need).toBeGreaterThanOrEqual(linked.fee);
    });

    it('asks a many-wave upload for its dearest moment, not for all waves at once', () => {
        for (const [coin, perByte, size] of [['litecoin', 1, 900_000], ['bitcoin', 3, 2_000_000], ['dogecoin', 1000, 5_000_000]]) {
            const args = { method: 'standard', descriptor: descriptor(coin), perByte, pricedBytes: size };
            const plan = planMultipartFileBySize(size, {}, { carrier: 'standard' });
            const quote = quoteMultipartFile(plan, perByte, multipartQuoteLanes({ descriptor: args.descriptor }).standard, multipartPairSizes(args.descriptor));
            const sums = multipartUploadNeed(args);
            // The publisher funds the first hundred parts in one go; the manifest, first here, goes last.
            expect(sums.minimum).toBeGreaterThan(quote.outputs.slice(1, 101).reduce((sum, value) => sum + value, 0));
            expect(sums.minimum).toBeGreaterThan(quote.fee / 1.25);
            expect(sums.minimum).toBeLessThan(sums.need);
        }
    });

    it('prices the larger input of a base58 address once for every piece and for the funding', () => {
        const args = { method: 'standard', descriptor: descriptor('bitcoin'), perByte: 4, pricedBytes: 30_000 };
        const segwit = multipartUploadNeed({ ...args, source: { address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4' } });
        const old = multipartUploadNeed({ ...args, source: { address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT' } });
        expect(segwit).toEqual(multipartUploadNeed(args));
        // Four parts and the manifest at the quote's margin, and one funding transaction.
        expect(old.need - segwit.need).toBe(5 * 112 * 4 * 1.25 + 112 * 4);
        const doge = { ...args, descriptor: descriptor('dogecoin'), perByte: 1000 };
        expect(multipartUploadNeed({ ...doge, source: { address: 'DBXu2kgc3xtvCUWFcxFE3r9hEYgmuaaCyD' } })).toEqual(multipartUploadNeed(doge));
    });

    it('still asks for one part and the manifest when compression leaves that little', () => {
        const args = { method: 'standard', descriptor: descriptor('bitcoin'), perByte: 3, pricedBytes: 30_000 };
        const sums = multipartUploadNeed({ ...args, leastBytes: 500 });
        expect(sums.need).toBe(multipartUploadNeed(args).need);
        expect(sums.minimum).toBeGreaterThan(0);
        expect(sums.minimum).toBeLessThan(sums.need / 2);
    });
});

describe('largestCoveredFile', () => {
    const needFor = (inputs) => (size) => singleUploadNeed({
        method: 'taproot', descriptor: descriptor('bitcoin'), perByte: 10, compiledBytes: compiled(size), inputs,
    })?.need ?? null;

    it('finds the last size that fits and the next one that does not', () => {
        const balance = 20_000;
        const size = largestCoveredFile({ balance, below: 380_000, needFor: needFor(1) });
        expect(needFor(1)(size)).toBeLessThanOrEqual(balance);
        expect(needFor(1)(size + 1)).toBeGreaterThan(balance);
        expect(largestCoveredFile({ balance, below: 380_000, needFor: needFor(12) })).toBeLessThan(size);
    });

    it('is null when nothing fits, and when the method ends before the balance does', () => {
        expect(largestCoveredFile({ balance: 100, below: 5000, needFor: needFor(1) })).toBeNull();
        expect(largestCoveredFile({ balance: 1e12, below: 5_000_000, needFor: needFor(1) })).toBeNull();
    });
});

describe('largestCoveredFile at the size one upload can carry', () => {
    // One upload carries 8,000 bytes here; a larger file goes up in parts.
    const needFor = (bytes) => (bytes > 8_000 ? null : 1_000 + bytes);

    it('names no size when the balance covers all one upload can carry', () => {
        expect(largestCoveredFile({ balance: 50_000, below: 60_000, needFor })).toBeNull();
        expect(largestCoveredFile({ balance: 9_000, below: 8_001, needFor })).toBeNull();
    });

    it('names the size when the balance runs out first', () => {
        expect(largestCoveredFile({ balance: 5_000, below: 60_000, needFor })).toBe(4_000);
        expect(largestCoveredFile({ balance: 5_000, below: 4_001, needFor })).toBe(4_000);
    });
});
