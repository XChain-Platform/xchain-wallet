// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Send Now on a queued entry whose first broadcast ended without an answer.
// The tracker still lists its coins as unspent, so the bytes pass the signature
// check and the node's answer, or a lookup of the txid, decides the entry.

import { afterEach, describe, it, expect, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { flows } from '@xchain-wallet/core';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const TX = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TXID = rawTxid(TX.txHex);
const REVEAL = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: '0002'.repeat(16), vout: 1 }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});
const REVEAL_TXID = rawTxid(REVEAL.txHex);
const inBlock = { block_height: 94474 };

function memCollection() {
    const m = new Map();
    const copy = (v) => JSON.parse(JSON.stringify(v));
    return {
        get: async (id) => (m.has(id) ? copy(m.get(id)) : null),
        put: async (rec) => { m.set(rec.id, copy(rec)); },
        update: async (id, decide) => {
            const next = decide(m.has(id) ? copy(m.get(id)) : null);
            if (next == null) return false;
            m.set(id, copy(next));
            return true;
        },
        list: async () => Array.from(m.values()).map(copy),
        delete: async (id) => m.delete(id),
        findBy: async (k, v) => Array.from(m.values()).filter((r) => r[k] === v).map(copy),
    };
}

const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: () => CHAIN,
};

// Shape a refusal the way the SDK hands over the encoder's JSON-RPC error.
function nodeRefusal(nodeCode, message, data = {}) {
    const context = { reason: 'NODE_REJECTED', node_code: nodeCode, ...data };
    return Object.assign(new Error(`Encoder RPC error: ${message}`), {
        name: 'SDKEncoderError',
        code: 'ENCODER_RPC_ERROR',
        details: { method: 'broadcast_tx', rpcError: { code: -32010, message, data: context }, context },
    });
}

const queuedEntry = {
    id: 'A', chainId: CHAIN, signedTxHex: TX.txHex, txid: TXID, summary: 'Send', signedAt: 1, pendingTxId: 'p1',
};
const queuedRecord = {
    id: 'p1', chain: 'litecoin', network: 'regtest', fromAddress: ADDR, status: 'queued',
    txHex: TX.txHex, txid: TXID, createdAt: '2026-01-01T00:00:00.000Z',
    error: 'broadcast failed (phase1): Encoder request timed out',
};

async function boot({
    entry = queuedEntry, record = queuedRecord, broadcastTx = async () => ({ txid: TXID }), getTxBlock = async () => null,
    unspent = TX.prevouts, blob = { [W]: [entry] },
} = {}) {
    const pendingTxs = memCollection();
    await pendingTxs.put(record);
    const tracker = trackerFor(unspent, networks.regtest);
    const sdk = {
        encoder: { broadcastTx: vi.fn(broadcastTx), getUTXOs: tracker.getUTXOs, getTxBlock: vi.fn(getTxBlock) },
        wallet: { getBitcoinNetwork: () => networks.regtest },
        getUnconfirmed: vi.fn(async () => []),
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'addr-a', accountId: `acct-${W}`, address: ADDR }] },
            settings: { get: async () => ({}), put: async () => {} },
        },
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: {
            load: async () => structuredClone(blob),
            save: async (next) => { blob = structuredClone(next); },
            clear: async () => {},
        },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return {
        sdk,
        pendingTxs,
        blob: () => blob,
        handle: (type, request) => host.handle({ type, request }),
        send: () => host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: W, id: 'A' } }),
        list: async () => (await host.handle({ type: 'broadcast.queue.list', request: { walletId: W } })).result,
    };
}

describe('Send Now after a broadcast that timed out but was mined', () => {
    it.each([
        ['txn-already-in-mempool', nodeRefusal(-26, 'txn-already-in-mempool')],
        ['txn-already-known', nodeRefusal(-26, 'txn-already-known')],
        ['Transaction already in block chain', nodeRefusal(-27, 'Transaction already in block chain')],
        ['Transaction outputs already in utxo set', nodeRefusal(-27, 'Transaction outputs already in utxo set')],
        ['a generic message carrying node code -27', nodeRefusal(-27, 'Transaction broadcast failed', { reason: 'TX_ALREADY_IN_CHAIN' })],
    ])('closes the entry as sent on "%s"', async (_name, refusal) => {
        const h = await boot({ broadcastTx: async () => { throw refusal; } });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(res.result).toMatchObject({ txid: TXID, alreadyOnNetwork: true });
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: TXID });
        expect(await h.list()).toEqual([]);
    });

    it.each([
        ['missing inputs', 'Missing inputs'],
        ['bad-txns-inputs-missingorspent', 'bad-txns-inputs-missingorspent'],
    ])('never removes the entry as refused for good on "%s" while its txid is not found', async (_name, message) => {
        const h = await boot({ broadcastTx: async () => { throw nodeRefusal(-25, message); } });

        const res = await h.send();

        expect(res.ok).toBe(false);
        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'queued' });
        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A' })]);
    });

    it('closes the entry as sent when "missing inputs" is its own mined transaction', async () => {
        let mined = false;
        const h = await boot({
            broadcastTx: async () => { mined = true; throw nodeRefusal(-25, 'bad-txns-inputs-missingorspent'); },
            getTxBlock: async () => (mined ? { block_height: 94474 } : null),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(res.result).toMatchObject({ txid: TXID, alreadyOnNetwork: true });
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: TXID });
        expect(await h.list()).toEqual([]);
    });
});

