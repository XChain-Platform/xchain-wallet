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

// Clear the token debit of a two-part send whose reveal was never sent only while a
// block holds another transaction that spent the commit coin the reveal needs.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Transaction } from 'bitcoinjs-lib';
import { isAdsDue, reconcileAdsReservation } from '../../../packages/core/src/flows/ads.js';
import { addressBalances, walletBalances } from '../../../packages/core/src/flows/balances.js';
import { reconcileNativePendingTxs } from '../../../packages/core/src/flows/nativePendingConfirmation.js';
import { unconfirmedPendingDeltas } from '../../../packages/core/src/flows/pendingDeltas.js';
import { dismissFailedPendingTx, livePendingTxs } from '../../../packages/core/src/flows/pendingTxFeed.js';
import { discardQueuedBroadcast, drainQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { pendingCopyFor } from '../../../packages/core/src/shared/routes/HistoryShared.jsx';
import { pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';

const CHAIN = 'bitcoin-regtest';
const OURS = 'bcrt1qours';
const HOUR = 3_600_000;
const rawTx = (parent, value, vout = 0) => {
    const tx = new Transaction();
    tx.addInput(Buffer.from(parent, 'hex').reverse(), vout);
    tx.addOutput(Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value);
    return { txHex: tx.toHex(), txid: tx.getId() };
};
const COMMIT = rawTx('aa'.repeat(32), 1_092);
const REVEAL = rawTx(COMMIT.txid, 546);
// Spend the reveal's own coin another way.
const RIVAL = rawTx(COMMIT.txid, 400);
// Spend the commit's change, which leaves the reveal's coin alone.
const CHANGE_SPEND = rawTx(COMMIT.txid, 300, 1);
const descriptor = { id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' };
const chainRegistry = { get: () => descriptor, descriptorFor: () => descriptor, chainIdFor: () => CHAIN };

const recordOf = (over) => ({
    ...createPendingTx({
        chain: 'bitcoin', network: 'regtest', fromAddress: OURS, toAddress: null, action: 'SEND', actionSummary: 'Send PEPE',
        psbtHex: '', tick: 'PEPE', amount: '1.25', balanceDebits: [{ tick: 'PEPE', amount: '1.25' }],
    }),
    id: 'pair', broadcastUnanswered: false, carrier: 'P2SH', ...over,
});
const queuedReveal = (over) => recordOf({
    status: 'queued', txid: REVEAL.txid, txHex: REVEAL.txHex, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid,
    commitLanded: true, commitTxid: COMMIT.txid, ...over,
});
// Hold the record the first send leaves when only its reveal is refused.
const refusedAtSubmit = () => recordOf({
    status: 'broadcast', txid: COMMIT.txid, txHex: COMMIT.txHex, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid, error: 'dust',
});
const spenderRecord = (tx, status = 'indexed') => recordOf({
    id: 'spender', status, txid: tx.txid, txHex: tx.txHex, tick: null, amount: null, balanceDebits: [],
});

async function world(record) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    await vault.pendingTxs.put(record);
    // Answer each block lookup from here: a height, null for no block, or an error to throw.
    const blocks = new Map([[COMMIT.txid, 700]]);
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(async () => { throw new Error('dust'); }),
            getUTXOs: async () => ({ utxos: [] }),
            getTxBlock: vi.fn(async (txid) => {
                const block = blocks.get(txid) ?? null;
                if (block instanceof Error) throw block;
                return typeof block === 'number' ? { block_height: block } : block;
            }),
        },
        getUnconfirmed: async () => [],
        getBalances: async () => ({ data: [{ tick: 'PEPE', quantity: '500', divisibility: 2 }], total: 1 }),
        getAddress: async () => ({ balances: { confirmed: '0.001', pending: '0' } }),
    };
    const sdkRegistry = { get: () => sdk };
    const read = { vault, chainRegistry, chainId: CHAIN, address: OURS, sdkRegistry };
    return {
        vault, sdk, blocks, read,
        /** Read as an open wallet does, an hour after the last read. */
        poll: async () => {
            vi.setSystemTime(Date.now() + HOUR);
            await reconcileNativePendingTxs({ ...read, opts: { probeMemo: new Map() } });
            const { tokens } = await addressBalances({ ...read, netPending: true });
            return tokens[0].quantity;
        },
        blocked: async () => unconfirmedPendingDeltas(await vault.pendingTxs.list(), { coin: 'bitcoin', network: 'regtest', source: OURS }),
        rows: async () => (await livePendingTxs({ vault, chainRegistry, chainId: CHAIN, address: OURS })).filter((r) => r.id === 'pair'),
        dismiss: () => dismissFailedPendingTx({ vault, pendingTxId: 'pair' }),
        record: () => vault.pendingTxs.get('pair'),
    };
}
const drain = ({ vault, sdk }) => drainQueuedBroadcast({ vault, chainRegistry, sdkRegistry: { get: () => sdk }, pendingTxId: 'pair' });
const remove = ({ vault }) => discardQueuedBroadcast({ vault, pendingTxId: 'pair' });
const HELD = [{ tick: 'PEPE', amount: '1.25' }];

