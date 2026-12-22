// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The host's queued-broadcast lane for a two-phase P2SH or P2WSH action. The
// submit checkpoints the commit and its signed reveal before the commit goes
// out, so a reload that finds the record rebuilds one queue entry for both, and
// "Broadcast now" sends the commit and then the reveal: never the commit alone,
// which spends its coin into a script that nothing opens.

import { describe, it, expect, vi } from 'vitest';
import { faithfulAtomicBuilds } from '../../helpers/atomicBuild/faithfulBuild.js';
import { psbtForSignedTx } from '../../helpers/atomicBuild/signedTxPsbt.js';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { createBroadcastQueueEngine } from '../../../packages/extension/src/background/broadcastQueueEngine.js';
import { createBroadcastQueueStore } from '../../../packages/extension/src/background/broadcastQueueStore.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const COMMIT = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const CONFLICT = signedTxFor({
    inputs: [{ type: 'p2wpkh' }],
    outputs: [{ script: `0014${'ee'.repeat(20)}`, value: 88_000 }],
});
const REVEAL = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: '0002'.repeat(16), vout: 1 }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
});

const REVEAL_PSBT = psbtForSignedTx(REVEAL);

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

function refusableCollection() {
    const base = memCollection();
    let refused = false;
    const guarded = (method) => async (...args) => {
        if (refused) throw new Error('VaultStateError: vault is closed');
        return base[method](...args);
    };
    return {
        pendingTxs: Object.fromEntries(Object.keys(base).map((method) => [method, guarded(method)])),
        refuse() { refused = true; },
    };
}

const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: (coin, network) => (coin === 'litecoin' && network === 'regtest' ? CHAIN : null),
};

/** A fresh host, as a reload builds one, over the vault records `pendingTxs` holds. */
function bootHost({ pendingTxs, broadcastTx, entries = [], queueStorage = null }) {
    const vault = {
        pendingTxs,
        wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
        accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
        addresses: { list: async () => [{
            id: 'addr-a', accountId: `acct-${W}`,
            chain: 'litecoin', network: 'regtest', address: ADDR,
        }] },
        settings: { get: vi.fn(async () => ({})), put: vi.fn(async () => {}) },
    };
    const tracker = trackerFor([...COMMIT.prevouts, ...REVEAL.prevouts], networks.regtest);
    const sdk = {
        encoder: { broadcastTx: vi.fn(broadcastTx), getUTXOs: tracker.getUTXOs },
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: queueStorage ?? {
            load: async () => ({ [W]: entries }),
            save: async () => {},
            clear: async () => {},
        },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = async (type, request) => host.handle({ type, request });
    const list = async () => (await call('broadcast.queue.list', { walletId: W })).result;
    const sent = () => sdk.encoder.broadcastTx.mock.calls.map(([hex]) => hex);
    return { host, vault, call, list, sent };
}

const revealLegs = (commitTxid, encoding) => {
    const scriptType = encoding === 'P2WSH' ? 'p2wsh' : 'p2sh';
    const script = { [scriptType === 'p2wsh' ? 'witnessScriptHex' : 'redeemScriptHex']: '0100' };
    return { inputs: [{ prevTxHash: commitTxid, prevTxIndex: 0, scriptType, ...script }], outputs: [{ scriptType, scriptPubKeyHex: '6a00', value: 0 }] };
};

/** Run a two-phase submit against `pendingTxs`, its encoder broadcasting through `broadcastTx`. */
function submitTwoPhase({ encoding, pendingTxs, broadcastTx, onBroadcastFailure }) {
    const encoder = {
        createTx: vi.fn(async () => ({ psbt: 'PHASE1', encoding })),
        spendP2sh: vi.fn(async () => ({ psbt: REVEAL_PSBT })),
        broadcastTx: vi.fn(broadcastTx),
    };
    const sdk = {
        encoder,
        actions: { createAction: () => ({ actionString: 'DEPLOY|0|x|1', action: 'DEPLOY', version: 0 }) },
        wallet: { decomposePsbt: () => revealLegs('txid-PHASE1', encoding) },
    };
    faithfulAtomicBuilds(sdk);
    const run = submitAction({
        vault: { pendingTxs, settings: { get: async () => ({}), put: async () => {} } },
        walletId: W,
        chainRegistry,
        sdkRegistry: { get: () => sdk },
        chainId: CHAIN,
        actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '1' } },
        encoderOpts: { pubkey: 'pub' },
        signingPaths: [{ inputIndex: 0, path: 'm/0' }],
        signer: {
            kind: 'software',
            signPsbt: async ({ psbtHex }) => ({
                signedPsbtHex: `SIGNED(${psbtHex})`,
                txHex: psbtHex === REVEAL_PSBT ? REVEAL.txHex : COMMIT.txHex,
                txid: psbtHex === REVEAL_PSBT ? 'txid-PHASE2' : 'txid-PHASE1',
            }),
        },
        pendingTxMeta: { fromAddress: ADDR, toAddress: null, actionSummary: 'Deploy' },
        onBroadcastFailure,
    });
    return { encoder, run };
}

