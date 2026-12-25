// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Closing a queued speed up of a two-part send keeps the original's unsent
// second half, sends it exactly once, and never sends the speed up's own.
// A speed up of that second half stays queued until the second half confirms.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { REPLACEMENT_LOST_ERROR } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { markPendingTxIndexed } from '../../../packages/core/src/notifications/pendingTxBridge.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { prevoutScripts, signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const OWN = prevoutScripts('p2wpkh').script;

/** Sign a first half worth `value`, and the second half that spends its only output. */
function signedPair(value) {
    const commit = signedTxFor({ inputs: [{ type: 'p2wpkh' }], outputs: [{ script: OWN, value }] });
    const commitTxid = rawTxid(commit.txHex);
    const reveal = signedTxFor({
        inputs: [{ type: 'p2wpkh', txid: commitTxid, vout: 0, value }], outputs: [{ script: OWN, value: value - 1_000 }],
    });
    return { commit, commitTxid, reveal, revealTxid: rawTxid(reveal.txHex) };
}
const ORIGINAL = signedPair(90_000);
const SPED = signedPair(80_000);

const base = { chain: 'litecoin', network: 'regtest', fromAddress: ADDR, createdAt: '2026-01-01T00:00:00.000Z' };
const pairFields = (pair) => ({ txid: pair.commitTxid, revealTxHex: pair.reveal.txHex, revealTxid: pair.revealTxid });
const secondHalfFields = (pair) => ({ txid: pair.revealTxid, commitTxid: pair.commitTxid, commitLanded: true });

// The two ways the queue holds an original whose second half was never sent.
const WAITING = [
    ['still names its first half', {
        record: { ...pairFields(ORIGINAL), txHex: ORIGINAL.commit.txHex },
        entry: { ...pairFields(ORIGINAL), signedTxHex: ORIGINAL.commit.txHex },
    }],
    ['already moved on to its second half', {
        record: { ...secondHalfFields(ORIGINAL), txHex: ORIGINAL.reveal.txHex, commitConfirmed: true },
        entry: { ...secondHalfFields(ORIGINAL), signedTxHex: ORIGINAL.reveal.txHex },
    }],
];

const spedRecord = {
    ...base, ...pairFields(SPED), id: 'new', status: 'queued', broadcastUnanswered: true,
    txHex: SPED.commit.txHex, rbfReplacesPendingTxId: 'old',
};
const spedEntry = {
    ...pairFields(SPED), id: 'q-new', chainId: CHAIN, signedTxHex: SPED.commit.txHex, summary: 'Speed up Deploy',
    signedAt: 2, pendingTxId: 'new', broadcastUnanswered: true, rbfReplacesPendingTxId: 'old',
};
const queuedOriginal = ({ record, entry }) => ({
    record: { ...base, ...record, id: 'old', status: 'queued', broadcastUnanswered: true },
    entry: { ...entry, id: 'q-old', chainId: CHAIN, summary: 'Deploy', signedAt: 1, pendingTxId: 'old', broadcastUnanswered: true },
});

function boot({ records, entries, listed }) {
    const copy = (value) => (value == null ? null : structuredClone(value));
    const rows = new Map(records.map((row) => [row.id, copy(row)]));
    const vault = {
        pendingTxs: {
            get: async (id) => copy(rows.get(id)),
            put: async (row) => { rows.set(row.id, copy(row)); },
            update: async (id, decide) => {
                const next = decide(copy(rows.get(id)));
                if (next != null) rows.set(id, copy(next));
                return next != null;
            },
            delete: async (id) => rows.delete(id),
            list: async () => [...rows.values()].map(copy),
            findBy: async (key, value) => [...rows.values()].filter((row) => row[key] === value).map(copy),
        },
        wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
        accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
        addresses: { list: async () => [{ id: 'addr', accountId: 'acct', address: ADDR }] },
        settings: { get: async () => ({}), put: async () => {} },
    };
    const inBlock = new Set();
    const broadcastTx = vi.fn(async (txHex) => ({ txid: rawTxid(txHex) }));
    const sdk = {
        encoder: {
            broadcastTx,
            getUTXOs: trackerFor(listed, networks.regtest).getUTXOs,
            getTxBlock: async (txid) => (inBlock.has(txid) ? { block_height: 9 } : {}),
        },
        wallet: { getBitcoinNetwork: () => networks.regtest },
        getUnconfirmed: async () => [],
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }), list: () => [], chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: { load: async () => ({ [W]: copy(entries) }), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const ask = (type, request) => host.handle({ type, request: { walletId: W, ...request } });
    return {
        row: (id) => copy(rows.get(id)),
        confirm: async (txid) => {
            inBlock.add(txid);
            await markPendingTxIndexed(vault, txid);
        },
        list: async () => (await ask('broadcast.queue.list')).result,
        sendNow: (id) => ask('broadcast.queue.broadcast', { id }),
        failNext: (err) => { broadcastTx.mockRejectedValueOnce(err); },
        sent: () => broadcastTx.mock.calls.map(([txHex]) => txHex),
    };
}

/** Close the queued speed up by opening the queue, or by pressing Send Now on it. */
const CLOSE = [
    ['opening the queue', (h) => h.list()],
    ['Send Now on the speed up', async (h) => {
        const res = await h.sendNow('q-new');
        expect(res.ok).toBe(false);
        expect(res.error.message).toContain(REPLACEMENT_LOST_ERROR);
    }],
];

