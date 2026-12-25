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

// Leave a signed reveal an earlier release gave up on exactly as it was stored, so a
// later release can still offer it. Both fixtures hold records that release wrote.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStorage } from '../../../packages/extension/src/background/broadcastQueueStorage.js';
import { addressBalances } from '../../../packages/core/src/flows/balances.js';
import { drainQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { trackerFor } from '../../helpers/signedTx.js';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const P2WSH = read('./droppedReveals.fixture.json');
const TAPROOT = read('./strandedTaproot.fixture.json');
const W = 'w1';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const shapesOf = (carrier, coin, { commit, reveal }, kinds) => Object.entries(kinds)
    .map(([kind, { record, stored }]) => [`${carrier} ${kind}`, { coin, commit, reveal, record, stored }]);
const SHAPES = [
    ...shapesOf('P2WSH', 'litecoin', P2WSH, P2WSH.releases['8182298cf']),
    ...shapesOf('Taproot', 'bitcoin', TAPROOT, TAPROOT.dropped),
];

function stubLocalStorage(stored = {}) {
    const items = new Map(Object.entries(stored));
    vi.stubGlobal('localStorage', {
        get length() { return items.size; },
        key: (i) => [...items.keys()][i] ?? null,
        getItem: (k) => items.get(k) ?? null,
        setItem: (k, v) => { items.set(k, String(v)); },
        removeItem: (k) => { items.delete(k); },
    });
}

/** Hold one stored profile; each `open()` starts a new host on a vault read from disk. */
async function profile({ coin, commit, reveal, record, stored }, { unspent = true } = {}) {
    stubLocalStorage(stored);
    const chainId = `${coin}-regtest`;
    const backend = new InMemoryBackend();
    const openVault = async () => {
        const vault = new Vault({ backend, masterKey: new Uint8Array(32).fill(7) });
        await vault.open();
        return vault;
    };
    await (await openVault()).pendingTxs.put(record);
    const mined = new Set();
    // List the coin the reveal spends whatever address is asked about.
    const coins = async (address) => {
        if (!unspent) return { utxos: [] };
        if (reveal.prevouts) return trackerFor(reveal.prevouts, networks.regtest).getUTXOs(address);
        return { utxos: [{ ...TAPROOT.coin, txid: commit.txid }] };
    };
    const broadcastTx = vi.fn(async () => ({}));
    const sdk = {
        encoder: {
            broadcastTx,
            getUTXOs: coins,
            getTxBlock: async (txid) => (mined.has(txid) ? { block_height: 94474 } : null),
        },
        getUnconfirmed: async () => [],
        getBalances: async () => ({ data: [], total: 0 }),
        getAddress: async () => ({ balances: { confirmed: '0.001', pending: '0' } }),
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const sdkRegistry = { get: () => sdk, for: () => sdk };
    const chainRegistry = {
        get: () => ({ id: chainId, coin, networkKind: 'regtest' }),
        descriptorFor: () => ({ id: chainId, coin, networkKind: 'regtest' }),
        list: () => [],
        chainIdFor: () => chainId,
    };
    const open = async () => {
        const vault = await openVault();
        const host = createBackgroundHost({
            vault: {
                pendingTxs: vault.pendingTxs,
                wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
                accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
                addresses: { list: async () => [{ id: 'a', accountId: `acct-${W}`, chain: coin, network: 'regtest', address: record.fromAddress }] },
                settings: { get: async () => ({}), put: async () => {} },
            },
            chainRegistry,
            sdkRegistry,
            signerPool: { get: () => null, has: () => false },
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStorage: createBroadcastQueueStorage(),
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const call = (type, request) => host.handle({ type, request });
        return {
            queue: async () => (await call('broadcast.queue.list', { walletId: W })).result,
            history: async () => (await call('pendingTxs.forAddress', { chainId, address: record.fromAddress })).result,
            send: (id) => call('broadcast.queue.broadcast', { walletId: W, id }),
            remove: (id) => call('broadcast.queue.discard', { walletId: W, id }),
            balances: () => addressBalances({
                vault, chainRegistry, chainId, address: record.fromAddress, sdkRegistry, netPending: true,
            }),
            drain: () => drainQueuedBroadcast({ vault, sdkRegistry, chainRegistry, pendingTxId: record.id }),
        };
    };
    return { open, mined, broadcastTx, records: async () => (await openVault()).pendingTxs.list() };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-26T00:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('covers the three shapes and their confirmed forms for both carriers', () => {
    const kinds = ['pair', 'queued', 'queuedConfirmed', 'submitted', 'submittedConfirmed'];
    expect(SHAPES.map(([name]) => name).sort())
        .toEqual(['P2WSH', 'Taproot'].flatMap((carrier) => kinds.map((kind) => `${carrier} ${kind}`)).sort());
});

describe.each(SHAPES)('a reveal the earlier release stranded: %s', (_name, shape) => {
    const { record, commit, reveal } = shape;

    it('still holds its signed bytes and carries nothing this release adds', () => {
        expect([record.txHex, record.revealTxHex]).toContain(reveal.txHex);
        for (const field of ['revealKept', 'commitConfirmed', 'broadcastUnanswered']) expect(record).not.toHaveProperty(field);
    });

    it.each([['unspent', true], ['spent', false]])('is unchanged by listings, a drain, a send, a Remove and restarts while its coin is %s', async (_coin, unspent) => {
        const p = await profile(shape, { unspent });
        for (const wait of [MINUTE, MINUTE, 40 * DAY]) {
            const h = await p.open();
            for (let round = 0; round < 2; round += 1) {
                expect(await h.queue()).toEqual([]);
                await h.history();
                await h.balances();
                vi.setSystemTime(Date.now() + MINUTE + 1_000);
            }
            await expect(h.drain()).rejects.toThrow(/is not queued/);
            expect((await h.send(record.id)).ok).toBe(false);
            await h.remove(record.id);
            expect(await p.records()).toEqual([record]);
            vi.setSystemTime(Date.now() + wait);
        }
        expect(p.broadcastTx).not.toHaveBeenCalled();
    });

    it('gains at most the commit stamp once its commit is mined, and is never given up', async () => {
        const p = await profile(shape);
        p.mined.add(commit.txid);
        for (let opening = 0; opening < 2; opening += 1) {
            vi.setSystemTime(Date.now() + 20 * DAY);
            const h = await p.open();
            await h.history();
            await h.balances();
            expect(await h.queue()).toEqual([]);
        }
        const [{ commitConfirmed: _stamp, ...kept }] = await p.records();
        expect(kept).toEqual(record);
        expect(p.broadcastTx).not.toHaveBeenCalled();
    });
});
