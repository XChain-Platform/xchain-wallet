// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment node

// One sum in four places, over chain, kind of address, size, content and rate.
// The fourth is the publisher itself: what it asks the encoder to fund, wave by
// wave, before any signing.

import { beforeAll, describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { displayRateToSettingsCustom } from '../../../packages/core/src/flows/feeEstimate.js';
import { bytesPartSource } from '../../../packages/core/src/flows/filePartSource.js';
import { piecePayloadBytes, planMultipartFile } from '../../../packages/core/src/flows/multipartFilePlan.js';
import { multipartMethodSummaries } from '../../../packages/core/src/flows/multipartMethodOptions.js';
import { previewMultipartQuotes } from '../../../packages/core/src/flows/multipartQuotePreview.js';
import { multipartQuoteLanes } from '../../../packages/core/src/flows/multipartQuoteLanes.js';
import { planMultipartStream } from '../../../packages/core/src/flows/multipartStreamPlan.js';
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';
import { multipartUploadNeed, singleUploadNeed } from '../../../packages/core/src/flows/uploadFunds.js';
import {
    estimateUploadMethodFees, gatedFileCompiledBytes, multipartPairSizes, pairSizesForSource, publicFileCompiledBytes,
} from '../../../packages/core/src/flows/uploadMethod.js';
import { estimateForSize } from '../../../packages/core/src/flows/uploadNetworkFee.js';

const registry = defaultRegistry();
const KEY = `02${'11'.repeat(32)}`;
const ADDRESSES = {
    bitcoin: { segwit: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', base58: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT' },
    litecoin: { segwit: 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9', base58: 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9' },
    dogecoin: { base58: 'DBXu2kgc3xtvCUWFcxFE3r9hEYgmuaaCyD' },
};
const META = { name: 'a.bin', type: 'application/octet-stream', title: '', memo: '' };
const SIZES = [200, 30_000, 390_000, 900_000, 5_000_000];
const files = new Map();
const gateOf = (gated) => (gated ? { ticker: 'PASS', minAmount: '', key: new Uint8Array(32).fill(7), iv: new Uint8Array(12) } : null);

beforeAll(() => {
    let x = 123456789;
    const all = Uint8Array.from({ length: 5_000_000 }, () => {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        return x & 0xff;
    });
    for (const size of SIZES) files.set(size, all.subarray(0, size));
});

// Compressing, encrypting and hashing a file takes no chain, address or rate, so
// the real planners run once per distinct input. The key is every argument the
// caller passed: a caller that asks for something else gets a plan of its own.
const plans = new WeakMap();
function planOnce(bytes, args, plan) {
    if (!plans.has(bytes)) plans.set(bytes, new Map());
    const known = plans.get(bytes);
    const key = JSON.stringify(args);
    if (!known.has(key)) {
        known.set(key, plan().then((made) => {
            for (const shared of [made.parts, made.manifestParams, made]) Object.freeze(shared);
            return made;
        }));
    }
    return known.get(key);
}
const planFile = (bytes, meta, options) => planOnce(bytes, ['file', meta, options], () => planMultipartFile(bytes, meta, options));
const planStreamOf = (bytes) => (source, meta, options) => planOnce(
    bytes, ['stream', source.size, source.name, source.type, meta, options], () => planMultipartStream(source, meta, options),
);

const stop = new Error('captured before any signing');

// What the publisher saves and then asks the encoder for.
async function publisherAsks({ chainId, address, bytes, gate, rate, descriptor, lane, resumed = null }) {
    let record = null;
    let asked = null;
    await expect(publishMultipartFile({
        vault: { pendingFileUploads: { put: async (saved) => { record ??= saved; }, get: async () => resumed } },
        ...(resumed ? { resumeId: resumed.id } : {}),
        walletId: 'w', chainId, chainRegistry: registry,
        from: { address, publicKey: KEY, source: 'hd', derivationPath: "m/44'/0'/0'/0/0" },
        bytes, meta: META, gate,
        // Only an encrypted file is planned from its bytes; naming that planner for a plain one would change its path.
        ...(gate ? { planMultipartFile: planFile } : { planMultipartStream: planStreamOf(bytes) }),
        signer: { kind: 'software', signPsbt: async () => { throw new Error('unexpected signing'); } },
        sdkRegistry: { get: () => ({
            encoder: { createTx: async (opts) => { asked = opts; throw stop; } },
            gatedFile: { serializeKeyPayload: (keys) => Buffer.concat([Buffer.from([1]), ...keys]) },
            messaging: { eciesEncryptBytes: () => ({ ciphertext: 'aa'.repeat(114) }) },
            actions: { createAction: ({ action, params }) => ({ actionString: [action, ...Object.values(params)].join('|') }) },
        }) },
        lane, buildMode: 'one_call', rate, sizes: multipartPairSizes(descriptor),
    })).rejects.toBe(stop);
    return { record, asked };
}

const rows = [];
for (const [chain, kinds] of Object.entries(ADDRESSES)) {
    for (const kind of Object.keys(kinds)) for (const rate of [1, 2.5, 6]) rows.push([chain, kind, rate]);
}

// Each plan of the largest file is a test of its own, so no sum below waits for more than one.
describe.each(['standard', 'envelope'])('the largest file planned, lane %s', (carrier) => {
    const size = SIZES.at(-1);
    it.each([['plain', false], ['encrypted', true]])('%s, from its bytes', async (_content, gated) => {
        const plan = await planFile(files.get(size), META, { carrier, gate: gateOf(gated) });
        expect(plan.parts.reduce((sum, { bytes }) => sum + bytes.length, 0)).toBe(plan.totalBytes);
        expect(plan.totalBytes).toBeGreaterThanOrEqual(size);
    });

    it('plain, as a stream', async () => {
        const bytes = files.get(size);
        const plan = await planStreamOf(bytes)(bytesPartSource(bytes), META, { carrier });
        expect(plan.parts.reduce((sum, { byteLength }) => sum + byteLength, 0)).toBe(plan.totalBytes);
        expect(plan.totalBytes).toBe(size);
    });
});

describe.each(['standard', 'taproot'])('one sum, method %s', (method) => {
    it.each(rows.filter(([chain]) => method === 'standard' || chain !== 'dogecoin'))('%s, %s address, rate %d', async (chain, kind, typed) => {
        const chainId = `${chain}-mainnet`;
        const descriptor = registry.get(chainId);
        const address = ADDRESSES[chain][kind];
        const source = { address };
        // Dogecoin rates are typed in DOGE per kB.
        const unit = chain === 'dogecoin' ? 'DOGE/kB' : 'sat/vB';
        const perByte = chain === 'dogecoin' ? typed * 1e5 : typed;
        const feeEstimate = { unit, rateValue: typed };
        const lane = method === 'taproot' ? 'envelope' : 'standard';
        let checked = 0;
        for (const size of SIZES) {
            for (const gated of [false, true]) {
                const bytes = files.get(size);
                const gate = gateOf(gated);
                const compiledBytes = gated
                    ? gatedFileCompiledBytes({ ...META, gateTicker: 'PASS', coin: 'BTC', address, gateMinAmount: null }, size)
                    : publicFileCompiledBytes(META, size);
                const single = estimateUploadMethodFees({ compiledBytes, descriptor, feeEstimate, source })[method];
                const where = `${size} bytes, ${gated ? 'encrypted' : 'plain'}`;
                if (single) {
                    // One upload: the form and the review show one fee, and the box adds the parked coins to it.
                    const sums = singleUploadNeed({ method, descriptor, source, perByte, compiledBytes });
                    expect(estimateForSize(feeEstimate, unit, single.vbytes).sats, where).toBe(single.sats);
                    expect(sums.fee, where).toBe(single.sats);
                    checked += 1;
                    continue;
                }
                const plan = await planFile(bytes, META, { carrier: lane, gate });
                if (plan.totalParts < 2) continue;
                // A public file over one transaction is held by reference and priced from its sizes.
                const held = gated ? { bytes } : { bytes: null, size, stored: plan.totalBytes };
                const { quotes } = await previewMultipartQuotes({
                    ...held, meta: META, gate, rate: perByte, methods: [method],
                    lanes: multipartQuoteLanes({ descriptor }), sizes: multipartPairSizes(descriptor), descriptor, source,
                    planner: planFile,
                });
                const review = multipartMethodSummaries({ taproot: null, standard: null, ...quotes })[method].fee;
                const line = estimateForSize(feeEstimate, unit, review / perByte, { perByte, fee: review, extraVbytes: 0 }).sats;
                const box = multipartUploadNeed({
                    method, descriptor, source, perByte, pricedBytes: plan.totalBytes, meta: META, gate, compression: plan.compression,
                });
                expect(line, where).toBe(review);
                expect(box.need, where).toBe(review);

                const { record, asked } = await publisherAsks({ chainId, address, bytes, gate, rate: perByte, descriptor, lane });
                const coins = ({ customOutputs }) => customOutputs.reduce((sum, { value }) => sum + value, 0);
                const firstWave = coins(asked);
                // All waves of the largest file are walked once per chain and address, at one rate.
                if (size < 5_000_000 || (typed === 6 && !gated)) {
                    const sizes = pairSizesForSource(multipartPairSizes(descriptor), source, descriptor);
                    const pairBytes = method === 'taproot' ? sizes.envelopePairVbytes : sizes.standardPairBytes;
                    const [manifest, ...parts] = piecePayloadBytes(plan);
                    const sent = [...parts, manifest];
                    const spentOn = (wave) => sent.slice(wave * 100, (wave + 1) * 100).reduce((sum, bytesIn) => sum + perByte * pairBytes(bytesIn), 0);
                    let pieces = firstWave;
                    let spent = spentOn(0);
                    for (let wave = 1; wave * 100 <= record.totalParts; wave += 1) {
                        const resumed = { ...record, wavesDone: wave, wave: null };
                        const ask = coins((await publisherAsks({ chainId, address, bytes, gate, rate: perByte, descriptor, lane, resumed })).asked);
                        // What earlier waves paid in fees is gone when this one asks.
                        expect(box.minimum, `${where}, wave ${wave}`).toBeGreaterThan(Math.floor(spent + ask));
                        pieces += ask;
                        spent += spentOn(wave);
                    }
                    // The shown sum is what the publisher sets aside and the transactions that do it.
                    expect(pieces + quotes[method].fundingFee, where).toBe(review);
                }
                expect(asked.feePerKb, where).toBe(displayRateToSettingsCustom(unit, typed));
                // The box cannot stay away while the first wave is not covered.
                expect(box.minimum, where).toBeGreaterThan(firstWave);
                expect(box.minimum, where).toBeLessThanOrEqual(box.need);
                checked += 1;
            }
        }
        expect(checked).toBeGreaterThanOrEqual(6);
    }, 60_000);
});
