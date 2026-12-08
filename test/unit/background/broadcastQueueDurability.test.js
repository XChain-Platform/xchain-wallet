// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Durability of the queued-broadcast surface, driven through the real host:
//
//   1. A renderer enqueue names no PendingTx, so the blob is its only copy,
//      and the route replies only once that write has landed.
//   2. Discarding a resumed claim retires its 'broadcasting' record, so the
//      spend stops netting and the next boot does not rebuild the row. A
//      broadcast of the same entry still in flight keeps its record.
//   3. The vault-backed rebuild runs while the blob is unreadable, writes
//      nothing back, and collapses into the blob copy once the read recovers.

import { describe, it, expect, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStorageAdapter } from '../../../packages/extension/src/background/broadcastQueueStorage.js';
import { createBroadcastQueueStore } from '../../../packages/extension/src/background/broadcastQueueStore.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-regtest';
const W = 'w1';
const A_ADDR = 'bcrt1qwallet-a';
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const SIGNED_ALT = signedTxFor({
    inputs: [{ type: 'p2wpkh' }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});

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

function deferred() {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
}

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

const record = (id, extra = {}) => ({
    id,
    chain: 'bitcoin',
    network: 'regtest',
    fromAddress: A_ADDR,
    action: 'SEND',
    actionSummary: `Send ${id}`,
    status: 'queued',
    txHex: SIGNED.txHex,
    txid: `tx-${id}`,
    error: 'ECONNREFUSED',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
});

/** A host whose vault can attribute A_ADDR to wallet W. */
function makeHost({ storage, pendingTxs = memCollection(), broadcastTx = vi.fn(), vault, queueStore, networkKind = 'regtest' } = {}) {
    const tracker = trackerFor(SIGNED.prevouts, networks.regtest);
    const sdk = {
        encoder: { broadcastTx, getUTXOs: tracker.getUTXOs },
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: vault ?? {
            pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (k, v) => (k === 'walletId' ? [{ id: `acct-${v}`, walletId: v }] : []) },
            addresses: { list: async () => [{
                id: 'addr-a', accountId: `acct-${W}`,
                chain: 'bitcoin', network: 'regtest', address: A_ADDR,
            }] },
            settings: { get: async () => ({ schemaVersion: 2, ads: { enabled: false, perChain: {} } }), put: async () => {} },
        },
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind }),
            list: () => [],
            chainIdFor: (coin, network) => (coin === 'bitcoin' && network === 'regtest' ? CHAIN : null),
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: storage ?? { load: async () => ({}), save: async () => {}, clear: async () => {} },
        ...(queueStore ? { broadcastQueueStore: queueStore } : {}),
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = async (type, request) => host.handle({ type, request });
    const list = async () => (await call('broadcast.queue.list', { walletId: W })).result;
    return { call, list, pendingTxs };
}

/** Storage whose read fails until `recover()`, over one blob both halves see. */
function flakyStorage(initial) {
    let readable = false;
    let backing = JSON.parse(JSON.stringify(initial));
    const saves = [];
    return {
        saves,
        recover: () => { readable = true; },
        adapter: {
            load: async () => {
                if (!readable) throw new Error('storage unreadable');
                return JSON.parse(JSON.stringify(backing));
            },
            save: async (snapshot) => {
                backing = JSON.parse(JSON.stringify(snapshot));
                saves.push(backing);
            },
            clear: async () => { backing = {}; },
        },
    };
}

