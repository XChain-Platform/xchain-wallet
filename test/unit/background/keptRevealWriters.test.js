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

// Run Remove beside the other writers of the same record on a real Vault, and
// check which signed bytes, stamps and statuses survive.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { flows } from '@xchain-wallet/core';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { discardQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import {
    dismissFailedPendingTx,
    livePendingTxs,
    pruneConfirmedPendingTxs,
} from '../../../packages/core/src/flows/pendingTxFeed.js';
import {
    markPendingTxIndexed,
    markPendingTxMempoolSeen,
} from '../../../packages/core/src/notifications/pendingTxBridge.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { signedReveal } from '../../helpers/carrierReveal.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const COMMIT = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const REVEAL = signedReveal({ encoding: 'P2WSH' });
const COMMIT_TXID = REVEAL.prevouts[0].prevTxHash;
const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: () => CHAIN,
};

const recordOf = (extra) => ({
    ...createPendingTx({
        chain: 'litecoin', network: 'regtest', fromAddress: ADDR, toAddress: null,
        action: 'DEPLOY', actionSummary: 'Deploy', psbtHex: 'psbt',
    }),
    id: 'p1',
    ...extra,
});
const pairRecord = (extra) => recordOf({
    status: 'queued', txHex: COMMIT.txHex, txid: COMMIT_TXID, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid, ...extra,
});

