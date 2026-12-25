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

// Read what an earlier release left behind: its queued reveals and its open commit
// records. The fixture holds the bytes that release's own writers stored.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { flows } from '@xchain-wallet/core';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStorage } from '../../../packages/extension/src/background/broadcastQueueStorage.js';
import { dismissFailedPendingTx, pruneConfirmedPendingTxs } from '../../../packages/core/src/flows/pendingTxFeed.js';
import {
    clearPendingCommit,
    listPendingCommits,
    recordPendingCommit,
} from '../../../packages/core/src/shared/utils/envelopeRecoveryMemory.js';
import { trackerFor } from '../../helpers/signedTx.js';

const OLD = JSON.parse(readFileSync(new URL('./oldReleaseState.fixture.json', import.meta.url), 'utf8'));
const CHAIN = 'litecoin-regtest';
const W = 'w1';
const { commit: COMMIT, reveal: REVEAL } = OLD;

function memCollection(record) {
    const m = new Map([[record.id, structuredClone(record)]]);
    const copy = (v) => (v == null ? null : structuredClone(v));
    return {
        get: async (id) => copy(m.get(id)),
        put: async (rec) => { m.set(rec.id, copy(rec)); },
        update: async (id, decide) => {
            const next = decide(copy(m.get(id)));
            if (next == null) return false;
            m.set(id, copy(next));
            return true;
        },
        list: async () => [...m.values()].map(copy),
        delete: async (id) => m.delete(id),
        findBy: async (k, v) => [...m.values()].filter((r) => r[k] === v).map(copy),
    };
}

function stubLocalStorage(stored) {
    const items = new Map(Object.entries(stored));
    vi.stubGlobal('localStorage', {
        get length() { return items.size; },
        key: (i) => [...items.keys()][i] ?? null,
        getItem: (k) => items.get(k) ?? null,
        setItem: (k, v) => { items.set(k, String(v)); },
        removeItem: (k) => { items.delete(k); },
    });
    return items;
}

/** Boot a host over the stored state; `state.listed` holds the coins the tracker reports. */
function boot({ record, stored }, { listed = [], broadcastTx = async () => ({}) } = {}) {
    stubLocalStorage(stored);
    const pendingTxs = memCollection(record);
    const state = { listed };
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(broadcastTx),
            getUTXOs: (address) => trackerFor(state.listed, networks.regtest).getUTXOs(address),
            getTxBlock: async () => ({}),
        },
        getUnconfirmed: async () => [],
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'a', accountId: `acct-${W}`, chain: 'litecoin', network: 'regtest', address: record.fromAddress }] },
            settings: { get: async () => ({}), put: async () => {} },
        },
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
            list: () => [],
            chainIdFor: (coin, network) => (coin === 'litecoin' && network === 'regtest' ? CHAIN : null),
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: createBroadcastQueueStorage(),
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const list = async () => (await host.handle({ type: 'broadcast.queue.list', request: { walletId: W } })).result;
    const onEntry = async (type) => {
        const [entry] = await list();
        return host.handle({ type, request: { walletId: W, id: entry.id } });
    };
    return {
        list,
        state,
        vault: { pendingTxs },
        send: () => onEntry('broadcast.queue.broadcast'),
        remove: () => onEntry('broadcast.queue.discard'),
        record: () => pendingTxs.get(record.id),
        sent: () => sdk.encoder.broadcastTx.mock.calls.map(([hex]) => hex),
    };
}

/** Run `step` past the retry pause a refused send leaves on the entry. */
async function afterPause(step) {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    try { return await step(); } finally { clock.mockRestore(); }
}

const holdsReveal = (record) => [record?.txHex, record?.revealTxHex].includes(REVEAL.txHex);

afterEach(() => { vi.unstubAllGlobals(); });

