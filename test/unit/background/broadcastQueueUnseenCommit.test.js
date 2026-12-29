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

// Keep a queued reveal until the tracker lists its own commit's output.

import { describe, it, expect, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { flows } from '@xchain-wallet/core';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedReveal } from '../../helpers/carrierReveal.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const COMMIT = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const OTHER_COMMIT = 'ee'.repeat(32);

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
        find: async (id) => (m.has(id) ? copy(m.get(id)) : null),
        findBy: async (k, v) => Array.from(m.values()).filter((r) => r[k] === v).map(copy),
    };
}

const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: (coin, network) => (coin === 'litecoin' && network === 'regtest' ? CHAIN : null),
};

/** Boot a host over one queued entry; `listed` holds the coins the tracker reports and can grow. */
async function bootHost({
    entry, record, listed = [], broadcastTx = async () => ({ txid: 'sent' }), getTxBlock = async () => ({}),
}) {
    const pendingTxs = memCollection();
    await pendingTxs.put(record);
    const state = { listed };
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(broadcastTx),
            getUTXOs: (address) => trackerFor(state.listed, networks.regtest).getUTXOs(address),
            getTxBlock,
        },
        getUnconfirmed: async () => [],
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'addr-a', accountId: `acct-${W}`, address: ADDR }] },
            settings: { get: vi.fn(async () => ({})), put: vi.fn(async () => {}) },
        },
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({ [W]: [entry] }), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const route = (type) => host.handle({ type, request: { walletId: W, id: entry.id } });
    return {
        send: () => route('broadcast.queue.broadcast'),
        discard: () => route('broadcast.queue.discard'),
        list: async () => (await route('broadcast.queue.list')).result,
        sent: () => sdk.encoder.broadcastTx.mock.calls.map(([hex]) => hex),
        pendingTxs,
        state,
    };
}

// Every earlier attempt was refused, so only the own-commit rule can keep an entry queued.
const entryFor = (reveal, extra = {}) => ({
    id: 'R', chainId: CHAIN, signedTxHex: reveal.txHex, txid: reveal.txid, summary: 'Deploy',
    signedAt: 1, pendingTxId: 'p1', commitLanded: true, commitTxid: reveal.prevouts[0].prevTxHash,
    broadcastUnanswered: false, ...extra,
});
const recordFor = (reveal, extra = {}) => ({
    id: 'p1', chain: 'litecoin', network: 'regtest', fromAddress: ADDR, status: 'queued',
    txHex: reveal.txHex, txid: reveal.txid, commitLanded: true, commitTxid: reveal.prevouts[0].prevTxHash,
    createdAt: '2026-01-01T00:00:00.000Z', broadcastUnanswered: false, ...extra,
});

/** Run `step` past the retry pause a refused send leaves on the entry. */
async function afterPause(step) {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    try { return await step(); } finally { clock.mockRestore(); }
}

describe.each(['P2SH', 'P2WSH'])('a queued %s reveal whose commit output is not listed yet', (encoding) => {
    it('stays queued, and is sent once the tracker lists the output', async () => {
        const reveal = signedReveal({ encoding });
        const h = await bootHost({ entry: entryFor(reveal), record: recordFor(reveal) });

        const early = await h.send();

        expect(early.ok).toBe(false);
        expect(early.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(early.error.message).toMatch(/not visible .* yet/i);
        expect(h.sent()).toEqual([]);
        expect(await h.list()).toEqual([expect.objectContaining({ id: 'R', signedTxHex: reveal.txHex, retryAttempt: 1 })]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'queued', commitLanded: true });

        h.state.listed = reveal.prevouts;
        const later = await afterPause(() => h.send());

        expect(later.ok, JSON.stringify(later.error)).toBe(true);
        expect(h.sent()).toEqual([reveal.txHex]);
        expect(await h.list()).toEqual([]);
    });

    it('stays queued when only the vault record names the commit', async () => {
        const reveal = signedReveal({ encoding });
        const h = await bootHost({
            entry: entryFor(reveal, { commitLanded: undefined, commitTxid: undefined }),
            record: recordFor(reveal, { commitLanded: undefined }),
        });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.list()).toHaveLength(1);
    });
});

describe('a queued transaction whose missing coin is not its commit', () => {
    it('is still retired as spent by another transaction', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const h = await bootHost({
            entry: entryFor(reveal, { commitTxid: OTHER_COMMIT }),
            record: recordFor(reveal, { commitTxid: OTHER_COMMIT }),
        });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(h.sent()).toEqual([]);
        expect(await h.list()).toEqual([]);
    });
});

