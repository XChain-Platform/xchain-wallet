// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A lock tears the host down while a queued broadcast is still on the network.
//
// The next unlock builds a second host, and the first one's broadcast then
// resolves late and persists. With a queue per host that late persist wrote the
// first host's stale queue over what the second had saved, and erased the
// settlement record the second host's open vault needed. The shell now hands
// every host one shared store; the negative control keeps a store per host and
// must still lose the second host's entry, which proves the race is reached.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStorage } from '../../../packages/extension/src/background/broadcastQueueStorage.js';
import {
    createBroadcastQueueStore,
    sealBroadcastQueueStore,
} from '../../../packages/extension/src/background/broadcastQueueStore.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-regtest';
const W = 'w1';
const KEY = 'xchain.broadcastQueue';
const SIGNED_E = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const SIGNED_F = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: '02'.repeat(32) }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});

// Drain the fire-and-forget persists and timers before asserting on storage.
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };

function deferred() {
    let resolve; let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

/** A chrome.storage.local double over one plain object. */
function stubChrome() {
    const store = {};
    vi.stubGlobal('chrome', {
        runtime: {},
        storage: {
            local: {
                get: (k, cb) => cb({ [k]: store[k] }),
                set: (items, cb) => { Object.assign(store, JSON.parse(JSON.stringify(items))); cb(); },
                remove: (k, cb) => { delete store[k]; cb(); },
            },
        },
    });
    return store;
}

/** The vault's PendingTx rows, one copy both hosts' vaults read, as on disk. */
function pendingTxTable() {
    const rows = new Map();
    const copy = (v) => JSON.parse(JSON.stringify(v));
    return {
        rows,
        get: async (id) => (rows.has(id) ? copy(rows.get(id)) : null),
        put: async (rec) => { rows.set(rec.id, copy(rec)); },
        update: async (id, decide) => {
            const next = decide(rows.has(id) ? copy(rows.get(id)) : null);
            if (next == null) return false;
            rows.set(id, copy(next));
            return true;
        },
        list: async () => Array.from(rows.values()).map(copy),
        delete: async (id) => rows.delete(id),
        find: async (id) => (rows.has(id) ? copy(rows.get(id)) : null),
        findBy: async (k, v) => Array.from(rows.values()).filter((r) => r[k] === v).map(copy),
    };
}

/**
 * A vault over the shared table that refuses every read and write once closed.
 * `hold` parks the read of one row until its promise settles.
 */
function openVault(table, hold = null) {
    let closed = false;
    const guard = (fn) => async (...args) => {
        if (closed) throw new Error('VaultStateError: vault is closed');
        return fn(...args);
    };
    const get = async (id) => {
        if (hold && id === hold.id) await hold.promise;
        return table.get(id);
    };
    return {
        close: () => { closed = true; },
        vault: {
            pendingTxs: {
                get: guard(get),
                put: guard(table.put),
                update: guard(table.update),
                list: guard(table.list),
                delete: guard(table.delete),
                find: guard(table.find),
                findBy: guard(table.findBy),
            },
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async () => [] },
            addresses: { list: async () => [] },
            settings: { get: async () => ({ schemaVersion: 2, ads: { enabled: false, perChain: {} } }), put: async () => {} },
        },
    };
}

/**
 * One host as a shell builds it. `store` is the shared queue store; omitted,
 * the host gets its own adapter and state, which is the per-host negative control.
 */
function makeHost({ vault, broadcastTx, store }) {
    const tracker = trackerFor([...SIGNED_E.prevouts, ...SIGNED_F.prevouts], networks.regtest);
    const sdk = {
        encoder: { broadcastTx, getUTXOs: tracker.getUTXOs },
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: { get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }), list: () => [], chainIdFor: () => CHAIN },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        ...(store ? { broadcastQueueStore: store } : { broadcastQueueStorage: createBroadcastQueueStorage() }),
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return async (type, request) => host.handle({ type, request });
}

/**
 * Seed a signed transaction E queued before this worker started: the blob
 * holds its bytes and the vault its PendingTx reading 'queued'.
 */
function seedQueuedE(chromeStore, table) {
    chromeStore[KEY] = {
        queues: { [W]: [{ id: 'q-E', chainId: CHAIN, signedTxHex: SIGNED_E.txHex, summary: 'E', signedAt: 1, pendingTxId: 'p-E' }] },
        settlements: [],
    };
    table.rows.set('p-E', { id: 'p-E', status: 'queued', txHex: SIGNED_E.txHex, txid: null, createdAt: '2026-01-01T00:00:00.000Z' });
}

