// @vitest-environment node

// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -

// A queued fee replacement whose original confirmed leaves the queue unsent,
// marked as replaced, and never invites a second payment.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { REPLACEMENT_LOST_ERROR } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { unconfirmedPendingDeltas } from '../../../packages/core/src/flows/pendingDeltas.js';
import { queuedBroadcastFailure } from '../../../packages/core/src/shared/components/QueuedBroadcastBanner.jsx';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const SPED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const SPED_TXID = rawTxid(SPED.txHex);
const ORIGINAL_TXID = 'cc'.repeat(32);
const base = { chain: 'litecoin', network: 'regtest', fromAddress: ADDR, createdAt: '2026-01-01T00:00:00.000Z' };
const original = (over) => ({ ...base, id: 'old', status: 'broadcast', txid: ORIGINAL_TXID, tick: 'LTC', amount: '0.002', ...over });
const replacement = (over) => ({
    ...base, id: 'new', status: 'queued', broadcastUnanswered: true, txid: SPED_TXID, txHex: SPED.txHex,
    nativeDebitSats: '200687', rbfReplacesPendingTxId: 'old', ...over,
});
const queued = (over) => ({
    id: 'q1', chainId: CHAIN, signedTxHex: SPED.txHex, txid: SPED_TXID, summary: 'Speed up Send 0.002 LTC',
    signedAt: 1, pendingTxId: 'new', broadcastUnanswered: true, rbfReplacesPendingTxId: 'old', ...over,
});

function boot({ records, entry = queued(), unreadable = null }) {
    const rows = new Map(records.map((row) => [row.id, row]));
    const read = async (id) => {
        if (id === unreadable) throw new Error('locked');
        return rows.get(id) ?? null;
    };
    const vault = {
        pendingTxs: {
            get: read,
            put: async (row) => { rows.set(row.id, row); },
            update: async (id, decide) => {
                const next = decide(await read(id));
                if (next != null) rows.set(id, next);
                return next != null;
            },
            list: async () => [...rows.values()],
            findBy: async (key, value) => [...rows.values()].filter((row) => row[key] === value),
        },
        wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
        accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
        addresses: { list: async () => [{ id: 'addr', accountId: 'acct', address: ADDR }] },
        settings: { get: async () => ({}), put: async () => {} },
    };
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(async () => ({ txid: SPED_TXID })),
            getUTXOs: trackerFor([], networks.regtest).getUTXOs,
            getTxBlock: async () => ({}),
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
        broadcastQueueStorage: { load: async () => ({ [W]: [entry] }), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const ask = (type, request) => host.handle({ type, request: { walletId: W, ...request } });
    return {
        rows,
        sent: sdk.encoder.broadcastTx,
        list: async () => (await ask('broadcast.queue.list')).result,
        sendNow: () => ask('broadcast.queue.broadcast', { id: 'q1' }),
    };
}

const CONFIRMED = [
    ['confirmed', { status: 'indexed' }],
    ['confirmed in its first half', { commitConfirmed: true }],
];

describe('a queued speed up whose original has confirmed', () => {
    it.each(CONFIRMED)('leaves the queue as replaced once the original is %s', async (_name, over) => {
        const h = boot({ records: [original(over), replacement()] });

        expect(await h.list()).toEqual([]);

        expect(h.rows.get('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(unconfirmedPendingDeltas([h.rows.get('new')], { chain: 'litecoin', network: 'regtest', address: ADDR })).toEqual([]);
        expect(h.rows.get('old')).toEqual(original(over));
        expect(h.sent).not.toHaveBeenCalled();
    });

    it('ends the same way when Send Now comes first, without inviting a new payment', async () => {
        const h = boot({ records: [original({ status: 'indexed' }), replacement()] });

        const res = await h.sendNow();

        expect(res.ok).toBe(false);
        const list = await h.list();
        expect(list).toEqual([]);
        const said = queuedBroadcastFailure(res.error, list, 'q1');
        expect(said.removed).toBe(true);
        expect(said.message).toContain('Check your activity');
        expect(h.rows.get('new')).toMatchObject({ status: 'failed', error: REPLACEMENT_LOST_ERROR });
        expect(h.sent).not.toHaveBeenCalled();
    });
});

describe('a queued speed up that may still be needed', () => {
    it('stays while the original is unconfirmed', async () => {
        const h = boot({ records: [original(), replacement()] });
        expect(await h.list()).toHaveLength(1);
        expect(h.rows.get('new').status).toBe('queued');
    });

    it('stays when the original cannot be read', async () => {
        const h = boot({ records: [original({ status: 'indexed' }), replacement()], unreadable: 'old' });
        expect(await h.list()).toHaveLength(1);
        expect(h.rows.get('new').status).toBe('queued');
    });

    it.each(['list', 'sendNow'])('stays when its own record cannot be read during %s', async (route) => {
        const h = boot({ records: [original({ status: 'indexed' }), replacement()], unreadable: 'new' });
        await h[route]();
        expect(await h.list()).toHaveLength(1);
        expect(h.rows.get('new').status).toBe('queued');
    });

    it('keeps the second half of a replacement whose first half landed', async () => {
        const landed = { commitLanded: true, commitTxid: 'dd'.repeat(32) };
        const h = boot({ records: [original({ status: 'indexed' }), replacement(landed)], entry: queued(landed) });
        expect(await h.list()).toHaveLength(1);
        expect(h.rows.get('new').status).toBe('queued');
    });
});