/** Open a real vault whose saves take a few turns, as an encrypted write does. */
async function openVault(...records) {
    const backend = new InMemoryBackend();
    const save = backend.save.bind(backend);
    let delay = 0;
    backend.save = async (...args) => {
        if (delay) await new Promise((resolve) => { setTimeout(resolve, delay); });
        return save(...args);
    };
    const vault = new Vault({ backend, masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    for (const record of records) await vault.pendingTxs.put(record);
    delay = 5;
    return { vault, backend };
}

const listed = (vault) => livePendingTxs({ vault, chainRegistry, chainId: CHAIN });
const holdsReveal = (record) => [record?.txHex, record?.revealTxHex].includes(REVEAL.txHex);

/** Run `other` once, right after the first (or `nth`) `read` has taken its copy. */
function interleave(collection, read, other, nth = 1) {
    const real = collection[read].bind(collection);
    let reads = 0;
    collection[read] = async (...args) => {
        const copy = await real(...args);
        reads += 1;
        if (reads === nth) await other();
        return copy;
    };
}

const CONFIRMED = {
    status: 'indexed', txid: REVEAL.txid, chainConfirmed: true, confirmedBlockIndex: 5, confirmedAt: expect.any(String),
};
const TRACKERS = [
    {
        tracker: 'commit confirmation',
        read: 'findBy',
        mark: (vault) => markPendingTxIndexed(vault, COMMIT_TXID, { inclusion: { blockIndex: 5 } }),
        stamp: { commitConfirmed: true, confirmedAt: null },
    },
    {
        tracker: 'reveal confirmation',
        read: 'list',
        mark: (vault) => markPendingTxIndexed(vault, REVEAL.txid, { inclusion: { blockIndex: 5 } }),
        stamp: CONFIRMED,
    },
    {
        tracker: 'mempool sighting',
        read: 'findBy',
        mark: (vault) => markPendingTxMempoolSeen(vault, COMMIT_TXID),
        stamp: { mempoolSeenAt: expect.any(String) },
    },
];

const REMOVALS = [
    {
        removal: 'Remove of a queued pair',
        record: () => pairRecord(),
        remove: (vault) => discardQueuedBroadcast({ vault, pendingTxId: 'p1' }),
        left: { status: 'failed', revealKept: true },
    },
    {
        removal: 'Remove of a queued reveal whose commit landed',
        record: () => recordOf({
            status: 'queued', txHex: REVEAL.txHex, txid: COMMIT_TXID, commitLanded: true, commitTxid: COMMIT_TXID,
        }),
        remove: (vault) => discardQueuedBroadcast({ vault, pendingTxId: 'p1' }),
        left: { status: 'broadcast', revealRetired: true },
        // Expect no refusal text on a reveal a block holds.
        confirmedLeft: { error: null },
    },
    {
        removal: 'dismissal of a failed pair',
        record: () => pairRecord({ status: 'failed', error: 'refused' }),
        remove: (vault) => dismissFailedPendingTx({ vault, pendingTxId: 'p1' }),
        left: { status: 'failed', revealKept: true },
    },
];

const CASES = REMOVALS.flatMap((r) => TRACKERS.map((t) => ({
    ...r, ...t, left: (t.stamp === CONFIRMED && r.confirmedLeft) || r.left,
})));

describe.each(CASES)('$removal beside a $tracker', ({ record, remove, left, read, mark, stamp }) => {
    const check = async (vault) => {
        const kept = await vault.pendingTxs.get('p1');
        expect(kept).toMatchObject({ ...left, ...stamp });
        expect(holdsReveal(kept)).toBe(true);
        if (left.revealKept) expect(await listed(vault)).toEqual([]);
    };

    it('keeps the stamp when the removal writes last', async () => {
        const { vault } = await openVault(record());
        interleave(vault.pendingTxs, 'get', () => mark(vault));
        expect(await remove(vault)).toBe(true);
        await check(vault);
    });

    it('keeps the removal when the tracker writes last', async () => {
        const { vault } = await openVault(record());
        interleave(vault.pendingTxs, read, () => remove(vault));
        await mark(vault);
        await check(vault);
    });
});

describe.each(TRACKERS.filter((t) => t.stamp !== CONFIRMED))('a removed record with no reveal beside a $tracker', ({ read, mark }) => {
    it.each([
        ['queued', (vault) => discardQueuedBroadcast({ vault, pendingTxId: 'p1' })],
        ['failed', (vault) => dismissFailedPendingTx({ vault, pendingTxId: 'p1' })],
    ])('stays deleted when it was %s and the tracker writes last', async (status, remove) => {
        const { vault } = await openVault(recordOf({ status, txHex: COMMIT.txHex, txid: COMMIT_TXID }));
        interleave(vault.pendingTxs, read, () => remove(vault));
        expect(await mark(vault)).toBe(false);
        expect(await vault.pendingTxs.get('p1')).toBeNull();
    });
});

describe('a removed replacement beside the confirmation of its original', () => {
    const original = () => recordOf({
        id: 'orig', status: 'broadcast', txid: 'dd'.repeat(32), rbfReplacement: COMMIT_TXID,
    });
    const confirmWhileRemoving = async (replacement) => {
        const { vault } = await openVault(original(), replacement);
        // Remove after the second list, which finds the replacements.
        interleave(vault.pendingTxs, 'list', () => discardQueuedBroadcast({ vault, pendingTxId: 'p1' }), 2);
        await markPendingTxIndexed(vault, 'dd'.repeat(32));
        return vault.pendingTxs.get('p1');
    };

    it('stays out of the list while its reveal is kept', async () => {
        expect(await confirmWhileRemoving(pairRecord())).toMatchObject({ status: 'failed', revealKept: true });
    });

    it('stays deleted when it holds no reveal', async () => {
        const plain = recordOf({ status: 'queued', txHex: COMMIT.txHex, txid: COMMIT_TXID });
        expect(await confirmWhileRemoving(plain)).toBeNull();
    });
});

describe('a commit confirmation beside the send of its reveal', () => {
    it('leaves the record pending when the send names it by its reveal first', async () => {
        const { vault } = await openVault(pairRecord());
        interleave(vault.pendingTxs, 'findBy', () => vault.pendingTxs.update('p1', (r) => ({
            ...r, status: 'broadcast', txid: REVEAL.txid, txHex: REVEAL.txHex, commitLanded: true, commitTxid: COMMIT_TXID,
        })));
        await markPendingTxIndexed(vault, COMMIT_TXID, { inclusion: { blockIndex: 5 } });
        expect(await vault.pendingTxs.get('p1')).toMatchObject({
            status: 'broadcast', txid: REVEAL.txid, commitConfirmed: true, confirmedAt: null,
        });
    });
});

describe('Remove beside a tracker pass on the same record', () => {
    it.each([
        ['commit', COMMIT_TXID, { status: 'failed', commitConfirmed: true }],
        ['reveal', REVEAL.txid, CONFIRMED],
    ])('keeps the signed reveal when a %s confirmation waiting to be written is overtaken', async (_leg, txid, stamp) => {
        const { vault } = await openVault(pairRecord(), recordOf({ id: 'other' }));
        // Hold the write slot, so the confirmation and Remove both read before either writes.
        const busy = vault.pendingTxs.put(recordOf({ id: 'other', actionSummary: 'x' }));
        const marking = markPendingTxIndexed(vault, txid, { inclusion: { blockIndex: 5 } });
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
        await Promise.all([marking, discardQueuedBroadcast({ vault, pendingTxId: 'p1' }), busy]);
        const kept = await vault.pendingTxs.get('p1');
        expect(holdsReveal(kept)).toBe(true);
        expect(kept).toMatchObject({ revealKept: true, ...stamp });
    });

    it('keeps the signed reveal when the tracker writes last', async () => {
        for (const mark of [markPendingTxIndexed, markPendingTxMempoolSeen]) {
            const { vault } = await openVault(pairRecord(), recordOf({ id: 'other' }));
            const busy = vault.pendingTxs.put(recordOf({ id: 'other', actionSummary: 'x' }));
            const removing = discardQueuedBroadcast({ vault, pendingTxId: 'p1' });
            const marking = mark(vault, COMMIT_TXID);
            await Promise.all([busy, removing, marking]);
            const kept = await vault.pendingTxs.get('p1');
            expect(holdsReveal(kept)).toBe(true);
            expect(kept.revealKept).toBe(true);
        }
    });

    it('refuses a second context whose copy is stale, and keeps the landed commit', async () => {
        const { vault, backend } = await openVault(pairRecord());
        const stale = new Vault({ backend, masterKey: new Uint8Array(32).fill(7) });
        await stale.open();
        await vault.pendingTxs.update('p1', (r) => ({ ...r, status: 'broadcasting', commitLanded: true, commitTxid: COMMIT_TXID }));
        await expect(discardQueuedBroadcast({ vault: stale, pendingTxId: 'p1' })).rejects.toThrow();
        expect(await stale.pendingTxs.get('p1')).toMatchObject({ commitLanded: true, status: 'broadcasting' });
    });
});

/** Boot a host over one queued entry and a real vault. */
async function bootHost({ entry, records, listed: coins = [], broadcastTx = async () => ({ txid: 'sent' }) }) {
    const { vault } = await openVault(...records);
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(broadcastTx),
            getUTXOs: (address) => trackerFor(coins, networks.regtest).getUTXOs(address),
            getTxBlock: async () => ({}),
        },
        getUnconfirmed: async () => [],
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs: vault.pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'a', accountId: `acct-${W}`, address: ADDR }] },
            settings: { get: async () => ({}), put: async () => {} },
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
        vault,
    };
}

