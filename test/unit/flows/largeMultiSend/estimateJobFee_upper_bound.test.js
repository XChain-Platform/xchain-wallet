// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import {
    estimateJobFee,
    planBatches,
} from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { sendBatchCapacity } from '../../../../packages/core/src/flows/sendBatchCapacity.js';

const registry = defaultRegistry();
const TESTNET_P2PKH = 111;
const SOURCE = bitcoin.address.toBase58Check(Buffer.alloc(20, 5), TESTNET_P2PKH);
const SEGWIT_SOURCE = bitcoin.address.toBech32(Buffer.alloc(20, 5), 0, 'bcrt');

function hashOf(index) {
    return createHash('sha256').update(`recipient-${index}`).digest().subarray(0, 20);
}

function planFor(chainId, count, from = SOURCE) {
    const chain = registry.get(chainId);
    const addressOf = chainId.startsWith('dogecoin')
        ? (index) => bitcoin.address.toBase58Check(hashOf(index), TESTNET_P2PKH)
        : (index) => bitcoin.address.toBech32(hashOf(index), 0, 'bcrt');
    return planBatches({
        rows: Array.from({ length: count }, (_unused, index) => ({
            address: addressOf(index), tick: 'XCHAIN', amount: String((index % 97) + 1),
        })),
        chain,
        from,
        capacity: sendBatchCapacity({ chain, signerSupportsEnvelope: true }),
    });
}

function dataPlan(...compiledBytes) {
    return {
        chain: 'dogecoin-regtest',
        from: SOURCE,
        carrier: 'data',
        batches: compiledBytes.map((bytes, index) => ({
            // Take off the push prefix: two bytes up to 255, three above it.
            index, firstRow: index, rowCount: 1, actionString: 'a'.repeat(bytes - (bytes > 257 ? 3 : 2)),
        })),
    };
}

describe('large multi-send estimate against finished runs', () => {
    // Compare with the fees and counts of each run's confirmed transactions, at rate 1.
    it.each([
        ['dogecoin-regtest', 430, { batches: 2, transactions: 5, paid: 2_300_000 }],
        ['dogecoin-regtest', 1_867, { batches: 9, transactions: 19, paid: 10_000_000 }],
        ['dogecoin-regtest', 12_400, { batches: 58, transactions: 119, paid: 64_100_000 }],
        ['bitcoin-regtest', 8_500, { batches: 2, transactions: 5, paid: 104_286 }],
        ['bitcoin-regtest', 16_343, { batches: 3, transactions: 7, paid: 199_847 }],
    ])('covers what the %s run of %i rows paid', (chainId, rows, run) => {
        const plan = planFor(chainId, rows);
        const quote = estimateJobFee(plan, 1);

        expect(plan.batches).toHaveLength(run.batches);
        expect(quote.transactions).toBe(run.transactions);
        expect(quote.fee).toBeGreaterThanOrEqual(run.paid);
        expect(quote.fee).toBeLessThan(run.paid * 1.3);
    });

    it('covers the funding transaction and the small last batch of the Bitcoin run', () => {
        const all = estimateJobFee(planFor('bitcoin-regtest', 16_343), 1);
        const last = planFor('bitcoin-regtest', 16_343).batches.at(-1);
        const alone = estimateJobFee({
            ...planFor('bitcoin-regtest', 1), batches: [{ ...last, index: 0 }],
        }, 1);

        expect(all.fundingFee).toBeGreaterThanOrEqual(546);
        expect(alone.fee - alone.fundingFee).toBeGreaterThanOrEqual(956 + 887);
    });
});

describe('large multi-send estimate structure', () => {
    it('prices one funding transaction per 24 batches, each at the chain fee floor or above', () => {
        const one = estimateJobFee(dataPlan(...Array(24).fill(8_000)), 1);
        const two = estimateJobFee(dataPlan(...Array(25).fill(8_000)), 1);

        expect([one.fundingFee, two.fundingFee]).toEqual([100_000, 200_000]);
        expect([one.transactions, two.transactions]).toEqual([49, 52]);
    });

    it('counts one transaction for a batch small enough for a single data output', () => {
        expect(estimateJobFee(dataPlan(60), 1).transactions).toBe(2);
        expect(estimateJobFee(dataPlan(60, 400), 1).transactions).toBe(4);
    });

    it('asks for every funded output, every funding fee and one change output', () => {
        const dogecoin = estimateJobFee(planFor('dogecoin-regtest', 12_400), 1);
        const bitcoinQuote = estimateJobFee(planFor('bitcoin-regtest', 16_343), 3);

        expect(dogecoin.coinNeeded).toBe(dogecoin.fundingTotal + dogecoin.fundingFee + 1_000_000);
        expect(bitcoinQuote.coinNeeded)
            .toBe(bitcoinQuote.fundingTotal + bitcoinQuote.fundingFee + 546);
        expect(dogecoin.coinNeeded).toBeGreaterThan(dogecoin.fee);
    });

    // Match the encoder, which cuts "XCHN" and the compiled payload into 476-byte carrier outputs.
    it('counts carrier outputs exactly on either side of a chunk boundary', () => {
        const [low, below, across] = estimateJobFee(dataPlan(468, 472, 473), 1).outputs;

        expect([below - low, across - below]).toEqual([0, 1_000_000]);
        for (const bytes of [472, 473, 476, 477, 949, 952, 953]) {
            expect(estimateJobFee(dataPlan(bytes), 1).batchFees).toEqual([1_100_000]);
        }
    });

    it('funds a classic Bitcoin source for the larger input its commit signs', () => {
        const classic = estimateJobFee(planFor('bitcoin-regtest', 13), 100);
        const segwit = estimateJobFee(planFor('bitcoin-regtest', 13, SEGWIT_SOURCE), 100);
        // Cover the encoder's 180-vbyte charge for a classic input, over the 68 planned.
        expect(classic.outputs[0] - segwit.outputs[0]).toBe(1.25 * 100 * 112);
    });

    it('reads the sending address from the stored job, where it is a key record', () => {
        const plan = planFor('bitcoin-regtest', 300);

        expect(estimateJobFee({ ...plan, from: { address: SOURCE, addressId: 'a' } }, 7))
            .toEqual(estimateJobFee(plan, 7));
    });
});
