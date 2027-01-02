// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A Litecoin file in several parts, sent with the Standard method at the fee
// rate saved in Settings or typed under Custom. The encoder here refuses a
// piece whose coin is too small, by the real encoder's own sums, so the upload
// ends only when its last piece, the manifest, was paid for as well.

import { sha256 } from '@noble/hashes/sha2';
import { concatBytes } from '@noble/hashes/utils';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('./buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../packages/core/src/flows/buildGuards/multipartPiece.js',
    async () => (await import('./buildGuards/guardStubs.js')).multipartPieceStub());
import { compiledPayloadByteLen } from '../../../packages/core/src/flows/envelopeSelection.js';
import { customFeeEstimate, displayRateToPerByte } from '../../../packages/core/src/flows/feeEstimate.js';
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';
import { savedFeeChoice } from '../../../packages/core/src/flows/savedFeeChoice.js';
import { multipartPairSizes } from '../../../packages/core/src/flows/uploadMethod.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const CHAIN = 'litecoin-regtest';
const FLOOR = 5_460;
const SOURCE = {
    address: 'rltc1qw508d6qejxtdg4y5r3zarvary0c5xw7k693xs3',
    publicKey: `02${'ab'.repeat(32)}`,
    derivationPath: "m/84'/1'/0'/0/0",
};
const chainRegistry = defaultRegistry();
const txid = (number) => number.toString(16).padStart(64, '0');

/** What a Standard commit asks of its one coin: outputs, fee and the smallest change. */
function commitNeeds(payload, rate) {
    const spend = [];
    for (let left = payload + 4; left > 0; left -= 476) {
        const size = Math.min(left, 476);
        const redeem = size + (size < 76 ? 1 : size < 256 ? 2 : 3) + 26;
        const script = 73 + 34 + redeem + (redeem < 76 ? 1 : redeem < 256 ? 2 : 3);
        spend.push(40 + (script < 253 ? 1 : 3) + script + 8);
    }
    const legs = spend.reduce((sum, size) => sum + Math.max(Math.ceil(rate * (size + 29)), FLOOR), 0);
    const reveal = Math.ceil(rate * (29 + spend.reduce((sum, size) => sum + size, 0) + 43));
    return Math.max(legs, reveal) + FLOOR + Math.ceil(rate * (10 + 68 + 32 * spend.length + 43)) + FLOOR;
}

function strictEncoder() {
    let next = 1;
    const pieces = [];
    let funded = [];
    const encoder = {
        createTx: vi.fn(async (opts) => {
            if (opts.customOutputs) {
                funded = opts.customOutputs.map((output, vout) => ({ vout, ...output, scriptPubKey: `script-${vout}` }));
                return { psbt: 'funding', outputs: funded };
            }
            const rate = opts.feePerKb / 1000;
            const payload = compiledPayloadByteLen(opts.data, opts.rawData ? { byteLength: opts.rawData.length } : null);
            const needed = commitNeeds(payload, rate);
            const { value } = opts.utxos[0];
            if (value < needed) throw new Error(`insufficient funds: selected inputs total ${value} but ${needed} is required`);
            pieces.push({ rate, manifest: !opts.rawData });
            return { psbt: 'commit', encoding: 'P2SH' };
        }),
        spendP2sh: vi.fn(async () => ({ psbt: 'reveal' })),
        broadcastTx: vi.fn(async () => {}),
        getTxBlock: vi.fn(async () => ({ block_height: 12 })),
        getUTXOs: vi.fn(async () => ({ utxos: [] })),
    };
    const sdk = {
        encoder,
        actions: { createAction: ({ action, params }) => ({ actionString: [action, ...Object.values(params)].join('|') }) },
        wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: funded }) },
        waitForAction: async () => ({ actions: [{ action: 'FILE', action_index: next += 1 }] }),
        getAction: async () => ({ data: [{ multipart: { status: 'complete' } }] }),
    };
    const signer = {
        kind: 'software',
        signPsbt: async ({ psbtHex }) => { next += 1; return { psbtHex, txid: txid(next), txHex: 'aa' }; },
    };
    return { encoder, pieces, signer, sdkRegistry: { get: () => sdk } };
}

/** The rate an upload form hands over for a fee choice. */
function rateOf(choice) {
    const estimate = customFeeEstimate({ chainId: CHAIN, chainRegistry, rate: choice.customRate });
    return displayRateToPerByte(estimate.unit, Number(estimate.rateValue));
}

// Bytes that do not compress, so the file stays in parts.
const noise = (blocks) => concatBytes(...Array.from({ length: blocks }, (_, i) => sha256(Uint8Array.of(i % 256, i >> 8))));

describe.each([1, 2, 2.5])('a Litecoin file in parts at %s litoshi per vB', (perByte) => {
    it.each([
        ['saved in Settings', () => savedFeeChoice({
            settings: { fees: { [CHAIN]: { strategy: 'custom', customSatsPerKb: perByte * 1000 } } }, chainId: CHAIN, chainRegistry,
        })],
        ['typed under Custom', () => ({ mode: 'custom', customRate: perByte })],
    ])('sends its last piece at a rate %s', async (_how, choose) => {
        for (const [blocks, parts] of [[280, 2], [625, 3], [1_300, 6]]) {
            const h = strictEncoder();
            const rows = new Map();
            const result = await publishMultipartFile({
                vault: { pendingFileUploads: {
                    put: async (record) => { rows.set(record.id, structuredClone(record)); },
                    get: async (id) => rows.get(id) ?? null,
                } },
                walletId: 'wallet-1',
                chainId: CHAIN,
                chainRegistry,
                from: SOURCE,
                bytes: noise(blocks),
                meta: { name: 'photo.png', type: 'image/png', title: 'Photo', memo: '' },
                signer: h.signer,
                sdkRegistry: h.sdkRegistry,
                lane: 'standard',
                buildMode: 'one_call',
                rate: rateOf(choose()),
                sizes: multipartPairSizes(chainRegistry.get(CHAIN)),
                sleep: async () => {},
            });
            expect(result.record.stage).toBe('complete');
            expect(h.pieces).toHaveLength(parts + 1);
            expect(h.pieces.filter((piece) => piece.manifest)).toHaveLength(1);
            expect(new Set(h.pieces.map((piece) => piece.rate))).toEqual(new Set([perByte]));
            expect(h.encoder.broadcastTx).toHaveBeenCalledTimes(1 + 2 * (parts + 1));
        }
    });
});
