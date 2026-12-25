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

// Open the queue on an older entry saved with only its first half while its
// record cannot be read. The record still holds the second half, which must be
// offered once the vault answers, and must go out exactly once.

import { describe, expect, it, vi } from 'vitest';
import { networks, Transaction } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStore } from '../../../packages/extension/src/background/broadcastQueueStore.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const COMMIT = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const COMMIT_ID = Transaction.fromHex(COMMIT.txHex).getId();
const REVEAL = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: '0002'.repeat(16), vout: 1 }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});
const REVEAL_ID = Transaction.fromHex(REVEAL.txHex).getId();

const FIRST_HALF_ENTRY = {
    id: 'A', chainId: CHAIN, signedTxHex: COMMIT.txHex, txid: COMMIT_ID, summary: 'Deploy', signedAt: 1, pendingTxId: 'p1',
};
const RECORD = {
    id: 'p1', chain: 'litecoin', network: 'regtest', fromAddress: ADDR, status: 'queued',
    txHex: COMMIT.txHex, txid: COMMIT_ID, revealTxHex: REVEAL.txHex, revealTxid: REVEAL_ID,
    createdAt: '2026-01-01T00:00:00.000Z',
};

/** Hold one record behind `gate`, which throws to refuse a call, and keep every version written. */
function recordTable(gate) {
    const rows = new Map([[RECORD.id, structuredClone(RECORD)]]);
    const writes = [];
    const write = (record) => { rows.set(record.id, structuredClone(record)); writes.push(structuredClone(record)); };
    const table = {
        get: async (id) => structuredClone(rows.get(id) ?? null),
        put: async (record) => write(record),
        update: async (id, decide) => {
            const next = decide(structuredClone(rows.get(id) ?? null));
            if (next == null) return false;
            write(next);
            return true;
        },
        list: async () => [...rows.values()].map((r) => structuredClone(r)),
        findBy: async (key, value) => [...rows.values()].filter((r) => r[key] === value).map((r) => structuredClone(r)),
        delete: async (id) => rows.delete(id),
    };
    const gated = Object.fromEntries(Object.entries(table)
        .map(([name, call]) => [name, async (...args) => { gate(name); return call(...args); }]));
    return { gated, writes, read: () => rows.get(RECORD.id) };
}

/** Boot hosts over one saved queue and one network that already holds the first half. */
function wallet(gate) {
    const { gated, writes, read } = recordTable(gate);
    const store = createBroadcastQueueStore({
        storage: { load: async () => ({ [W]: [structuredClone(FIRST_HALF_ENTRY)] }), save: async () => {}, clear: async () => {} },
    });
    const encoder = {
        broadcastTx: vi.fn(async (hex) => ({ txid: hex === COMMIT.txHex ? COMMIT_ID : REVEAL_ID })),
        getUTXOs: trackerFor([...COMMIT.prevouts, ...REVEAL.prevouts], networks.regtest).getUTXOs,
        getTxBlock: vi.fn(async (txid) => (txid === COMMIT_ID ? { block_height: 9 } : null)),
    };
    const sdk = { encoder, wallet: { getBitcoinNetwork: () => networks.regtest } };
    const boot = () => {
        const host = createBackgroundHost({
            vault: {
                pendingTxs: gated,
                wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
                accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
                addresses: { list: async () => [{ id: 'a', accountId: 'acct', chain: 'litecoin', network: 'regtest', address: ADDR }] },
                settings: { get: async () => ({}), put: async () => {} },
            },
            chainRegistry: {
                get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
                list: () => [],
                chainIdFor: () => CHAIN,
            },
            sdkRegistry: { get: () => sdk, for: () => sdk },
            signerPool: { get: () => null, has: () => false },
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStore: store,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const call = (type, request) => host.handle({ type, request: { walletId: W, ...request } });
        return {
            list: async () => (await call('broadcast.queue.list')).result,
            send: () => call('broadcast.queue.broadcast', { id: 'A' }),
        };
    };
    return { boot, writes, read, sent: () => encoder.broadcastTx.mock.calls.map(([hex]) => hex) };
}

/** Expect the second half on offer, send it, and expect it to have gone out once and alone. */
async function expectSecondHalfSentOnce(w, host) {
    const listed = await host.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: 'A', revealTxHex: REVEAL.txHex, revealTxid: REVEAL_ID });
    expect(w.read()).toMatchObject({ status: 'queued', revealTxHex: REVEAL.txHex });

    expect((await host.send()).ok).toBe(true);
    expect(await host.list()).toEqual([]);
    expect((await host.send()).ok).toBe(false);

    expect(w.sent()).toEqual([REVEAL.txHex]);
    expect(w.read()).toMatchObject({ status: 'broadcast', txid: REVEAL_ID });
    expect(w.writes.filter((r) => r.status === 'broadcast' && r.txid === COMMIT_ID)).toEqual([]);
}

describe('an entry saved with only its first half, opened while its record cannot be read', () => {
    it('offers and sends the second half once after the wallet locks during the first opening', async () => {
        let locked = false;
        const w = wallet((name) => {
            // Lock on the first record read, as another window would mid-list.
            if (name === 'get' && !w.unlocked) locked = true;
            if (locked) throw new Error('Vault is not open');
        });
        await w.boot().list();
        expect(locked).toBe(true);

        locked = false;
        w.unlocked = true;
        await expectSecondHalfSentOnce(w, w.boot());
    });

    it('offers and sends the second half once after every record read of the first opening fails', async () => {
        let failing = true;
        const w = wallet((name) => { if (failing && name === 'get') throw new Error('vault read failed'); });
        const host = w.boot();
        await host.list();

        failing = false;
        await expectSecondHalfSentOnce(w, host);
    });

    it('offers and sends the second half once after a single record read fails', async () => {
        let failures = 1;
        const w = wallet((name) => { if (name === 'get' && failures-- > 0) throw new Error('vault read failed'); });
        const host = w.boot();
        await host.list();

        await expectSecondHalfSentOnce(w, host);
    });
});
