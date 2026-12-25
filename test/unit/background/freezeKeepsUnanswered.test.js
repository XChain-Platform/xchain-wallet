// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A freeze that stops an interrupted send puts its record back in the queue. The
// record must still say an earlier attempt got no answer, so no refusal retires it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import {
    __resetPanicModePersistenceForTests,
    activatePanicMode,
    clearPanicModeState,
    deactivatePanicMode,
    PanicModeActiveError,
} from '../../../packages/core/src/flows/panicMode.js';
import { drainQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const TX = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TXID = rawTxid(TX.txHex);
const REVEAL = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: TXID, vout: 0 }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});
const REVEAL_TXID = rawTxid(REVEAL.txHex);
const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: () => CHAIN,
};

// Hold a record whose last attempt was cut off after an earlier one was clearly refused.
const interrupted = {
    id: 'p1', chain: 'litecoin', network: 'regtest', fromAddress: ADDR, status: 'broadcasting',
    txHex: TX.txHex, txid: TXID, createdAt: '2026-01-01T00:00:00.000Z', error: null, broadcastUnanswered: false,
};
const refused = { ...interrupted, status: 'queued' };
const pairOf = (record) => ({ ...record, revealTxHex: REVEAL.txHex, revealTxid: REVEAL_TXID });
const missingInputs = async () => { throw new Error('bad-txns-inputs-missingorspent'); };

function memCollection(record) {
    const m = new Map([[record.id, structuredClone(record)]]);
    const copy = (v) => (v == null ? null : structuredClone(v));
    const col = {
        armOnClaim: false,
        get: async (id) => copy(m.get(id)),
        put: async (rec) => {
            m.set(rec.id, copy(rec));
            if (col.armOnClaim && rec.status === 'broadcasting') { col.armOnClaim = false; activatePanicMode(); }
        },
        update: async (id, decide) => {
            const next = decide(copy(m.get(id)));
            if (next == null) return false;
            await col.put(next);
            return true;
        },
        list: async () => [...m.values()].map(copy),
        delete: async (id) => m.delete(id),
        findBy: async (k, v) => [...m.values()].filter((r) => r[k] === v).map(copy),
    };
    return col;
}

/** Open a host over the vault with no stored queue, as after its copy was lost. */
function open(pendingTxs, broadcastTx) {
    const send = vi.fn(broadcastTx);
    const sdk = {
        encoder: {
            broadcastTx: send,
            getUTXOs: trackerFor([...TX.prevouts, ...REVEAL.prevouts], networks.regtest).getUTXOs,
            getTxBlock: async () => null,
        },
        getUnconfirmed: async () => [],
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'a', accountId: `acct-${W}`, chain: 'litecoin', network: 'regtest', address: ADDR }] },
            settings: { get: async () => ({}), put: async () => {} },
        },
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const list = async () => (await host.handle({ type: 'broadcast.queue.list', request: { walletId: W } })).result;
    return {
        list,
        sent: () => send.mock.calls.map(([hex]) => hex),
        send: async () => host.handle({
            type: 'broadcast.queue.broadcast', request: { walletId: W, id: (await list())[0].id },
        }),
    };
}

beforeEach(() => {
    localStorage.clear();
    __resetPanicModePersistenceForTests();
});

afterEach(() => {
    clearPanicModeState();
    __resetPanicModePersistenceForTests();
    localStorage.clear();
});

describe('Send Now stopped by a freeze after its claim', () => {
    it('keeps an interrupted record marked as unanswered', async () => {
        const pendingTxs = memCollection(interrupted);
        pendingTxs.armOnClaim = true;
        const h = open(pendingTxs, async () => ({ txid: TXID }));

        expect((await h.send()).ok).toBe(false);

        expect(h.sent()).toEqual([]);
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued', broadcastUnanswered: true });
    });

    it('never retires that record on a later refusal once the queue copy is lost', async () => {
        const pendingTxs = memCollection(interrupted);
        pendingTxs.armOnClaim = true;
        await open(pendingTxs, async () => ({ txid: TXID })).send();
        await expect(deactivatePanicMode()).resolves.toBe(true);

        const reopened = open(pendingTxs, missingInputs);
        expect((await reopened.send()).ok).toBe(false);

        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued' });
        expect(await reopened.list()).toHaveLength(1);
    });

    it('keeps an interrupted pair marked when the freeze lands after its commit', async () => {
        const pendingTxs = memCollection(pairOf(interrupted));
        const h = open(pendingTxs, async () => { activatePanicMode(); return {}; });

        expect((await h.send()).ok).toBe(false);

        expect(h.sent()).toEqual([TX.txHex]);
        expect(await pendingTxs.get('p1')).toMatchObject({
            status: 'queued', commitLanded: true, txHex: REVEAL.txHex, broadcastUnanswered: true,
        });
    });

    it('leaves a record whose every attempt was refused as it is', async () => {
        const pendingTxs = memCollection(refused);
        pendingTxs.armOnClaim = true;
        await open(pendingTxs, async () => ({ txid: TXID })).send();
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued', broadcastUnanswered: false });
    });
});

describe('a core drain stopped by a freeze', () => {
    const drain = (pendingTxs, broadcastTx) => drainQueuedBroadcast({
        vault: { pendingTxs }, sdkRegistry: { get: () => ({ encoder: { broadcastTx } }) }, chainRegistry, pendingTxId: 'p1',
    });

    it('keeps an interrupted pair marked when the freeze lands after its commit', async () => {
        const pendingTxs = memCollection(pairOf(interrupted));

        await expect(drain(pendingTxs, async () => { activatePanicMode(); return {}; }))
            .rejects.toBeInstanceOf(PanicModeActiveError);

        expect(await pendingTxs.get('p1')).toMatchObject({
            status: 'queued', commitLanded: true, txHex: REVEAL.txHex, broadcastUnanswered: true,
        });
    });

    it('never retires an interrupted record when the freeze lands on its claim', async () => {
        const pendingTxs = memCollection(interrupted);
        pendingTxs.armOnClaim = true;
        await expect(drain(pendingTxs, async () => ({}))).rejects.toBeInstanceOf(PanicModeActiveError);
        await expect(deactivatePanicMode()).resolves.toBe(true);

        await drain(pendingTxs, missingInputs);

        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued' });
    });

    it('leaves a pair whose every attempt was refused as it is', async () => {
        const pendingTxs = memCollection(pairOf(refused));
        await expect(drain(pendingTxs, async () => { activatePanicMode(); return {}; }))
            .rejects.toBeInstanceOf(PanicModeActiveError);
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued', broadcastUnanswered: false });
    });
});