/**
 * Host 1 starts broadcasting E, the wallet locks (host 1's vault closes), and
 * the unlock builds host 2, which queues F. Returns the pieces to resolve and inspect.
 */
async function lockMidBroadcast({ shared }) {
    const chromeStore = stubChrome();
    const table = pendingTxTable();
    seedQueuedE(chromeStore, table);
    const store = shared ? createBroadcastQueueStore({ storage: createBroadcastQueueStorage() }) : undefined;
    const gate = deferred();
    const v1 = openVault(table);
    const h1 = makeHost({ vault: v1.vault, broadcastTx: vi.fn(() => gate.promise), store });
    await settle();
    const inFlight = h1('broadcast.queue.broadcast', { walletId: W, id: 'q-E' });
    await settle();
    // The broadcast path does real async work; under load 8 ticks can fall short, so wait for the state.
    await vi.waitFor(() => expect(table.rows.get('p-E').status).toBe('broadcasting'));

    v1.close();
    const v2 = openVault(table);
    const broadcastTx2 = vi.fn(async () => 'txid-second-send');
    const h2 = makeHost({ vault: v2.vault, broadcastTx: broadcastTx2, store });
    await settle();
    const f = await h2('broadcast.queue.enqueue', { walletId: W, chainId: CHAIN, signedTxHex: SIGNED_F.txHex, summary: 'F' });
    expect(f.ok).toBe(true);
    expect(chromeStore[KEY].queues[W].map((x) => x.signedTxHex)).toContain(SIGNED_F.txHex);
    return { chromeStore, table, store, gate, inFlight, h2, broadcastTx2 };
}

const storedHexes = (chromeStore) => (chromeStore[KEY]?.queues?.[W] ?? []).map((x) => x.signedTxHex);

afterEach(() => vi.unstubAllGlobals());