const timedOut = () => Object.assign(new Error('Encoder request timed out'), {
    name: 'SDKEncoderError', code: 'ENCODER_TIMEOUT', details: { method: 'broadcast_tx', timeout: 10_000 },
});
const REFUSED_BEFORE = { ...queuedEntry, broadcastUnanswered: false };
const missingInputs = () => nodeRefusal(-25, 'bad-txns-inputs-missingorspent');

describe('Send Now asks the network for the txid first', () => {
    it('closes an entry the network already has without a second broadcast', async () => {
        const h = await boot({ getTxBlock: async (txid) => (txid === TXID ? inBlock : null) });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(res.result).toMatchObject({ txid: TXID, alreadyOnNetwork: true });
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: TXID });
        expect(await h.list()).toEqual([]);
    });

    it('closes the entry when a send that times out reached the network', async () => {
        let reached = false;
        const h = await boot({
            broadcastTx: async () => { reached = true; throw timedOut(); },
            getTxBlock: async () => (reached ? inBlock : null),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sdk.encoder.broadcastTx).toHaveBeenCalledTimes(1);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: TXID });
    });

    it.each([
        ['is not found', async () => null],
        ['cannot be looked up', async () => { throw new Error('tracker down'); }],
    ])('keeps a timed-out send queued as unknown when its txid %s', async (_name, getTxBlock) => {
        const h = await boot({ entry: REFUSED_BEFORE, broadcastTx: async () => { throw timedOut(); }, getTxBlock });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'queued', broadcastUnanswered: true });
        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A', broadcastUnanswered: true })]);
        expect(h.blob()[W]).toEqual([expect.objectContaining({ id: 'A', broadcastUnanswered: true })]);
    });
});

describe('a permanent verdict on a queued entry', () => {
    it('removes an entry whose every attempt got a clear refusal', async () => {
        const h = await boot({ entry: REFUSED_BEFORE, broadcastTx: async () => { throw missingInputs(); } });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'failed' });
        expect(await h.list()).toEqual([]);
    });

    it('closes a clearly refused entry as sent when its txid is found', async () => {
        let asked = false;
        const h = await boot({
            entry: REFUSED_BEFORE,
            broadcastTx: async () => { asked = true; throw missingInputs(); },
            getTxBlock: async () => (asked ? inBlock : null),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast' });
    });

    it('keeps an unknown entry whose coins read as spent, and never stores that a new payment is safe', async () => {
        const h = await boot({ unspent: [] });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        const record = await h.pendingTxs.get('p1');
        expect(record.status).toBe('queued');
        for (const text of [record.error, res.error.message]) expect(text).not.toMatch(/never confirm|compose a fresh/i);
        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A' })]);
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('stays unknown after a later clear refusal', async () => {
        const h = await boot({
            entry: { ...queuedEntry, broadcastUnanswered: true },
            broadcastTx: async () => { throw nodeRefusal(-26, 'mempool min fee not met'); },
        });

        await h.send();

        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A', broadcastUnanswered: true })]);
    });

    it('treats an attempt the worker died inside as unanswered', async () => {
        const h = await boot({
            entry: REFUSED_BEFORE,
            record: { ...queuedRecord, status: 'broadcasting', broadcastUnanswered: false },
            broadcastTx: async () => { throw missingInputs(); },
        });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A' })]);
    });
});

describe('listing the queue repeats the lookup', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('closes an entry found after the next tracker refresh, and asks once per refresh', async () => {
        let now = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        let mined = false;
        const getTxBlock = vi.fn(async () => (mined ? inBlock : null));
        const h = await boot({ getTxBlock });

        expect(await h.list()).toHaveLength(1);
        const asked = getTxBlock.mock.calls.length;
        mined = true;
        expect(await h.list()).toHaveLength(1);
        expect(getTxBlock).toHaveBeenCalledTimes(asked);

        now += 61_000;
        expect(await h.list()).toEqual([]);
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: TXID });
    });

    it('stays unknown across a reopen, and closes on a reopen that finds it', async () => {
        const first = await boot();
        expect(await first.list()).toHaveLength(1);

        const second = await boot({ blob: first.blob() });
        expect(await second.list()).toHaveLength(1);
        expect(await second.pendingTxs.get('p1')).toMatchObject({ status: 'queued' });

        const third = await boot({ blob: second.blob(), getTxBlock: async () => inBlock });
        expect(await third.list()).toEqual([]);
        expect(await third.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast' });
    });

    it('does not ask for an entry whose every attempt was refused', async () => {
        const getTxBlock = vi.fn(async () => inBlock);
        const h = await boot({ entry: REFUSED_BEFORE, getTxBlock });

        expect(await h.list()).toHaveLength(1);
        expect(getTxBlock).not.toHaveBeenCalled();
    });
});