describe('a renderer enqueue replies after its only durable copy is written', () => {
    it('holds the reply until the queue save resolves', async () => {
        const gate = deferred();
        const saveStarted = deferred();
        const saves = [];
        const storage = {
            load: async () => ({}),
            save: (snapshot) => {
                saves.push(JSON.parse(JSON.stringify(snapshot)));
                saveStarted.resolve();
                return gate.promise;
            },
            clear: async () => {},
        };
        const h = makeHost({ storage });

        let replied = false;
        const pending = h.call('broadcast.queue.enqueue', {
            walletId: W, chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: 'R',
        }).then((res) => { replied = true; return res; });
        await saveStarted.promise;
        await settle();

        expect(saves.at(-1)[W].map((e) => e.signedTxHex)).toEqual([SIGNED.txHex]);
        expect(replied).toBe(false);

        gate.resolve();
        const res = await pending;
        expect(res.ok).toBe(true);
        expect(res.result.signedTxHex).toBe(SIGNED.txHex);
        expect(res.result.persisted).toBe(true);
    });

    it('says persisted: false when the store refused the write, and still queues the entry', async () => {
        const storage = {
            load: async () => ({}),
            save: async () => { throw new Error('broadcast queue write refused: QUOTA_BYTES quota exceeded'); },
            clear: async () => {},
        };
        const h = makeHost({ storage });
        await settle();

        const res = await h.call('broadcast.queue.enqueue', {
            walletId: W, chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: 'R',
        });
        expect(res.ok).toBe(true);
        expect(res.result.persisted).toBe(false);
        expect((await h.list()).map((e) => e.signedTxHex)).toEqual([SIGNED.txHex]);
    });

    it('never writes the persisted flag into the stored entry', async () => {
        const saves = [];
        const storage = {
            load: async () => ({}),
            save: async (snapshot) => { saves.push(JSON.parse(JSON.stringify(snapshot))); },
            clear: async () => {},
        };
        const h = makeHost({ storage });
        await settle();

        await h.call('broadcast.queue.enqueue', { walletId: W, chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: 'R' });
        await h.call('broadcast.queue.enqueue', { walletId: W, chainId: CHAIN, signedTxHex: SIGNED_ALT.txHex, summary: 'S' });
        expect(saves.length).toBeGreaterThan(0);
        for (const entry of saves.at(-1)[W]) expect(entry).not.toHaveProperty('persisted');
        for (const entry of await h.list()) expect(entry).not.toHaveProperty('persisted');
    });
});

describe('discarding a resumed claim retires its record', () => {
    const claimed = async () => {
        const records = memCollection();
        await records.put(record('p1', { status: 'broadcasting' }));
        return records;
    };

    it('removes the broadcasting record, and a fresh worker does not rebuild the row', async () => {
        const records = await claimed();
        const h = makeHost({ pendingTxs: records });
        const [row] = await h.list();
        expect(row.resumedClaim).toBe(true);

        const res = await h.call('broadcast.queue.discard', { walletId: W, id: row.id });
        expect(res.result).toEqual({ discarded: true });
        expect(await records.get('p1')).toBeNull();

        const reopened = makeHost({ pendingTxs: records });
        expect(await reopened.list()).toEqual([]);
    });

    it('a discard the locked vault refused retires the claim once the vault reopens', async () => {
        const records = await claimed();
        const h = makeHost({ pendingTxs: records });
        const [row] = await h.list();
        const open = records.get;
        records.get = async () => { throw new Error('VaultStateError: vault is closed'); };

        await h.call('broadcast.queue.discard', { walletId: W, id: row.id });
        expect((await open('p1')).status).toBe('broadcasting');

        records.get = open;
        await h.list();
        expect(await records.get('p1')).toBeNull();
    });

    it('leaves the record to a broadcast of the same entry still in flight', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const gate = deferred();
        const h = makeHost({ pendingTxs: records, broadcastTx: vi.fn(() => gate.promise) });
        const [row] = await h.list();

        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: row.id });
        await vi.waitFor(async () => { expect((await records.get('p1')).status).toBe('broadcasting'); });
        const discard = await h.call('broadcast.queue.discard', { walletId: W, id: row.id });
        expect(discard.ok).toBe(false);
        expect(discard.error.message).toMatch(/already being broadcast/);
        expect((await records.get('p1')).status).toBe('broadcasting');

        gate.resolve('tx-p1');
        expect((await inFlight).ok).toBe(true);
        expect(await records.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-p1' });
    });
});