describe.each(WAITING)('an original whose queue entry %s, once a block holds its first half', (_shape, shape) => {
    const { record, entry } = queuedOriginal(shape);
    const bootBoth = async () => {
        const h = boot({ records: [record, spedRecord], entries: [entry, spedEntry], listed: ORIGINAL.reveal.prevouts });
        await h.confirm(ORIGINAL.commitTxid);
        expect(h.row('old')).toEqual({ ...record, commitConfirmed: true });
        return h;
    };

    it.each(CLOSE)('keeps its second half and sends it once after %s closes the speed up', async (_route, close) => {
        const h = await bootBoth();
        const before = h.row('old');

        await close(h);

        expect(h.row('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(h.row('old')).toEqual(before);
        expect(await h.list()).toEqual([expect.objectContaining(entry)]);
        expect(h.sent()).toEqual([]);

        const res = await h.sendNow('q-old');

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sent()).toEqual([ORIGINAL.reveal.txHex]);
        expect(h.row('old')).toMatchObject({ status: 'broadcast', txid: ORIGINAL.revealTxid, txHex: ORIGINAL.reveal.txHex });
        expect(await h.list()).toEqual([]);
        expect((await h.sendNow('q-old')).ok).toBe(false);
        expect(h.sent()).toEqual([ORIGINAL.reveal.txHex]);
    });

    it('sends its second half once when it is sent before the speed up is closed', async () => {
        const h = await bootBoth();

        const res = await h.sendNow('q-old');

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(await h.list()).toEqual([]);
        expect(h.row('old')).toMatchObject({ status: 'broadcast', txid: ORIGINAL.revealTxid });
        expect(h.row('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(h.sent()).toEqual([ORIGINAL.reveal.txHex]);
    });
});

describe('a queued speed up holding its own second half', () => {
    // List the speed up's coins as spendable, so only the close keeps its bytes off the network.
    const listed = [...SPED.commit.prevouts, ...SPED.reveal.prevouts];
    const original = { ...base, ...pairFields(ORIGINAL), id: 'old', status: 'broadcast', txHex: ORIGINAL.commit.txHex };

    it.each(CLOSE)('sends neither half once the original first half confirmed, by %s', async (_route, close) => {
        const h = boot({ records: [original, spedRecord], entries: [spedEntry], listed });
        await h.confirm(ORIGINAL.commitTxid);

        await close(h);
        await h.sendNow('q-new');

        expect(h.sent()).toEqual([]);
        expect(await h.list()).toEqual([]);
        expect(h.row('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(h.row('old')).toEqual({ ...original, commitConfirmed: true });
    });

    it('sends both halves in order while the original is unconfirmed', async () => {
        const h = boot({ records: [original, spedRecord], entries: [spedEntry], listed });

        const res = await h.sendNow('q-new');

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sent()).toEqual([SPED.commit.txHex, SPED.reveal.txHex]);
    });
});

describe('a queued speed up of the original second half', () => {
    // Spend the original's commit coin, naming that commit on the record alone, as tx.replace writes it.
    const BUMP = signedTxFor({
        inputs: [{ type: 'p2wpkh', txid: ORIGINAL.commitTxid, vout: 0, value: 90_000 }], outputs: [{ script: OWN, value: 80_000 }],
    });
    const bumpTxid = rawTxid(BUMP.txHex);
    const original = {
        ...base, ...secondHalfFields(ORIGINAL), id: 'old', status: 'broadcast', txHex: ORIGINAL.reveal.txHex, commitConfirmed: true,
    };
    const record = {
        ...base, id: 'new', status: 'queued', broadcastUnanswered: true, txid: bumpTxid, txHex: BUMP.txHex,
        commitTxid: ORIGINAL.commitTxid, rbfReplacesPendingTxId: 'old',
    };
    const entry = {
        id: 'q-new', chainId: CHAIN, signedTxHex: BUMP.txHex, txid: bumpTxid, summary: 'Speed up Deploy',
        signedAt: 2, pendingTxId: 'new', broadcastUnanswered: true, rbfReplacesPendingTxId: 'old',
    };
    const bootBump = () => boot({ records: [original, record], entries: [entry], listed: BUMP.prevouts });

    it('stays queued while only the original first half is confirmed', async () => {
        const h = bootBump();

        expect(await h.list()).toEqual([expect.objectContaining(entry)]);

        expect(h.row('new')).toEqual(record);
        expect(h.row('old')).toEqual(original);
        expect(h.sent()).toEqual([]);
    });

    it.each([['first', false], ['after opening the queue', true]])('goes out once by Send Now %s', async (_when, open) => {
        const h = bootBump();
        if (open) await h.list();

        const res = await h.sendNow('q-new');

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sent()).toEqual([BUMP.txHex]);
        expect(h.row('new')).toMatchObject({ status: 'broadcast', txid: bumpTxid });
        expect(h.row('old')).toMatchObject({ status: 'rbf-replaced', rbfReplacement: bumpTxid });
        expect(await h.list()).toEqual([]);
    });

    it('stays queued when Send Now gets no answer', async () => {
        const h = bootBump();
        h.failNext(new Error('connect ETIMEDOUT'));

        expect((await h.sendNow('q-new')).ok).toBe(false);

        expect(await h.list()).toHaveLength(1);
        expect(h.row('new').status).toBe('queued');
        expect(h.row('old')).toEqual(original);
    });

    it.each(CLOSE)('closes once the original second half is confirmed, by %s', async (_route, close) => {
        const h = bootBump();
        await h.confirm(ORIGINAL.revealTxid);

        await close(h);

        expect(await h.list()).toEqual([]);
        expect(h.row('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(h.row('old').status).toBe('indexed');
        expect(h.sent()).toEqual([]);
    });
});