describe('Remove beside Send now', () => {
    it('is refused while the pair is going out, and the send settles the record', async () => {
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        const entry = {
            id: 'R', chainId: CHAIN, signedTxHex: COMMIT.txHex, txid: COMMIT_TXID, summary: 'Deploy', signedAt: 1,
            pendingTxId: 'p1', revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid,
        };
        const h = await bootHost({
            entry, records: [pairRecord()], listed: COMMIT.prevouts,
            broadcastTx: async (hex) => { if (hex === COMMIT.txHex) await gate; return { txid: hex === COMMIT.txHex ? COMMIT_TXID : REVEAL.txid }; },
        });
        const sending = h.send();
        await vi.waitFor(() => expect(h.sent()).toHaveLength(1));
        expect((await h.discard()).error.message).toMatch(/already being broadcast/);
        release();
        expect((await sending).ok).toBe(true);
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: REVEAL.txid, commitLanded: true });
    });
});

describe('the limits of the wait', () => {
    it.each([
        ['reports the verdict for', { broadcastUnanswered: false }, flows.BROADCAST_FAILED_PERMANENT_NAME, { status: 'broadcast', revealRetired: true }],
        // Hold bytes an earlier attempt may have delivered, whatever this refusal says.
        ['keeps, with no mark that every attempt was refused,', {}, flows.BROADCAST_FAILED_TRANSIENT_NAME, { status: 'queued' }],
    ])('%s a mixed transaction whose own commit output is missing', async (_what, mark, name, left) => {
        const mixed = signedTxFor({ inputs: [
            { type: 'p2wpkh', txid: 'aa'.repeat(32), vout: 0 }, { type: 'p2wpkh', txid: 'ee'.repeat(32), vout: 1 },
        ] });
        const h = await bootHost({
            entry: {
                id: 'R', chainId: CHAIN, signedTxHex: mixed.txHex, summary: 'Deploy', signedAt: 1, pendingTxId: 'p1',
                commitLanded: true, commitTxid: 'aa'.repeat(32), ...mark,
            },
            records: [recordOf({
                status: 'queued', txHex: mixed.txHex, txid: 'dd'.repeat(32), commitLanded: true, commitTxid: 'aa'.repeat(32), ...mark,
            })],
        });
        const res = await h.send();
        expect(res.error.name).toBe(name);
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ ...left, txHex: mixed.txHex });
    });

    it('lets Remove clear a sped up reveal whose original already confirmed', async () => {
        const original = recordOf({
            id: 'orig', status: 'indexed', confirmedAt: new Date().toISOString(), txid: 'dd'.repeat(32), commitTxid: COMMIT_TXID,
        });
        const h = await bootHost({
            entry: {
                id: 'R', chainId: CHAIN, signedTxHex: REVEAL.txHex, txid: REVEAL.txid, summary: 'Speed up Deploy', signedAt: 1,
                pendingTxId: 'p1', rbfReplacesPendingTxId: 'orig',
            },
            records: [original, recordOf({
                status: 'queued', txHex: REVEAL.txHex, txid: REVEAL.txid, commitTxid: COMMIT_TXID, rbfReplacesPendingTxId: 'orig',
            })],
        });
        await h.send();
        if ((await h.list()).length) {
            expect((await h.discard()).result).toEqual({ discarded: true });
        }
        expect(await h.list()).toEqual([]);
    });

    // Known gap: every signer supplies revealTxid, and a pair stored without it is still pruned.
    it.fails('prunes nothing that still holds a reveal with no recorded reveal txid', async () => {
        const { vault } = await openVault(pairRecord({
            status: 'indexed', confirmedAt: '2025-01-01T00:00:00.000Z', chainConfirmed: true, revealTxid: null,
        }));
        await pruneConfirmedPendingTxs({ vault });
        expect(holdsReveal(await vault.pendingTxs.get('p1'))).toBe(true);
    });
});
