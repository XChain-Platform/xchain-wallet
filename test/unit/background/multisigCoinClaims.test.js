// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A signing session's payment claims its coins when it goes out, like every other
// send, and a later payment over the same coins stays finalized and unsent.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-regtest';
const signed = (value) => signedTxFor({
    inputs: [{ type: 'p2wsh-multisig' }], outputs: [{ script: `0014${'cc'.repeat(20)}`, value }],
});
const FIRST = signed(90_000);
const SECOND = signed(80_000);

const session = (id, tx) => ({
    id,
    walletId: 'wallet-1',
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
    finalizedTxHex: tx.txHex,
    txid: rawTxid(tx.txHex),
    actionSummary: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
});

function world(broadcastTx) {
    const sessions = new Map([['one', session('one', FIRST)], ['two', session('two', SECOND)]]);
    const sdk = {
        encoder: { broadcastTx, getUTXOs: trackerFor(FIRST.prevouts, networks.regtest).getUTXOs },
        wallet: {
            getBitcoinNetwork: () => networks.regtest,
            decomposePsbt: () => ({ inputs: FIRST.prevouts }),
        },
    };
    const vault = {
        pendingTxs: { list: async () => [], get: async () => null, put: async () => {} },
        multisigSigningSessions: {
            get: async (id) => structuredClone(sessions.get(id) ?? null),
            list: async () => [...sessions.values()].map((record) => structuredClone(record)),
            put: async (record) => { sessions.set(record.id, structuredClone(record)); },
        },
        wallets: { list: async () => [{ id: 'wallet-1', name: 'Wallet' }] },
        settings: { get: async () => ({ activeNetwork: 'regtest' }), put: async () => {} },
    };
    const startHost = () => createBackgroundHost({
        vault,
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }), list: () => [], chainIdFor: () => CHAIN,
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
    return {
        sessions, startHost,
        send: (host, sessionId) => host.handle({ type: 'multisigSign.finalize', request: { sessionId, broadcast: true } }),
    };
}
const sends = () => vi.fn(async (txHex) => ({ txid: rawTxid(txHex) }));

describe('the coins of a sent signing session', () => {
    it('lets one of two payments over the same coin go out when both are pressed at once', async () => {
        const broadcastTx = sends();
        const w = world(broadcastTx);
        const host = w.startHost();
        const replies = await Promise.all([w.send(host, 'one'), w.send(host, 'two')]);
        expect(replies.filter((reply) => reply.ok)).toHaveLength(1);
        expect(replies.find((reply) => !reply.ok).error.name).toBe('InputsAlreadySpentError');
        expect(broadcastTx).toHaveBeenCalledTimes(1);
        expect([...w.sessions.values()].map((record) => record.status).sort()).toEqual(['broadcast', 'finalized']);
    });

    it('still knows after a restart which coin the first payment used', async () => {
        const broadcastTx = sends();
        const w = world(broadcastTx);
        expect((await w.send(w.startHost(), 'one')).ok).toBe(true);
        const reply = await w.send(w.startHost(), 'two');
        expect(reply.error.name).toBe('InputsAlreadySpentError');
        expect(broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('gives the coin free again when the first payment does not go out', async () => {
        const broadcastTx = sends().mockRejectedValueOnce(new Error('min relay fee not met'));
        const w = world(broadcastTx);
        const host = w.startHost();
        expect((await w.send(host, 'one')).ok).toBe(false);
        expect((await w.send(host, 'two')).ok).toBe(true);
    });

    it('answers a second press on a sent payment with the sent payment', async () => {
        const broadcastTx = sends();
        const w = world(broadcastTx);
        const host = w.startHost();
        const replies = await Promise.all([w.send(host, 'one'), w.send(host, 'one')]);
        expect(replies.map((reply) => reply.result?.status)).toEqual(['broadcast', 'broadcast']);
        expect(broadcastTx).toHaveBeenCalledTimes(1);
    });
});