describe('a queued two-transaction action written by the old release', () => {
    it('carries none of the fields this release adds', () => {
        for (const { record } of [OLD.landed, OLD.pair]) expect(record).not.toHaveProperty('revealKept');
        expect(OLD.landed.record).not.toHaveProperty('revealTxHex');
        expect(OLD.landed.record).not.toHaveProperty('revealRetired');
    });

    it.each([
        ['a reveal, from the saved queue', OLD.landed, [REVEAL.txHex]],
        ['a reveal, from the vault alone', { ...OLD.landed, stored: {} }, [REVEAL.txHex]],
        ['a pair, from the saved queue', OLD.pair, [COMMIT.txHex, REVEAL.txHex]],
        ['a pair, from the vault alone', { ...OLD.pair, stored: {} }, [COMMIT.txHex, REVEAL.txHex]],
    ])('is still sent: %s', async (_name, state, bytes) => {
        const h = boot(state, { listed: [...COMMIT.prevouts, ...REVEAL.prevouts] });

        const res = await h.send();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.sent()).toEqual(bytes);
        expect(await h.list()).toEqual([]);
        expect(await h.record()).toMatchObject({ status: 'broadcast', commitLanded: true });
    });

    it('waits while its commit output is not listed, and is sent after', async () => {
        const h = boot(OLD.landed);

        expect((await h.send()).error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(h.sent()).toEqual([]);
        expect(await h.list()).toEqual([expect.objectContaining({ signedTxHex: REVEAL.txHex })]);

        h.state.listed = REVEAL.prevouts;
        expect((await afterPause(() => h.send())).ok).toBe(true);
        expect(h.sent()).toEqual([REVEAL.txHex]);
    });

    it('waits when a node has not seen its commit', async () => {
        const h = boot(OLD.landed, {
            listed: REVEAL.prevouts, broadcastTx: async () => { throw new Error('missing inputs'); },
        });
        expect((await h.send()).error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);
        expect(await h.list()).toHaveLength(1);
        expect(await h.record()).toMatchObject({ status: 'queued', txHex: REVEAL.txHex });
    });

    it.each([['a reveal', OLD.landed], ['a pair', OLD.pair]])('keeps its signed reveal after Remove: %s', async (_name, state) => {
        const h = boot(state);
        expect((await h.remove()).result).toEqual({ discarded: true });
        expect(await h.list()).toEqual([]);
        expect(holdsReveal(await h.record())).toBe(true);
    });

    it('keeps its signed reveal after a dismissal and after the confirmed records are pruned', async () => {
        const failed = boot({ record: { ...OLD.pair.record, status: 'failed' }, stored: {} });
        expect(await dismissFailedPendingTx({ vault: failed.vault, pendingTxId: OLD.pair.record.id })).toBe(true);
        expect(holdsReveal(await failed.record())).toBe(true);

        const removed = boot({
            record: {
                ...OLD.landed.record, status: 'indexed', txid: COMMIT.txid, revealRetired: true,
                chainConfirmed: true, confirmedAt: '2025-01-01T00:00:00.000Z',
            },
            stored: {},
        });
        expect(await pruneConfirmedPendingTxs({ vault: removed.vault })).toEqual([]);
        expect(holdsReveal(await removed.record())).toBe(true);
    });
});

describe('an open commit record written by the old release', () => {
    const [saved] = JSON.parse(OLD.recovery['xc:envelopeCommits']);
    const other = { ...saved, commitTxid: 'dd'.repeat(32), createdAt: saved.createdAt + 1 };

    it('is still read from localStorage once a web host is running, and closes only by its own coin', async () => {
        boot({ ...OLD.landed, stored: OLD.recovery });
        expect(await listPendingCommits()).toEqual([saved]);

        await recordPendingCommit(other);
        expect((await listPendingCommits()).map((r) => r.commitTxid)).toEqual([saved.commitTxid, other.commitTxid]);
        await clearPendingCommit(other.commitTxid, other.commitVout);
        expect(JSON.parse(localStorage.getItem('xc:envelopeCommits'))).toEqual([saved]);

        await clearPendingCommit(saved.commitTxid, saved.commitVout);
        expect(await listPendingCommits()).toEqual([]);
    });
});