describe('broadcast queue across a lock and unlock', () => {
    it('negative control: a store per host loses the second host\'s entry to the late persist', async () => {
        const { chromeStore, gate, inFlight } = await lockMidBroadcast({ shared: false });
        gate.resolve('txid-E');
        await inFlight;
        await settle();
        expect(storedHexes(chromeStore)).not.toContain(SIGNED_F.txHex);
    });

    it('a late resolve on the torn-down host keeps the next host\'s save and settles E', async () => {
        const { chromeStore, table, gate, inFlight, h2 } = await lockMidBroadcast({ shared: true });
        gate.resolve('txid-E');
        const res = await inFlight;
        expect(res.ok).toBe(true);
        await settle();

        // F survives on disk, and E left both the disk and the next host's list.
        expect(storedHexes(chromeStore)).toContain(SIGNED_F.txHex);
        expect(storedHexes(chromeStore)).not.toContain(SIGNED_E.txHex);
        // Host 1's vault was closed, so the landed write is journaled, not lost.
        const journal = chromeStore[KEY].settlements;
        expect(journal.map((s) => s.pendingTxId)).toEqual(['p-E']);
        expect(journal[0].patch.status).toBe('broadcast');
        expect(table.rows.get('p-E').status).toBe('broadcasting');

        // Host 2's open vault drains the journal: E reads 'broadcast', never 'failed'.
        const list = await h2('broadcast.queue.list', { walletId: W });
        expect(list.result.map((x) => x.signedTxHex)).toEqual([SIGNED_F.txHex]);
        expect(table.rows.get('p-E').status).toBe('broadcast');
        expect(table.rows.get('p-E').txid).toBe('txid-E');
        expect(chromeStore[KEY].settlements).toEqual([]);
    });

    it('the next host neither re-sends nor discards E while the torn-down host still broadcasts it', async () => {
        const { table, gate, inFlight, h2, broadcastTx2 } = await lockMidBroadcast({ shared: true });
        const again = await h2('broadcast.queue.broadcast', { walletId: W, id: 'q-E' });
        expect(again.ok).toBe(false);
        expect(again.error.message).toMatch(/already being broadcast/);
        expect(broadcastTx2).not.toHaveBeenCalled();

        const discard = await h2('broadcast.queue.discard', { walletId: W, id: 'q-E' });
        expect(discard.ok).toBe(false);
        expect(discard.error.message).toMatch(/already being broadcast/);
        expect(table.rows.has('p-E')).toBe(true);
        const listed = await h2('broadcast.queue.list', { walletId: W });
        expect(listed.result.map((x) => x.signedTxHex)).toContain(SIGNED_E.txHex);

        gate.resolve('txid-E');
        await inFlight;
        await settle();
        await h2('broadcast.queue.list', { walletId: W });
        expect(table.rows.get('p-E').status).toBe('broadcast');
    });

    it('a refused discard keeps E listed when the in-flight broadcast then fails transiently', async () => {
        const { chromeStore, table, gate, inFlight, h2 } = await lockMidBroadcast({ shared: true });
        const discard = await h2('broadcast.queue.discard', { walletId: W, id: 'q-E' });
        expect(discard.ok).toBe(false);

        gate.reject(new Error('ECONNRESET'));
        expect((await inFlight).ok).toBe(false);
        await settle();

        // E is still queued on both surfaces, so the user can still act on it.
        const listed = await h2('broadcast.queue.list', { walletId: W });
        expect(listed.result.map((x) => x.signedTxHex)).toContain(SIGNED_E.txHex);
        expect(storedHexes(chromeStore)).toContain(SIGNED_E.txHex);
        expect(table.rows.get('p-E').status).toBe('queued');

        const again = await h2('broadcast.queue.discard', { walletId: W, id: 'q-E' });
        expect(again.result).toEqual({ discarded: true });
        expect(table.rows.has('p-E')).toBe(false);
        const after = await h2('broadcast.queue.list', { walletId: W });
        expect(after.result.map((x) => x.signedTxHex)).not.toContain(SIGNED_E.txHex);
    });

    it('a journal record the torn-down host writes during the next host\'s flush survives it', async () => {
        const chromeStore = stubChrome();
        const table = pendingTxTable();
        seedQueuedE(chromeStore, table);
        // D landed under an earlier closed vault, so its write is already owed.
        table.rows.set('p-D', { id: 'p-D', status: 'queued', txHex: 'hex-D', txid: null, createdAt: '2026-01-01T00:00:00.000Z' });
        chromeStore[KEY].settlements = [{ id: 's-D', walletId: W, pendingTxId: 'p-D', op: 'patch', patch: { status: 'broadcast', txid: 'txid-D' }, recordedAt: 1 }];
        const store = createBroadcastQueueStore({ storage: createBroadcastQueueStorage() });
        const gate = deferred();
        const v1 = openVault(table);
        const h1 = makeHost({ vault: v1.vault, broadcastTx: vi.fn(() => gate.promise), store });
        await settle();
        const inFlight = h1('broadcast.queue.broadcast', { walletId: W, id: 'q-E' });
        await settle();
        v1.close();

        // Host 2's flush parks on D's read while host 1 journals E's landing.
        const holdD = deferred();
        const v2 = openVault(table, { id: 'p-D', promise: holdD.promise });
        const h2 = makeHost({ vault: v2.vault, broadcastTx: vi.fn(), store });
        const listing = h2('broadcast.queue.list', { walletId: W });
        await settle();
        gate.resolve('txid-E');
        await inFlight;
        await settle();
        holdD.resolve();
        await listing;
        await settle();

        expect(table.rows.get('p-D').status).toBe('broadcast');
        expect(chromeStore[KEY].settlements.map((s) => s.pendingTxId)).toEqual(['p-E']);
        await h2('broadcast.queue.list', { walletId: W });
        expect(table.rows.get('p-E').status).toBe('broadcast');
    });

    it('a wipe that seals the shared store keeps the late resolve off the removed key', async () => {
        const { chromeStore, store, gate, inFlight } = await lockMidBroadcast({ shared: true });
        await sealBroadcastQueueStore(store);
        delete chromeStore[KEY];
        gate.resolve('txid-E');
        await inFlight;
        await settle();
        expect(chromeStore[KEY]).toBeUndefined();

        // The renewed store the shell builds after the wipe starts empty.
        const fresh = createBroadcastQueueStore({ storage: createBroadcastQueueStorage() });
        const h3 = makeHost({ vault: openVault(pendingTxTable()).vault, broadcastTx: vi.fn(), store: fresh });
        await settle();
        const list = await h3('broadcast.queue.list', { walletId: W });
        expect(list.result).toEqual([]);
    });
});