describe('the vault rebuild runs while the queue blob is unreadable', () => {
    const blobTwin = (extra = {}) => ({
        id: 'blob-1',
        chainId: CHAIN,
        signedTxHex: SIGNED.txHex,
        summary: 'Send p1',
        signedAt: 1,
        pendingTxId: 'p1',
        adsCommit: { chainId: CHAIN, donationIncluded: true },
        ...extra,
    });

    it('lists the vault record while the read fails, and writes nothing back', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = flakyStorage({ [W]: [blobTwin()] });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });

        const listed = await h.list();
        expect(listed.map((e) => e.pendingTxId)).toEqual(['p1']);
        await settle();
        expect(store.saves).toEqual([]);
    });

    it('collapses into the blob copy once the read recovers, keeping its ADS verdict', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = flakyStorage({ [W]: [blobTwin()] });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });
        const [degraded] = await h.list();

        store.recover();
        const recovered = await h.list();
        expect(recovered).toHaveLength(1);
        expect(recovered[0].id).toBe(degraded.id);
        expect(recovered[0].adsCommit).toEqual({ chainId: CHAIN, donationIncluded: true });
        await settle();
        expect(store.saves.at(-1)[W]).toHaveLength(1);
    });

    it('keeps retry backoff from a blob twin that has no ADS verdict', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const nextRetryAt = Date.now() + 60_000;
        const store = flakyStorage({
            [W]: [blobTwin({ adsCommit: undefined, retryAttempt: 4, nextRetryAt })],
        });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });
        await h.list();

        store.recover();
        const recovered = await h.list();
        expect(recovered).toHaveLength(1);
        expect(recovered[0]).toMatchObject({ retryAttempt: 4, nextRetryAt });
        await settle();
        expect(store.saves.at(-1)[W][0]).toMatchObject({ retryAttempt: 4, nextRetryAt });
    });

    it('does not adopt invalid retry backoff from a blob twin', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = flakyStorage({
            [W]: [blobTwin({ adsCommit: undefined, retryAttempt: '4', nextRetryAt: null })],
        });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });
        await h.list();

        store.recover();
        const [recovered] = await h.list();
        expect(recovered).not.toHaveProperty('retryAttempt');
        expect(recovered).not.toHaveProperty('nextRetryAt');
    });

    it('keeps the resumed-claim label across the recovery', async () => {
        const records = memCollection();
        await records.put(record('p1', { status: 'broadcasting' }));
        const store = flakyStorage({ [W]: [blobTwin()] });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });
        expect((await h.list())[0].resumedClaim).toBe(true);

        store.recover();
        const recovered = await h.list();
        expect(recovered).toHaveLength(1);
        expect(recovered[0].resumedClaim).toBe(true);
    });

    it('still merges a blob entry with no PendingTx by id alone', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const psbtLane = { id: 'psbt-1', chainId: CHAIN, signedTxHex: SIGNED_ALT.txHex, summary: 'PSBT', signedAt: 1 };
        const store = flakyStorage({ [W]: [psbtLane, blobTwin()] });
        const h = makeHost({ storage: store.adapter, pendingTxs: records });
        await h.list();

        store.recover();
        const ids = (await h.list()).map((e) => e.signedTxHex).sort();
        expect(ids).toEqual([SIGNED.txHex, SIGNED_ALT.txHex].sort());
    });
});

