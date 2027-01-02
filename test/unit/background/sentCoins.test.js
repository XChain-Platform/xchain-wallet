// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Which coins the stored records of sent transactions hold, and how each hold
// ends: a block, a replacement, a failure, a network that no longer has the
// transaction, the age limit, or the limit on how many records are read.

import { Transaction } from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { createPendingTx, validatePendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { OWN_SPEND_HOLD_MS } from '../../../packages/extension/src/background/ownSpends.js';
import {
    createSentCoins, SENT_ANSWER_MS, SENT_LOOKUP_MS, SENT_MAX_AGE_MS, SENT_MAX_LOOKUPS, SENT_MAX_RECORDS,
} from '../../../packages/extension/src/background/sentCoins.js';

const CHAIN = 'bitcoin-regtest';
const MINUTE = 60_000;
const coinTxid = (n) => n.toString(16).padStart(64, '0');
function spending(txid, vout = 0) {
    const tx = new Transaction();
    tx.addInput(Buffer.from(txid, 'hex').reverse(), vout);
    tx.addOutput(Buffer.from(`0014${'11'.repeat(20)}`, 'hex'), 10000);
    return tx.toHex();
}
function sentRecord(n, { ageMs = 0, ...fields } = {}) {
    const txHex = spending(coinTxid(n));
    const record = {
        ...createPendingTx({
            chain: 'bitcoin', network: 'regtest', fromAddress: 'a', toAddress: 'b', action: 'SEND', actionSummary: '', psbtHex: '',
        }),
        status: 'broadcast', txHex, txid: rawTxid(txHex), broadcastAt: new Date(Date.now() - ageMs).toISOString(), ...fields,
    };
    expect(validatePendingTx(record).errors).toEqual([]);
    return record;
}
function setup(records, { status = async () => 'unknown', psbts = {} } = {}) {
    const rpc = vi.fn(async (_method, { txid }) => ({ status: await status(txid) }));
    const sdk = { encoder: { rpc }, wallet: { decomposePsbt: (hex) => ({ inputs: psbts[hex] ?? [] }) } };
    let clock = 0;
    const read = createSentCoins({
        sentRecords: async () => records.filter((record) => record.status === 'broadcast'),
        sdkFor: () => sdk,
        txidOfRaw: (hex) => { try { return rawTxid(hex); } catch { return ''; } },
        now: () => Date.now() + clock,
    });
    return {
        rpc, later: (ms) => { clock += ms; },
        held: async (except) => (await read(CHAIN, except)).map((coin) => coin.txid),
    };
}
const OLD = OWN_SPEND_HOLD_MS + MINUTE;

describe('the coins sent transactions hold', () => {
    it('holds a coin just spent without asking the network, and says it was sent', async () => {
        const w = setup([sentRecord(1)]);
        expect(await w.held()).toEqual([coinTxid(1)]);
        expect(w.rpc).not.toHaveBeenCalled();
    });

    it.each([
        ['a block carries it', { chainConfirmed: true }],
        ['its action is recorded', { status: 'indexed' }],
        ['it failed', { status: 'failed' }],
        ['a newer one replaced it', { status: 'rbf-replaced' }],
    ])('ends when %s', async (_label, fields) => {
        const records = [sentRecord(1)];
        const w = setup(records);
        expect(await w.held()).toHaveLength(1);
        Object.assign(records[0], fields);
        expect(await w.held()).toEqual([]);
    });

    it('goes over to the replacement when a fee is raised', async () => {
        const w = setup([sentRecord(1, { status: 'rbf-replaced' }), sentRecord(1, { txHex: spending(coinTxid(1)) })]);
        expect(await w.held()).toEqual([coinTxid(1)]);
    });

    it('ends when the network no longer has a transaction older than the hold', async () => {
        let status = 'mempool';
        const w = setup([sentRecord(1, { ageMs: OLD })], { status: async () => status });
        expect(await w.held()).toEqual([coinTxid(1)]);
        status = 'unknown';
        expect(await w.held()).toEqual([coinTxid(1)]);
        w.later(SENT_ANSWER_MS);
        expect(await w.held()).toEqual([]);
    });

    it('ends at the age limit whatever the network says', async () => {
        const status = async () => 'mempool';
        expect(await setup([sentRecord(1, { ageMs: SENT_MAX_AGE_MS - MINUTE })], { status }).held()).toHaveLength(1);
        expect(await setup([sentRecord(1, { ageMs: SENT_MAX_AGE_MS + MINUTE })], { status }).held()).toEqual([]);
    });

    it('does not hold longer for a date in the future', async () => {
        expect(await setup([sentRecord(1, { ageMs: -OLD })]).held()).toEqual([]);
        expect(await setup([sentRecord(1, { ageMs: -SENT_MAX_AGE_MS - MINUTE })], { status: async () => 'mempool' }).held()).toEqual([]);
    });

    it('gives a silent or failing network a few seconds, then counts the transaction as still there', async () => {
        vi.useFakeTimers();
        try {
            const reading = setup([sentRecord(1, { ageMs: OLD }), sentRecord(2)], { status: () => new Promise(() => {}) }).held();
            await vi.advanceTimersByTimeAsync(SENT_LOOKUP_MS);
            expect(await reading).toEqual([coinTxid(2), coinTxid(1)]);
        } finally { vi.useRealTimers(); }
        const failing = setup([sentRecord(1, { ageMs: OLD })], { status: async () => { throw new Error('offline'); } });
        expect(await failing.held()).toEqual([coinTxid(1)]);
        const old = setup([sentRecord(1, { ageMs: SENT_MAX_AGE_MS + MINUTE })], { status: async () => { throw new Error('offline'); } });
        expect(await old.held()).toEqual([]);
    });

    it('holds the coins again when the first lookup fails and ends when a later one says no', async () => {
        let status = async () => { throw new Error('offline'); };
        const w = setup([sentRecord(1, { ageMs: OLD })], { status: () => status() });
        expect(await w.held()).toEqual([coinTxid(1)]);
        status = async () => 'unknown';
        w.later(SENT_ANSWER_MS);
        expect(await w.held()).toEqual([]);
    });

    it('reads a bounded number of records and asks about a bounded number, the newest first', async () => {
        const older = Array.from({ length: SENT_MAX_LOOKUPS + 5 }, (_, i) => sentRecord(i + 1, { ageMs: OLD + i * MINUTE }));
        const w = setup(older.toReversed(), { status: async () => 'mempool' });
        expect(await w.held()).toEqual(older.slice(0, SENT_MAX_LOOKUPS).map((_, i) => coinTxid(i + 1)));
        await w.held();
        expect(w.rpc).toHaveBeenCalledTimes(SENT_MAX_LOOKUPS);
        expect(await setup(Array.from({ length: SENT_MAX_RECORDS + 5 }, (_, i) => sentRecord(i + 1))).held()).toHaveLength(SENT_MAX_RECORDS);
    });

    it('holds nothing against the same bytes sent again, nor older coins against signed bytes', async () => {
        const again = sentRecord(1);
        const w = setup([again, sentRecord(2), sentRecord(3, { ageMs: OLD })], { status: async () => 'mempool' });
        expect(await w.held(again.txid.toUpperCase())).toEqual([coinTxid(2)]);
    });

    it('holds the coins of the first step of a two-step send, not the coin that step makes', async () => {
        const commitTxid = coinTxid(9);
        const record = sentRecord(1, { commitPsbtHex: 'commit', commitTxid, txHex: spending(commitTxid) });
        const psbts = { commit: [{ prevTxHash: coinTxid(7), prevTxIndex: 1 }] };
        expect(await setup([record], { psbts }).held()).toEqual([coinTxid(7)]);
        expect(await setup([record], { psbts }).held(commitTxid)).toEqual([]);
    });

    it('goes on when a stored transaction cannot be read', async () => {
        expect(await setup([sentRecord(1, { txHex: 'zz', txid: null }), sentRecord(2)]).held()).toEqual([coinTxid(2)]);
    });
});