const never = () => new Promise(() => {});

describe.each(['P2SH', 'P2WSH'])('the host queue resumes a %s submit interrupted after its commit', (encoding) => {
    it('rebuilds commit and reveal as one entry and sends both in order', async () => {
        const pendingTxs = memCollection();
        // The worker dies while the reveal's broadcast is in flight.
        const s = submitTwoPhase({
            encoding, pendingTxs, broadcastTx: async (hex) => (hex === REVEAL.txHex ? never() : {}),
        });
        void s.run.catch(() => {});
        await vi.waitFor(() => expect(s.encoder.broadcastTx).toHaveBeenCalledWith(REVEAL.txHex));
        const [row] = await pendingTxs.list();
        expect(row).toMatchObject({ status: 'broadcasting', txHex: COMMIT.txHex, revealTxHex: REVEAL.txHex });

        // A wait of a millisecond or more keeps the record older than the next boot.
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        const h = bootHost({
            pendingTxs,
            broadcastTx: async (hex) => {
                if (hex === COMMIT.txHex) throw new Error('txn-already-in-mempool');
                return { txid: 'txid-PHASE2' };
            },
        });
        const listed = await h.list();
        expect(listed).toHaveLength(1);
        expect(listed[0]).toMatchObject({
            pendingTxId: row.id, signedTxHex: COMMIT.txHex, txid: 'txid-PHASE1',
            revealTxHex: REVEAL.txHex, revealTxid: 'txid-PHASE2', resumedClaim: true,
        });

        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: listed[0].id });

        expect(res.ok).toBe(true);
        expect(h.sent()).toEqual([COMMIT.txHex, REVEAL.txHex]);
        expect(await pendingTxs.get(row.id)).toMatchObject({
            status: 'broadcast', txid: 'txid-PHASE2', commitLanded: true, commitTxid: 'txid-PHASE1',
        });
        expect(await h.list()).toEqual([]);
    });
});