describe('a readable blob entry whose record reads broadcasting reloads as a resumed claim', () => {
    const blobEntry = {
        id: 'blob-1',
        chainId: CHAIN,
        signedTxHex: SIGNED.txHex,
        summary: 'Send p1',
        signedAt: 1,
        pendingTxId: 'p1',
        adsCommit: { chainId: CHAIN, donationIncluded: true },
    };
    const readableStorage = (initial) => {
        let backing = JSON.parse(JSON.stringify(initial));
        const saves = [];
        return {
            saves,
            adapter: {
                load: async () => JSON.parse(JSON.stringify(backing)),
                save: async (snapshot) => { backing = JSON.parse(JSON.stringify(snapshot)); saves.push(backing); },
                clear: async () => { backing = {}; },
            },
        };
    };

    it('labels the reloaded row once, saves the label, and a fresh worker keeps it', async () => {
        const records = memCollection();
        await records.put(record('p1', { status: 'broadcasting' }));
        const store = readableStorage({ [W]: [blobEntry] });
        const listed = await makeHost({ storage: store.adapter, pendingTxs: records }).list();
        expect(listed).toHaveLength(1);
        expect(listed[0]).toMatchObject({ id: 'blob-1', resumedClaim: true });
        await settle();
        expect(store.saves.at(-1)[W]).toEqual([expect.objectContaining({ id: 'blob-1', resumedClaim: true })]);

        const reopened = await makeHost({ storage: store.adapter, pendingTxs: records }).list();
        expect(reopened).toHaveLength(1);
        expect(reopened[0].resumedClaim).toBe(true);
    });

    it('leaves a reloaded row whose record reads queued unlabelled', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = readableStorage({ [W]: [blobEntry] });
        const listed = await makeHost({ storage: store.adapter, pendingTxs: records }).list();
        expect(listed).toHaveLength(1);
        expect(listed[0].resumedClaim).toBeUndefined();
    });

    it('labels the row a worker killed inside the network call left behind', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = readableStorage({ [W]: [blobEntry] });
        const dying = makeHost({ storage: store.adapter, pendingTxs: records, broadcastTx: vi.fn(() => new Promise(() => {})) });
        const [row] = await dying.list();
        void dying.call('broadcast.queue.broadcast', { walletId: W, id: row.id });
        await vi.waitFor(async () => { expect((await records.get('p1')).status).toBe('broadcasting'); });
        expect(store.saves.at(-1)?.[W]?.[0]?.resumedClaim).toBeUndefined();

        const fresh = await makeHost({ storage: store.adapter, pendingTxs: records }).list();
        expect(fresh).toHaveLength(1);
        expect(fresh[0].resumedClaim).toBe(true);
    });

    it('leaves the row unlabelled while a host built after a lock still broadcasts it', async () => {
        const records = memCollection();
        await records.put(record('p1'));
        const store = readableStorage({ [W]: [blobEntry] });
        const shared = createBroadcastQueueStore({ storage: store.adapter, prunedLedger: null });
        const gate = deferred();
        const torn = makeHost({ queueStore: shared, pendingTxs: records, broadcastTx: vi.fn(() => gate.promise) });
        const [row] = await torn.list();
        const inFlight = torn.call('broadcast.queue.broadcast', { walletId: W, id: row.id });
        await vi.waitFor(async () => { expect((await records.get('p1')).status).toBe('broadcasting'); });

        const rebuilt = await makeHost({ queueStore: shared, pendingTxs: records }).list();
        expect(rebuilt).toHaveLength(1);
        expect(rebuilt[0].resumedClaim).toBeUndefined();

        gate.resolve('tx-p1');
        expect((await inFlight).ok).toBe(true);
    });
});

describe('a resumed claim books its carried ADS verdict before retiring', () => {
    it.each([
        ['a successful retry', vi.fn(async () => ({ txid: 'tx-p1' }))],
        ['an already-on-network reply', vi.fn(async () => { throw new Error('txn-already-known'); })],
    ])('%s', async (_label, broadcastTx) => {
        const writes = [];
        let blob;
        const storage = createBroadcastQueueStorageAdapter({
            read: async () => ({ ok: true, blob: JSON.parse(JSON.stringify(blob)) }),
            write: async (next) => { blob = JSON.parse(JSON.stringify(next)); writes.push(blob); },
            remove: async () => { blob = undefined; },
        });
        const queued = {
            id: 'blob-1', chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: 'Send p1', signedAt: 1,
            pendingTxId: 'p1', resumedClaim: true,
            adsCommit: { chainId: CHAIN, donationIncluded: true, donatedFiat: '25', currency: 'USD' },
        };
        await storage.save({ [W]: [queued] });
        await storage.saveSettlements([]);
        expect(writes.at(-1).queues[W]).toEqual([queued]);

        const terminal = deferred();
        const records = memCollection();
        await records.put(record('p1', { status: 'broadcasting' }));
        const update = records.update;
        records.update = async (id, decide) => {
            const next = decide(await records.get(id));
            if (next?.status === 'broadcast') await terminal.promise;
            return update(id, () => next);
        };
        let settings = {
            schemaVersion: 2,
            ads: { perTransaction: '0.05', sendAt: '25', queued: '30', donated: '0', donationCount: 0, currency: 'USD' },
        };
        const put = vi.fn(async (next) => { settings = JSON.parse(JSON.stringify(next)); });
        const vault = {
            pendingTxs: records,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (k, v) => (k === 'walletId' ? [{ id: `acct-${v}`, walletId: v }] : []) },
            addresses: { list: async () => [{
                id: 'addr-a', accountId: `acct-${W}`,
                chain: 'bitcoin', network: 'regtest', address: A_ADDR,
            }] },
            settings: { get: async () => JSON.parse(JSON.stringify(settings)), put },
        };
        const h = makeHost({ storage, vault, broadcastTx, networkKind: 'mainnet' });
        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: 'blob-1' });

        await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
        expect((await records.get('p1')).status).toBe('broadcasting');
        terminal.resolve();
        expect((await inFlight).ok).toBe(true);
        expect(put).toHaveBeenCalledTimes(1);
        expect(settings.ads).toMatchObject({ queued: '5.05', donated: '25', donationCount: 1 });
    });
});