describe.each(['P2SH', 'P2WSH'])('a queued %s reveal the node refuses because it has not seen the commit', (encoding) => {
    it.each(['bad-txns-inputs-missingorspent', 'missing inputs'])('stays queued on "%s"', async (refusal) => {
        const reveal = signedReveal({ encoding });
        const h = await bootHost({
            entry: entryFor(reveal), record: recordFor(reveal), listed: reveal.prevouts,
            broadcastTx: async () => { throw new Error(refusal); },
        });

        const res = await h.send();

        expect(res.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.list()).toEqual([expect.objectContaining({ signedTxHex: reveal.txHex })]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'queued', txHex: reveal.txHex });
    });

    it('closes as sent when the network shows the reveal itself', async () => {
        const reveal = signedReveal({ encoding });
        let refused = false;
        const h = await bootHost({
            entry: entryFor(reveal), record: recordFor(reveal), listed: reveal.prevouts,
            broadcastTx: async () => { refused = true; throw new Error('missing inputs'); },
            getTxBlock: async (txid) => (refused && txid === reveal.txid ? { block_height: 9 } : {}),
        });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(await h.list()).toEqual([]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: reveal.txid });
    });
});

describe('a queued pair whose earlier attempt ended without an answer', () => {
    it('stays queued with both transactions when nothing it spends or makes is listed', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const unanswered = {
            txid: reveal.prevouts[0].prevTxHash, commitLanded: undefined, commitTxid: undefined,
            revealTxHex: reveal.txHex, revealTxid: reveal.txid, broadcastUnanswered: true,
        };
        const h = await bootHost({
            entry: entryFor(reveal, { ...unanswered, signedTxHex: COMMIT.txHex }),
            record: recordFor(reveal, { ...unanswered, txHex: COMMIT.txHex }),
        });

        expect((await h.send()).error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.list()).toHaveLength(1);
        expect(await h.pendingTxs.get('p1')).toMatchObject({
            status: 'queued', txHex: COMMIT.txHex, revealTxHex: reveal.txHex, broadcastUnanswered: true,
        });
    });
});

describe('a node refusal over a coin that is not the commit output', () => {
    const refuse = async () => { throw new Error('missing inputs'); };

    it('still retires a reveal that spends another transaction, and keeps its bytes', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const h = await bootHost({
            entry: entryFor(reveal, { commitTxid: OTHER_COMMIT }), record: recordFor(reveal, { commitTxid: OTHER_COMMIT }),
            listed: reveal.prevouts, broadcastTx: refuse,
        });
        expect((await h.send()).error.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(await h.list()).toEqual([]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: OTHER_COMMIT, txHex: reveal.txHex });
    });

    it('still retires an ordinary transaction', async () => {
        const plain = { commitLanded: undefined, commitTxid: undefined, txid: undefined };
        const h = await bootHost({
            entry: entryFor(signedReveal({ encoding: 'P2WSH' }), { ...plain, signedTxHex: COMMIT.txHex }),
            record: recordFor(signedReveal({ encoding: 'P2WSH' }), { ...plain, txHex: COMMIT.txHex }),
            listed: COMMIT.prevouts, broadcastTx: refuse,
        });
        expect((await h.send()).error.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(await h.list()).toEqual([]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({ status: 'failed' });
    });
});

describe('a queued pair whose own commit spent the inputs', () => {
    const pairOf = (reveal) => ({
        txid: reveal.prevouts[0].prevTxHash, commitLanded: undefined, commitTxid: undefined,
        revealTxHex: reveal.txHex, revealTxid: reveal.txid,
    });
    const bootPair = (reveal, listed) => bootHost({
        entry: entryFor(reveal, { ...pairOf(reveal), signedTxHex: COMMIT.txHex }),
        record: recordFor(reveal, { ...pairOf(reveal), txHex: COMMIT.txHex }),
        listed,
    });

    it('sends the reveal alone once the tracker lists the commit output', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const h = await bootPair(reveal, reveal.prevouts);
        const res = await h.send();
        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sent()).toEqual([reveal.txHex]);
    });

    it('keeps both transactions in the vault when neither the inputs nor the commit output is listed', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const h = await bootPair(reveal, []);
        const res = await h.send();
        expect(res.error.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(h.sent()).toEqual([]);
        expect(await h.pendingTxs.get('p1')).toMatchObject({
            status: 'failed', txHex: COMMIT.txHex, revealTxHex: reveal.txHex,
        });
    });

    it('keeps both transactions in the vault when the row is removed, and queues nothing again', async () => {
        const reveal = signedReveal({ encoding: 'P2WSH' });
        const h = await bootPair(reveal, []);
        expect((await h.discard()).result).toEqual({ discarded: true });
        expect(await h.pendingTxs.get('p1')).toMatchObject({
            status: 'failed', revealKept: true, txHex: COMMIT.txHex, revealTxHex: reveal.txHex,
        });
        expect(await h.list()).toEqual([]);
    });
});
