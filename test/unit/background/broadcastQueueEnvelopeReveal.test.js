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

// A queued two-phase entry signed by the SDK, on every coin, source address type
// and carrier the wallet sends: once its commit is out, the queue route verifies
// the reveal and sends it once, and never sends the commit again. Altered bytes
// stay queued and unsent, and the other broadcast routes keep refusing a Taproot
// script spend.

import { readFileSync } from 'node:fs';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { Transaction } from 'bitcoinjs-lib';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedReveal } from '../../helpers/carrierReveal.js';
import { coinsOf, networkOf, signedEnvelopePair, withWitness } from '../../helpers/envelopeReveal.js';

const W = 'w1';
const SEGWIT_SOURCES = ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh'];

/** The commit of `source` type beside a P2SH or P2WSH reveal of the SDK's chunk signer. */
function chunkPair(coin, source, encoding) {
    const { commit, network, address } = signedEnvelopePair({ coin: coin === 'dogecoin' ? 'bitcoin' : coin, source });
    const reveal = signedReveal({ encoding });
    if (coin !== 'dogecoin') return { network, address, commit, reveal };
    return { network: networkOf('dogecoin'), address: 'source', commit, reveal };
}

const CASES = [
    ...['bitcoin', 'litecoin'].flatMap((coin) => SEGWIT_SOURCES.flatMap((source) => [
        [coin, source, 'TAPROOT'], [coin, source, 'P2WSH'], [coin, source, 'P2SH'],
    ])),
    ['dogecoin', 'p2pkh', 'P2SH'],
];
const pairFor = (coin, source, carrier) => (carrier === 'TAPROOT'
    ? signedEnvelopePair({ coin, source })
    : chunkPair(coin, source, carrier));