describe('a wallet removed while the queue blob is unreadable stays removed', () => {
    const GONE = 'w-gone';
    const queued = (id) => ({ id, chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: id, signedAt: 1 });

    /** A vault `removeWallet` can walk, holding wallets W and GONE. */
    async function removableVault() {
        const wallets = memCollection();
        await wallets.put({ id: W, importedKeys: [] });
        await wallets.put({ id: GONE, importedKeys: [] });
        return {
            wallets,
            accounts: memCollection(),
            addresses: memCollection(),
            pendingTxs: memCollection(),
            pendingAirdrops: memCollection(),
            pendingDeploys: memCollection(),
            multisigSigningSessions: memCollection(),
            coSignerAccounts: memCollection(),
            watchlistEntries: memCollection(),
            priceAlerts: memCollection(),
            gatedKeys: memCollection(),
            autopayOrders: memCollection(),
            signers: memCollection(),
            connectedSites: memCollection(),
            settings: { get: async () => ({ schemaVersion: 2, ads: { enabled: false, perChain: {} } }), put: async () => {} },
        };
    }

    it('drops the removed wallet from the blob once the read recovers', async () => {
        const store = flakyStorage({ [GONE]: [queued('G')], [W]: [queued('K')] });
        const h = makeHost({ storage: store.adapter, vault: await removableVault() });
        await h.call('wallet.remove', { walletId: GONE });

        store.recover();
        await h.list();
        await settle();
        expect(store.saves.at(-1)).toEqual({ [W]: [queued('K')] });
        expect((await h.call('broadcast.queue.list', { walletId: GONE })).result).toEqual([]);
    });

    it('keeps the removal out of the write-back of entries queued during the outage', async () => {
        const store = flakyStorage({ [GONE]: [queued('G')], [W]: [queued('K')] });
        const h = makeHost({ storage: store.adapter, vault: await removableVault() });
        await h.call('wallet.remove', { walletId: GONE });
        const parked = await h.call('broadcast.queue.enqueue', { walletId: W, chainId: CHAIN, signedTxHex: SIGNED_ALT.txHex });
        expect(parked.result.persisted).toBe(false);

        store.recover();
        await h.list();
        await settle();
        const saved = store.saves.at(-1);
        expect(Object.keys(saved)).toEqual([W]);
        expect(saved[W].map((e) => e.signedTxHex)).toEqual([SIGNED.txHex, SIGNED_ALT.txHex]);
    });

    it('drops the removed wallet from the recovered journal', async () => {
        let readable = false;
        const saved = [];
        const storage = {
            load: async () => {
                if (!readable) throw new Error('storage unreadable');
                return { [W]: [queued('K')] };
            },
            loadSettlements: async () => [
                { id: 's-gone', walletId: GONE, pendingTxId: 'p-gone', op: 'patch', patch: { status: 'broadcast' } },
                { id: 's-kept', walletId: W, pendingTxId: 'p-kept', op: 'patch', patch: { status: 'broadcast' } },
            ],
            save: async () => {},
            saveSettlements: async (owed) => { saved.push(owed.map((s) => s.id)); },
            clear: async () => {},
        };
        const vault = await removableVault();
        vault.pendingTxs.get = async () => { throw new Error('VaultStateError: vault is closed'); };
        vault.pendingTxs.update = async () => { throw new Error('VaultStateError: vault is closed'); };
        const h = makeHost({ storage, vault });
        await h.call('wallet.remove', { walletId: GONE });

        readable = true;
        await h.list();
        await settle();
        expect(saved.length).toBeGreaterThan(0);
        expect(saved.at(-1)).toEqual(['s-kept']);
    });
});