/** Remove a queued reveal, then record a transaction spending `tx`'s coins. */
async function removedBeside(tx, status) {
    const w = await world(queuedReveal());
    await remove(w);
    await w.vault.pendingTxs.put(spenderRecord(tx, status));
    return w;
}
async function cleared() {
    const w = await removedBeside(RIVAL);
    w.blocks.set(RIVAL.txid, 701);
    expect(await w.poll()).toBe('500');
    return w;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-26T00:00:00.000Z') }); return () => vi.useRealTimers(); });

describe('a confirmed transaction that took the coin of a reveal never sent', () => {
    it.each([
        ['refused from the queue', () => queuedReveal(), drain],
        ['removed by the user', () => queuedReveal(), remove],
        ['refused on its first send', refusedAtSubmit, async () => {}],
    ])('clears the debit and lets the row go: reveal %s', async (_how, record, end) => {
        const w = await world(record());
        await end(w);
        expect(await w.poll()).toBe('375');
        await w.vault.pendingTxs.put(spenderRecord(RIVAL));
        w.blocks.set(RIVAL.txid, 701);
        expect(await w.poll()).toBe('500');
        expect(await w.blocked()).toEqual([]);

        const [row] = await w.rows();
        const entry = pendingTxToEntry({ chainId: CHAIN, address: OURS, pendingTx: row, ownAddresses: new Set([OURS]), observedAtMs: Date.now() });
        const state = pendingDisplayState(entry, Date.now());
        // Offer the Remove control, which only a failed row shows.
        expect(state).toBe('failed');
        expect(pendingCopyFor(state, entry).help).toBe('pending.detail.replacedElsewhereHelp');
        expect(row.chainConfirmed).toBe(false);

        expect(await w.dismiss()).toBe(true);
        expect(await w.rows()).toEqual([]);
        expect((await w.record()).revealTxHex).toBe(REVEAL.txHex);
        expect(await w.poll()).toBe('500');
    });

    it('clears it on the Home read too', async () => {
        const w = await removedBeside(RIVAL);
        w.blocks.set(RIVAL.txid, 701);
        const vault = {
            pendingTxs: w.vault.pendingTxs,
            wallets: { get: async () => ({ id: 'w1', importedKeys: [] }) },
            accounts: { findBy: async () => [{ id: 'acct', walletId: 'w1' }], list: async () => [{ id: 'acct', walletId: 'w1' }] },
            addresses: { list: async () => [{ id: 'a', accountId: 'acct', chain: 'bitcoin', network: 'regtest', address: OURS }] },
        };
        const home = await walletBalances({ ...w.read, vault, walletId: 'w1' });
        expect(home[CHAIN][0].balances.tokens[0].quantity).toBe('500');
    });

    it('still settles a donation the commit paid', async () => {
        const w = await cleared();
        const base = createDefaultSettings();
        await w.vault.settings.put({
            ...base,
            ads: {
                ...base.ads, currency: 'USD', queued: '30', sendAt: '25',
                reserved: { id: 'pair', fiat: '30', currency: 'USD', chainId: CHAIN, pendingTxId: 'pair', at: Date.now() },
            },
        });
        expect(isAdsDue(await reconcileAdsReservation({ vault: w.vault }))).toBe(false);
    });
});

describe('a debit that stays', () => {
    it.each([
        ['is only in the mempool', { status: 'broadcast' }, null],
        ['is only in the mempool, though its record reads confirmed', {}, null],
        ['gets an empty answer', {}, {}],
        ['gets an answer naming no block', {}, { block_height: 0 }],
        ['gets a failed lookup', {}, new Error('Encoder request timed out')],
    ])('while the other transaction %s', async (_name, { status }, answer) => {
        const w = await removedBeside(RIVAL, status);
        w.blocks.set(RIVAL.txid, answer);
        for (let i = 0; i < 3; i += 1) expect(await w.poll()).toBe('375');
        expect(w.sdk.encoder.getTxBlock).toHaveBeenCalledWith(RIVAL.txid);
        expect(await w.blocked()).toEqual(HELD);
        expect(await w.dismiss()).toBe(false);
    });

    it('while a confirmed payment spent only the change of the commit', async () => {
        const w = await removedBeside(CHANGE_SPEND);
        w.blocks.set(CHANGE_SPEND.txid, 701);
        expect(await w.poll()).toBe('375');
        expect(await w.blocked()).toEqual(HELD);
    });

    it('while the only record spending the coin is a copy of the reveal itself', async () => {
        const w = await removedBeside(REVEAL, 'failed');
        expect(await w.poll()).toBe('375');
    });

    it('while the reveal still waits in the queue', async () => {
        const w = await world(queuedReveal());
        await w.vault.pendingTxs.put(spenderRecord(RIVAL));
        w.blocks.set(RIVAL.txid, 701);
        expect(await w.poll()).toBe('375');
        expect((await w.record()).status).toBe('queued');
    });
});

describe('a spend that drops out of the chain', () => {
    it.each([
        ['listed', async () => {}],
        ['dismissed', async (w) => { expect(await w.dismiss()).toBe(true); }],
    ])('brings the debit and the row back: %s', async (_name, then) => {
        const w = await cleared();
        await then(w);
        w.blocks.set(RIVAL.txid, null);
        expect(await w.poll()).toBe('375');
        expect(await w.blocked()).toEqual(HELD);
        expect(await w.rows()).toMatchObject([{ status: 'broadcast', error: null, txid: COMMIT.txid }]);
        w.blocks.set(RIVAL.txid, 702);
        expect(await w.poll()).toBe('500');
    });

    it('is not read from a failed lookup', async () => {
        const w = await cleared();
        w.blocks.set(RIVAL.txid, new Error('Encoder request timed out'));
        expect(await w.poll()).toBe('500');
    });

    it('lets the reveal confirm after all', async () => {
        const w = await cleared();
        w.blocks.set(RIVAL.txid, null);
        w.blocks.set(REVEAL.txid, 702);
        await w.poll();
        await w.poll();
        expect(await w.record()).toMatchObject({ status: 'indexed', txid: REVEAL.txid });
    });
});