/** A host over a real vault and one queue entry. The tracker lists a coin until a sent transaction spends it. */
async function boot({ coin, pair, entry, record, pendingCommit = true, refuse = () => null }) {
    const chainId = `${coin}-regtest`;
    const commitTxid = pair.reveal.prevouts[0].prevTxHash;
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    await vault.pendingTxs.put({
        ...createPendingTx({ chain: coin, network: 'regtest', fromAddress: pair.address, toAddress: null, action: 'SEND', actionSummary: 'Send', psbtHex: '' }),
        id: 'p1', status: 'queued', ...record,
    });
    const calls = [];
    const onChain = new Set(pendingCommit ? [] : [commitTxid]);
    const listed = () => [...(onChain.has(commitTxid) ? [] : pair.commit.prevouts), ...(onChain.has(commitTxid) ? pair.reveal.prevouts : [])];
    const sdk = {
        encoder: {
            getUTXOs: (address) => coinsOf(listed(), pair.network).getUTXOs(address),
            broadcastTx: async (hex) => {
                calls.push(hex);
                const error = refuse(hex, calls.length);
                if (error) throw error;
                if (hex === pair.commit.txHex) onChain.add(commitTxid);
                return { txid: hex === pair.commit.txHex ? commitTxid : pair.reveal.txid };
            },
        },
        wallet: { getBitcoinNetwork: () => pair.network },
    };
    const descriptor = { id: chainId, coin, networkKind: 'regtest' };
    const saved = { entries: [{ id: 'q1', chainId, summary: 'Send', signedAt: 1, pendingTxId: 'p1', ...entry }] };
    const host = createBackgroundHost({
        vault: {
            pendingTxs: vault.pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
            addresses: { list: async () => [{ id: 'addr', accountId: 'acct', address: pair.address }] },
            settings: { get: async () => ({}), put: async () => {} },
        },
        chainRegistry: { get: () => descriptor, descriptorFor: () => descriptor, list: () => [], chainIdFor: () => chainId },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({ [W]: saved.entries }), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = (type, request = {}) => host.handle({ type, request: { walletId: W, ...request } });
    return {
        call,
        calls,
        chainId,
        sendNow: () => call('broadcast.queue.broadcast', { id: 'q1' }),
        list: async () => (await call('broadcast.queue.list')).result,
        row: () => vault.pendingTxs.get('p1'),
    };
}

const alone = ({ reveal }) => {
    const fields = { txid: reveal.txid, commitLanded: true, commitTxid: reveal.prevouts[0].prevTxHash };
    return { entry: { ...fields, signedTxHex: reveal.txHex }, record: { ...fields, txHex: reveal.txHex } };
};
const paired = ({ commit, reveal }) => {
    const fields = { txid: reveal.prevouts[0].prevTxHash, revealTxHex: reveal.txHex, revealTxid: reveal.txid };
    return { entry: { ...fields, signedTxHex: commit.txHex }, record: { ...fields, txHex: commit.txHex } };
};

afterEach(() => { vi.restoreAllMocks(); });

describe.each(CASES)('a queued %s send from a %s address with a %s reveal', (coin, source, carrier) => {
    it('sends the stored reveal of a commit that is out, once', async () => {
        const pair = pairFor(coin, source, carrier);
        const h = await boot({ coin, pair, ...alone(pair), pendingCommit: false });

        const res = await h.sendNow();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect((await h.sendNow()).ok).toBe(false);
        expect(h.calls).toEqual([pair.reveal.txHex]);
        expect(await h.list()).toEqual([]);
        expect(await h.row()).toMatchObject({ status: 'broadcast', txid: pair.reveal.txid });
    });

    it('sends only the reveal of a stored pair whose commit is already out', async () => {
        const pair = pairFor(coin, source, carrier);
        const h = await boot({ coin, pair, ...paired(pair), pendingCommit: false });

        const res = await h.sendNow();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.calls).toEqual([pair.reveal.txHex]);
        expect(await h.list()).toEqual([]);
    });

    it('retries only the reveal when its first send fails', async () => {
        const pair = pairFor(coin, source, carrier);
        const h = await boot({
            coin, pair, ...paired(pair), refuse: (hex, n) => (n === 2 ? new Error('min relay fee not met') : null),
        });

        expect((await h.sendNow()).ok).toBe(false);
        expect(await h.list()).toMatchObject([{ id: 'q1', signedTxHex: pair.reveal.txHex, commitLanded: true }]);
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
        const res = await h.sendNow();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(h.calls).toEqual([pair.commit.txHex, pair.reveal.txHex, pair.reveal.txHex]);
        expect(await h.list()).toEqual([]);
    });
});

describe.each(['bitcoin', 'litecoin'])('a queued %s Taproot reveal that was altered', (coin) => {
    const alter = (hex) => `${hex.slice(0, 20)}${(parseInt(hex.slice(20, 22), 16) ^ 1).toString(16).padStart(2, '0')}${hex.slice(22)}`;
    it.each([
        ['signature', (txHex) => withWitness(txHex, ([sig, leaf, control]) => [alter(sig), leaf, control])],
        ['script', (txHex) => withWitness(txHex, ([sig, leaf, control]) => [sig, alter(leaf), control])],
        ['control block', (txHex) => withWitness(txHex, ([sig, leaf, control]) => [sig, leaf, alter(control)])],
        ['output', (txHex) => {
            const tx = Transaction.fromHex(txHex);
            tx.outs[0].value += 1;
            return tx.toHex();
        }],
    ])('stays queued and unsent: %s', async (_name, change) => {
        const pair = signedEnvelopePair({ coin });
        const reveal = { ...pair.reveal, txHex: change(pair.reveal.txHex) };
        const h = await boot({ coin, pair, ...alone({ reveal }), pendingCommit: false });

        expect((await h.sendNow()).error).toMatchObject({ name: 'SignatureMismatchError' });

        expect(h.calls).toEqual([]);
        expect(await h.list()).toHaveLength(1);
        expect(await h.row()).toMatchObject({ status: 'queued' });
    });
});

describe('a Taproot send an earlier release stored', () => {
    const STORED = JSON.parse(readFileSync(new URL('./strandedTaproot.fixture.json', import.meta.url), 'utf8'));
    it.each(['landed', 'pair'])('sends its reveal once when its commit is out: %s', async (kind) => {
        const { commit, reveal, coin, address, waiting } = STORED;
        const { record, stored } = waiting[kind];
        const prevouts = [{ prevTxHash: coin.txid, prevTxIndex: coin.vout, scriptPubKeyHex: coin.scriptPubKey, value: coin.value }];
        const pair = { network: networkOf('bitcoin'), address, commit: { ...commit, prevouts: [] }, reveal: { ...reveal, prevouts } };
        const [entry] = JSON.parse(stored['xchain.broadcastQueue']).queues.w1;
        const h = await boot({ coin: 'bitcoin', pair, entry: { ...entry, id: 'q1', pendingTxId: 'p1' }, record: { ...record, id: 'p1' }, pendingCommit: false });

        const res = await h.sendNow();

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect((await h.sendNow()).ok).toBe(false);
        expect(h.calls).toEqual([reveal.txHex]);
        expect(await h.list()).toEqual([]);
        expect(await h.row()).toMatchObject({ status: 'broadcast', txid: reveal.txid });
    });
});

describe('the other routes that broadcast signed bytes', () => {
    it.each([
        ['broadcast.signedTx', ({ reveal }) => ({ txHex: reveal.txHex })],
        ['broadcast.queue.enqueue', ({ reveal }) => ({ signedTxHex: reveal.txHex, summary: 'Send' })],
    ])('%s refuses a Taproot script spend', async (type, request) => {
        const pair = signedEnvelopePair();
        const h = await boot({ coin: 'bitcoin', pair, ...alone(pair), pendingCommit: false });

        const res = await h.call(type, { chainId: h.chainId, ...request(pair) });

        expect(res.error).toMatchObject({ name: 'SignatureMismatchError' });
        expect(h.calls).toEqual([]);
        expect(await h.list()).toHaveLength(1);
    });
});