describe('the host queue sends a two-phase entry as commit then reveal', () => {
    const pair = {
        id: 'A', chainId: CHAIN, signedTxHex: COMMIT.txHex, txid: 'txid-PHASE1', summary: 'Deploy',
        signedAt: 1, pendingTxId: 'p1', revealTxHex: REVEAL.txHex, revealTxid: 'txid-PHASE2',
    };
    const record = (extra = {}) => ({
        id: 'p1', chain: 'litecoin', network: 'regtest', fromAddress: ADDR, status: 'queued',
        txHex: COMMIT.txHex, txid: 'txid-PHASE1', revealTxHex: REVEAL.txHex, revealTxid: 'txid-PHASE2',
        createdAt: '2026-01-01T00:00:00.000Z', ...extra,
    });

    it('keeps the pair queued when the commit is refused, and sends no reveal', async () => {
        const pendingTxs = memCollection();
        await pendingTxs.put(record());
        const h = bootHost({ pendingTxs, entries: [pair], broadcastTx: async () => { throw new Error('ECONNREFUSED'); } });

        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(res.ok).toBe(false);
        expect(h.sent()).toEqual([COMMIT.txHex]);
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'queued', txHex: COMMIT.txHex, revealTxHex: REVEAL.txHex });
        expect((await h.list())[0]).toMatchObject({ signedTxHex: COMMIT.txHex, revealTxHex: REVEAL.txHex });
    });

    it('turns the entry into its reveal, commit-landed, when only the reveal is refused', async () => {
        const pendingTxs = memCollection();
        await pendingTxs.put(record());
        let revealUp = false;
        const h = bootHost({
            pendingTxs,
            entries: [pair],
            broadcastTx: async (hex) => {
                if (hex === REVEAL.txHex && !revealUp) throw new Error('ETIMEDOUT');
                return { txid: hex === REVEAL.txHex ? 'txid-PHASE2' : 'txid-PHASE1' };
            },
        });

        const first = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(first.ok).toBe(false);
        expect(h.sent()).toEqual([COMMIT.txHex, REVEAL.txHex]);
        const [entry] = await h.list();
        expect(entry).toMatchObject({
            id: 'A', signedTxHex: REVEAL.txHex, txid: 'txid-PHASE2', commitLanded: true, commitTxid: 'txid-PHASE1',
        });
        expect(entry.revealTxHex).toBeUndefined();
        expect(await pendingTxs.get('p1')).toMatchObject({
            status: 'queued', txHex: REVEAL.txHex, txid: 'txid-PHASE2', commitLanded: true, commitTxid: 'txid-PHASE1',
        });

        const resend = await h.call('broadcast.signedTx', {
            walletId: W, chainId: CHAIN, txHex: COMMIT.txHex,
        });
        expect(resend.ok, JSON.stringify(resend.error)).toBe(true);
        const conflict = await h.call('broadcast.signedTx', {
            walletId: W, chainId: CHAIN, txHex: CONFLICT.txHex,
        });
        expect(conflict).toMatchObject({ ok: false, error: { name: 'InputsAlreadySpentError' } });

        // The retry, past its backoff, sends the reveal alone.
        revealUp = true;
        const later = Date.now() + 120_000;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
        try {
            const second = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
            expect(second.ok).toBe(true);
        } finally {
            clock.mockRestore();
        }
        expect(h.sent()).toEqual([COMMIT.txHex, REVEAL.txHex, COMMIT.txHex, REVEAL.txHex]);
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: 'txid-PHASE2' });
        expect(await h.list()).toEqual([]);
    });

    it('journals a refused reveal promotion without either signed transaction', async () => {
        const controlled = refusableCollection();
        await controlled.pendingTxs.put(record());
        let settlements = [];
        const queueStorage = {
            load: async () => ({ [W]: [pair] }),
            loadSettlements: async () => [],
            save: async () => {},
            saveSettlements: async (next) => { settlements = structuredClone(next); },
            clear: async () => {},
        };
        const h = bootHost({
            pendingTxs: controlled.pendingTxs,
            entries: [pair],
            queueStorage,
            broadcastTx: async (hex) => {
                if (hex === COMMIT.txHex) {
                    controlled.refuse();
                    return { txid: 'txid-PHASE1' };
                }
                throw new Error('ETIMEDOUT');
            },
        });

        const result = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(result.ok).toBe(false);
        expect(settlements[0]).toMatchObject({ op: 'reveal', patch: { status: 'queued' } });
        expect(JSON.stringify(settlements)).not.toContain(COMMIT.txHex);
        expect(JSON.stringify(settlements)).not.toContain(REVEAL.txHex);
    });

    // Two windows press Send now on one entry: the second is refused by name, so
    // its banner can say the send is underway instead of asking for a retry.
    it('refuses a second send of an entry another window is sending, by a named error', async () => {
        const pendingTxs = memCollection();
        await pendingTxs.put(record());
        const h = bootHost({ pendingTxs, entries: [pair], broadcastTx: never });

        void h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        await vi.waitFor(() => expect(h.sent()).toEqual([COMMIT.txHex]));
        const second = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(second.ok).toBe(false);
        expect(second.error).toMatchObject({ name: 'QueuedBroadcastInFlightError' });
        expect(h.sent()).toEqual([COMMIT.txHex]);
    });

    // A reveal signed without a txid leaves the advanced entry on the commit's txid,
    // so the record must take the txid the encoder reported for the reveal.
    it('tracks the reveal under the txid the encoder reported when the entry names none', async () => {
        const pendingTxs = memCollection();
        await pendingTxs.put(record({ revealTxid: null }));
        const { revealTxid: _t, ...noRevealTxid } = pair;
        const h = bootHost({
            pendingTxs,
            entries: [noRevealTxid],
            broadcastTx: async (hex) => ({ txid: hex === REVEAL.txHex ? 'txid-PHASE2' : 'txid-PHASE1' }),
        });

        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(res.result.txid).toBe('txid-PHASE2');
        expect(h.sent()).toEqual([COMMIT.txHex, REVEAL.txHex]);
        expect(await pendingTxs.get('p1')).toMatchObject({
            status: 'broadcast', txid: 'txid-PHASE2', commitLanded: true, commitTxid: 'txid-PHASE1',
        });
    });

    it('sends an entry written before the reveal field as the one transaction it names', async () => {
        const pendingTxs = memCollection();
        const old = record();
        delete old.revealTxHex;
        delete old.revealTxid;
        await pendingTxs.put(old);
        const { revealTxHex: _h, revealTxid: _t, ...oldEntry } = pair;
        const h = bootHost({ pendingTxs, entries: [oldEntry], broadcastTx: async () => ({ txid: 'txid-PHASE1' }) });

        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(res.ok).toBe(true);
        expect(h.sent()).toEqual([COMMIT.txHex]);
        const after = await pendingTxs.get('p1');
        expect(after).toMatchObject({ status: 'broadcast', txid: 'txid-PHASE1' });
        expect(after.commitLanded).toBeUndefined();
    });
});