describe('both legs of a commit and reveal pair', () => {
    const pair = { ...queuedEntry, revealTxHex: REVEAL.txHex, revealTxid: REVEAL_TXID };
    const pairRecord = { ...queuedRecord, revealTxHex: REVEAL.txHex, revealTxid: REVEAL_TXID };
    const sent = (h) => h.sdk.encoder.broadcastTx.mock.calls.map(([hex]) => hex);

    it('sends only the reveal when the commit timed out but landed', async () => {
        let commitOut = false;
        const h = await boot({
            entry: pair,
            record: pairRecord,
            broadcastTx: async (hex) => {
                if (hex !== TX.txHex) return { txid: REVEAL_TXID };
                commitOut = true;
                throw timedOut();
            },
            getTxBlock: async (txid) => (commitOut && txid === TXID ? inBlock : null),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(sent(h)).toEqual([TX.txHex, REVEAL.txHex]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', commitLanded: true, commitTxid: TXID });
    });

    it('closes the pair when the reveal timed out but landed', async () => {
        let revealOut = false;
        const h = await boot({
            entry: pair,
            record: pairRecord,
            broadcastTx: async (hex) => {
                if (hex === TX.txHex) return { txid: TXID };
                revealOut = true;
                throw timedOut();
            },
            getTxBlock: async (txid) => (revealOut && txid === REVEAL_TXID ? inBlock : null),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: REVEAL_TXID, commitLanded: true });
        expect(await h.list()).toEqual([]);
    });

    it('sends neither leg when both already landed', async () => {
        const h = await boot({ entry: pair, record: pairRecord, getTxBlock: async () => inBlock });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(sent(h)).toEqual([]);
        expect(await h.list()).toEqual([]);
    });

    it('listing never closes a pair on its commit alone and never sends its reveal', async () => {
        const h = await boot({ entry: pair, record: pairRecord, getTxBlock: async (txid) => (txid === TXID ? inBlock : null) });

        expect(await h.list()).toEqual([expect.objectContaining({ id: 'A', signedTxHex: TX.txHex })]);
        expect(sent(h)).toEqual([]);
    });

    it('listing closes a pair whose reveal landed', async () => {
        const h = await boot({ entry: pair, record: pairRecord, getTxBlock: async () => inBlock });

        expect(await h.list()).toEqual([]);
        expect(sent(h)).toEqual([]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: REVEAL_TXID, commitTxid: TXID });
    });
});

describe('sending a finished transaction directly', () => {
    const direct = (h) => h.handle('broadcast.signedTx', {
        walletId: W, chainId: CHAIN, txHex: TX.txHex, txid: TXID, fromAddress: ADDR,
    });

    it('settles as sent when the send timed out but the network has it', async () => {
        let reached = false;
        const h = await boot({
            blob: {}, record: { ...queuedRecord, id: 'other', status: 'failed' },
            broadcastTx: async () => { reached = true; throw timedOut(); },
            getTxBlock: async () => (reached ? inBlock : null),
        });

        const res = await direct(h);

        expect(res.result, JSON.stringify(res.error)).toMatchObject({ txid: TXID, alreadyOnNetwork: true });
        expect(await h.list()).toEqual([]);
    });

    it('queues it as unknown when the network does not show it', async () => {
        const h = await boot({
            blob: {}, record: { ...queuedRecord, id: 'other', status: 'failed' }, broadcastTx: async () => { throw timedOut(); },
        });

        expect((await direct(h)).result).toMatchObject({ queued: true });
        expect(await h.list()).toEqual([expect.objectContaining({ txid: TXID, broadcastUnanswered: true })]);
    });
});
