// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A finalized multisig transaction can reach the network through its signing
// session and through the routes that take signed bytes. Each delivery books a
// donation step under the transaction's own id, so whichever route runs first,
// and whether or not the node already holds the bytes, one step is counted.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';
import { rawTxid } from '../../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../../helpers/signedTx.js';

const WALLET = 'wallet-1';
const CHAIN = 'bitcoin-regtest';
const SESSION = 'session-1';
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wsh-multisig' }] });
const TXID = rawTxid(SIGNED.txHex);

const finalizedSession = (txid) => ({
    id: SESSION,
    walletId: WALLET,
    chainId: CHAIN,
    scheme: 'p2wsh-multisig',
    threshold: 2,
    cosignerPubkeys: [`02${'aa'.repeat(32)}`, `03${'bb'.repeat(32)}`],
    msgHash: '11'.repeat(32),
    psbtHex: '00',
    nonces: [],
    partialSigs: [],
    signatures: [],
    aggNonce: null,
    aggregatedSchnorrSig: null,
    status: 'finalized',
    finalizedTxHex: SIGNED.txHex,
    txid,
    actionSummary: '',
    createdAt: '2026-10-27T00:00:00.000Z',
    updatedAt: '2026-10-27T00:00:00.000Z',
});

function memCollection(seed = []) {
    const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
    const records = new Map(seed.map((record) => [record.id, copy(record)]));
    return {
        get: async (id) => copy(records.get(id)),
        put: async (record) => { records.set(record.id, copy(record)); },
        update: async (id, decide) => {
            const next = decide(copy(records.get(id)));
            if (next == null) return false;
            records.set(id, copy(next));
            return true;
        },
        list: async () => Array.from(records.values()).map(copy),
        delete: async (id) => records.delete(id),
        findBy: async (key, value) => Array.from(records.values())
            .filter((record) => record[key] === value).map(copy),
    };
}

// A node that takes the bytes once and answers "already known" after that.
function nodeHolding(held) {
    let known = held;
    return vi.fn(async () => {
        if (known) throw new Error('txn-already-known');
        known = true;
        return { txid: TXID };
    });
}

function makeVault({ mainnet, sessionTxid }) {
    let settings = {
        activeNetwork: mainnet ? 'mainnet' : 'regtest',
        fiatCurrency: 'USD',
        ads: {
            perTransaction: '0.05', sendAt: '5', recipient: 'protocol', currency: 'USD',
            queued: '0', donated: '0', donationCount: 0,
        },
    };
    return {
        ads: () => settings.ads,
        vault: {
            pendingTxs: memCollection(),
            multisigSigningSessions: memCollection([finalizedSession(sessionTxid)]),
            wallets: { list: async () => [{ id: WALLET, name: 'Wallet' }] },
            settings: {
                get: async () => structuredClone(settings),
                put: async (next) => { settings = structuredClone(next); },
            },
        },
    };
}

function makeHost({ mainnet = true, held = false, sessionTxid = TXID } = {}) {
    const { ads, vault } = makeVault({ mainnet, sessionTxid });
    const sdk = {
        encoder: {
            broadcastTx: nodeHolding(held),
            getUTXOs: trackerFor(SIGNED.prevouts, networks.regtest).getUTXOs,
        },
        wallet: {
            getBitcoinNetwork: () => networks.regtest,
            decomposePsbt: () => ({ inputs: SIGNED.prevouts }),
        },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: mainnet ? 'mainnet' : 'regtest' }),
            list: () => [],
            chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = async (type, request) => {
        const res = await host.handle({ type, request });
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        return res.result;
    };
    return {
        ads,
        broadcastSession: () => call('multisigSign.finalize', { sessionId: SESSION, broadcast: true }),
        paste: (extra = {}) => call('broadcast.signedTx', {
            walletId: WALLET, chainId: CHAIN, txHex: SIGNED.txHex, ...extra,
        }),
        park: async () => {
            const entry = await call('broadcast.queue.enqueue', {
                walletId: WALLET, chainId: CHAIN, signedTxHex: SIGNED.txHex, summary: 'Parked',
            });
            return call('broadcast.queue.broadcast', { walletId: WALLET, id: entry.id });
        },
    };
}

function expectOneStep(h) {
    expect(h.ads().queued).toBe('0.05');
    expect(h.ads().bookedKeys.queuedDelivery).toEqual([TXID]);
}

describe('a multisig transaction delivered by its session and as signed bytes', () => {
    it.each([
        ['the node takes the session broadcast', false],
        ['the node already holds the bytes', true],
    ])('books one step when the session goes first and %s', async (_label, held) => {
        const h = makeHost({ held });
        expect((await h.broadcastSession()).status).toBe('broadcast');
        expectOneStep(h);
        await h.paste();
        expectOneStep(h);
    });

    it.each([
        ['the node takes the pasted bytes', false],
        ['the node already holds the bytes', true],
    ])('books one step when the paste goes first and %s', async (_label, held) => {
        const h = makeHost({ held });
        await h.paste();
        expectOneStep(h);
        expect((await h.broadcastSession()).status).toBe('broadcast');
        expectOneStep(h);
    });

    it('books one step when the parked bytes land before the session broadcast', async () => {
        const h = makeHost();
        await h.park();
        expectOneStep(h);
        await h.broadcastSession();
        expectOneStep(h);
    });

    it('books one step when the parked bytes land after the session broadcast', async () => {
        const h = makeHost();
        await h.broadcastSession();
        await h.park();
        expectOneStep(h);
    });
});

describe('a multisig donation step is keyed by the transaction, not by how its id was written', () => {
    it.each([
        ['after the session', ['broadcastSession', 'paste']],
        ['before the session', ['paste', 'broadcastSession']],
    ])('books one step when the caller sends an uppercase txid %s', async (_label, order) => {
        const h = makeHost();
        for (const step of order) await h[step](step === 'paste' ? { txid: TXID.toUpperCase() } : undefined);
        expectOneStep(h);
    });

    it.each([
        ['in uppercase', TXID.toUpperCase()],
        ['wrongly', 'e'.repeat(64)],
        ['not at all', null],
    ])('books one step when an already-known session recorded its txid %s', async (_label, sessionTxid) => {
        const h = makeHost({ sessionTxid });
        await h.paste();
        expect((await h.broadcastSession()).status).toBe('broadcast');
        expectOneStep(h);
    });

    it('books nothing for either route off mainnet', async () => {
        const h = makeHost({ mainnet: false });
        await h.broadcastSession();
        await h.paste();
        expect(h.ads().queued).toBe('0');
        expect(h.ads().bookedKeys).toBeUndefined();
    });
});