describe.each(['P2SH', 'P2WSH'])('a %s commit refused by a temporary broadcast failure on the host', (encoding) => {
    it('queues one entry for commit and reveal, and Broadcast now sends both in order', async () => {
        const pendingTxs = memCollection();
        const engine = createBroadcastQueueEngine({
            store: createBroadcastQueueStore({ storage: null }),
            importedAddressIdsFor: async () => new Set(),
            discardQueuedBroadcast: async () => {},
        });
        const s = submitTwoPhase({
            encoding,
            pendingTxs,
            broadcastTx: async () => { throw new Error('ECONNREFUSED'); },
            onBroadcastFailure: engine.enqueueOnBroadcastFailure(W),
        });
        await expect(s.run).rejects.toMatchObject({ name: 'BroadcastFailedTransientError' });

        const queued = engine.getQueue(W);
        expect(queued).toHaveLength(1);
        expect(queued[0]).toMatchObject({
            signedTxHex: COMMIT.txHex, txid: 'txid-PHASE1', revealTxHex: REVEAL.txHex, revealTxid: 'txid-PHASE2',
        });

        // The persisted entry, as the next host to serve the queue reads it.
        const h = bootHost({ pendingTxs, entries: JSON.parse(JSON.stringify(queued)), broadcastTx: async () => ({}) });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: queued[0].id });

        expect(res.ok).toBe(true);
        expect(h.sent()).toEqual([COMMIT.txHex, REVEAL.txHex]);
        expect(await pendingTxs.get(queued[0].pendingTxId)).toMatchObject({
            status: 'broadcast', txid: 'txid-PHASE2', commitLanded: true, commitTxid: 'txid-PHASE1',
        });
        expect(await h.list()).toEqual([]);
    });
});
