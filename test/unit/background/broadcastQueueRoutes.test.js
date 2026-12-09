// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The host's queued-broadcast routes, driven through the real host object
// (§49.5). Three contracts, each of which the source-scanning smokes cannot
// see because they read text rather than run the route:
//
//   1. Removal after the network await is by entry id, and the entry is
//      claimed in-flight before the first await. `q` is the live array every
//      renderer context mutates through this one host, so a discard of a
//      lower entry (or a second broadcast) while `broadcastTx` is pending
//      shifts it; a splice by the index captured before the await would then
//      delete a different, still-valid signed transaction and leave the one
//      actually broadcast listed for a second press.
//   2. The ADS verdict submitAction hands over on a transient failure rides
//      the stored entry and is booked once the queued bytes land, never on
//      a failed attempt and never twice (§5.3.4: the queued tx is what
//      donates).
//   3. The PendingTx submitAction stamped 'queued' names itself on the entry
//      as `pendingTxId`; a successful queue broadcast moves it to 'broadcast',
//      a permanent rejection to 'failed', and Discard retires it. A record
//      left 'queued' after the bytes landed keeps netting the spend out of
//      the balance and never subscribes for its confirmation.
//   4. A settlement a closed vault refuses is journaled under the queue's own
//      storage key and replayed against the next vault that takes it. Removal
//      from the queue is what would otherwise strand the record for good, and
//      a second key would outlive the wipe, which clears by enumerated key.
//   5. A boot whose local store lost the queue rebuilds it from the durable
//      PendingTx records, bounded by an ownership join so no wallet sees
//      another's signed bytes. A record still stamped 'broadcasting' comes back
//      too, flagged as a resumed claim: its worker died mid-send, so re-sending
//      the identical bytes is how the wallet learns whether they landed, and an
//      "already known" answer settles it as delivered rather than failed.

import { describe, it, expect, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueStorage } from '../../../packages/extension/src/background/broadcastQueueStorage.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { MAINNET_LAUNCH_EPOCH } from '../../../packages/core/src/flows/mainnetPrelaunch.js';
import { legNotIndexedError, legMayBeOnChain } from '../../../packages/core/src/flows/deployLegWait.js';
import { SIGNATURE_MISMATCH_MESSAGE } from '../../../packages/core/src/signers/verifyInputSignatures.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-regtest';
const W = 'w1';
const OWNED_ADDR = 'bcrt1qqueue-owner';
// Queue routes accept signed bytes from outside the active signing flow, so
// their fixtures spend a coin the stand-in tracker can establish and verify.
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TX_HEX = SIGNED.txHex;
const TX_HEX_ALT = signedTxFor({
    inputs: [{ type: 'p2wpkh' }],
    outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
}).txHex;
const SIGNED_OTHER = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: '02'.repeat(32) }],
});
const TX_HEX_OTHER = SIGNED_OTHER.txHex;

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

// The wallet-wide donation queue (ruling 2026-11-14), past its send-at total.
function adsSettings() {
    const s = createDefaultSettings();
    return { ...s, ads: { ...s.ads, queued: '30', sendAt: '25', perTransaction: '0.05' } };
}
// Only mainnet sends count for automatic donations, so the ADS cases queue
// mainnet entries; the double registry below answers either network.
const MAIN = 'bitcoin-mainnet';
// The verdict a queued entry carries for bytes that paid the $25 donation.
const PAID = { chainId: MAIN, donationIncluded: true, donatedFiat: '25', currency: 'USD' };
// An XChain action on a mainnet chain waits for launch; these cases run a day past it.
const afterLaunch = () => vi.spyOn(Date, 'now').mockReturnValue((MAINNET_LAUNCH_EPOCH + 86_400) * 1000);
const descriptorFor = (id) => (typeof id === 'string' && id.endsWith('-mainnet')
    ? { id: MAIN, coin: 'bitcoin', networkKind: 'mainnet', adsDonationAddress: 'bc1qdonate' }
    : { id: CHAIN, coin: 'bitcoin', networkKind: 'regtest', adsDonationAddress: 'bcrt1qdonate' });

function deferred() {
    let resolve; let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function ownedWalletTables() {
    return {
        accounts: { findBy: async () => [{ id: 'acct-w1', walletId: W }] },
        addresses: { list: async () => [{
            id: 'addr-w1', accountId: 'acct-w1', chain: 'bitcoin', network: 'regtest', address: OWNED_ADDR,
        }] },
    };
}

/**
 * Build the host over a storage adapter whose `load()` yields the given
 * entries, which is the same path a persisted queue takes on rehydrate and
 * the only way to seed the queue with the fields submitAction supplies.
 */
function makeHost({
    entries = [], broadcastTx, settings = adsSettings(), storage: injected, pendingTxs,
    accounts, addresses, wallets,
} = {}) {
    let current = JSON.parse(JSON.stringify(settings));
    const vault = {
        pendingTxs: pendingTxs ?? memCollection(),
        // A vault double without accounts/addresses is a vault the reload
        // recovery cannot attribute a record to, so it restores nothing: that
        // is the fail-closed default every test below the recovery block wants.
        ...(accounts ? { accounts } : {}),
        ...(addresses ? { addresses } : {}),
        wallets: wallets ?? {
            get: async () => ({ id: W, name: 'Main', importedKeys: [] }),
            list: async () => [{ id: W, name: 'Main' }],
        },
        settings: {
            get: vi.fn(async () => JSON.parse(JSON.stringify(current))),
            put: vi.fn(async (r) => { current = JSON.parse(JSON.stringify(r)); }),
        },
    };
    const saved = [];
    const storage = injected ?? {
        load: async () => ({ [W]: entries }),
        save: async (snapshot) => { saved.push(JSON.parse(JSON.stringify(snapshot))); },
        clear: async () => {},
    };
    const tracker = trackerFor(SIGNED.prevouts, networks.regtest);
    const sdk = {
        encoder: { broadcastTx, getUTXOs: tracker.getUTXOs },
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: (id) => descriptorFor(id),
            list: () => [],
            chainIdFor: (coin, network) => {
                if (coin !== 'bitcoin') return null;
                if (network === 'regtest') return CHAIN;
                return network === 'mainnet' ? MAIN : null;
            },
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: storage,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = async (type, request) => host.handle({ type, request });
    const list = async () => (await call('broadcast.queue.list', { walletId: W })).result;
    return { host, vault, call, list, saved, ads: () => current.ads };
}

const entry = (id, extra = {}) => ({ id, chainId: CHAIN, signedTxHex: TX_HEX, summary: id, signedAt: 1, ...extra });

describe('broadcast.queue verifies externally supplied signed bytes', () => {
    const UNVERIFIABLE = signedTxFor({
        inputs: [{ type: 'p2wpkh' }],
        tamper: { input: 0, kind: 'flip' },
    }).txHex;

    it('refuses an unverifiable transaction before enqueue persists anything', async () => {
        const broadcastTx = vi.fn();
        const h = makeHost({ broadcastTx });

        const response = await h.call('broadcast.queue.enqueue', {
            walletId: W,
            chainId: CHAIN,
            signedTxHex: UNVERIFIABLE,
        });

        expect(response.ok).toBe(false);
        expect(response.error).toMatchObject({
            name: 'SignatureMismatchError',
            message: SIGNATURE_MISMATCH_MESSAGE,
        });
        expect(await h.list()).toEqual([]);
        expect(h.saved).toEqual([]);
        expect(broadcastTx).not.toHaveBeenCalled();
    });

    it('refuses an unverifiable persisted entry without broadcasting or removing it', async () => {
        const broadcastTx = vi.fn();
        const bad = entry('bad', { signedTxHex: UNVERIFIABLE });
        const h = makeHost({ entries: [bad], broadcastTx });

        const response = await h.call('broadcast.queue.broadcast', { walletId: W, id: bad.id });

        expect(response.ok).toBe(false);
        expect(response.error).toMatchObject({
            name: 'SignatureMismatchError',
            message: SIGNATURE_MISMATCH_MESSAGE,
        });
        expect(broadcastTx).not.toHaveBeenCalled();
        expect(await h.list()).toEqual([bad]);
    });
});

describe('broadcast.queue.enqueue own-spend admission', () => {
    const enqueue = (h, signedTxHex) => h.call('broadcast.queue.enqueue', {
        walletId: W,
        chainId: CHAIN,
        signedTxHex,
    });

    it('refuses bytes that conflict with a transaction this wallet already sent', async () => {
        const h = makeHost({ broadcastTx: vi.fn(async () => ({ txid: 'sent-a' })) });
        const sent = await h.call('broadcast.signedTx', {
            walletId: W,
            chainId: CHAIN,
            txHex: TX_HEX,
        });
        expect(sent.ok, JSON.stringify(sent.error ?? {})).toBe(true);

        const response = await enqueue(h, TX_HEX_ALT);

        expect(response.ok).toBe(false);
        expect(response.error.name).toBe('InputsAlreadySpentError');
        expect(await h.list()).toEqual([]);
    });

    it('refuses conflicting queued bytes but permits the identical transaction', async () => {
        const h = makeHost({ broadcastTx: vi.fn() });
        expect((await enqueue(h, TX_HEX)).ok).toBe(true);

        const conflict = await enqueue(h, TX_HEX_ALT);
        const identical = await enqueue(h, TX_HEX);

        expect(conflict.ok).toBe(false);
        expect(conflict.error.name).toBe('InputsAlreadySpentError');
        expect(identical.ok, JSON.stringify(identical.error ?? {})).toBe(true);
    });

    it('permits an identical retry while the first enqueue still holds its claim', async () => {
        const firstVerdict = deferred();
        const pendingTxs = memCollection();
        const findBy = pendingTxs.findBy;
        let txidReads = 0;
        pendingTxs.findBy = async (key, value) => {
            if (key === 'txid' && txidReads++ === 0) await firstVerdict.promise;
            return findBy(key, value);
        };
        const h = makeHost({ broadcastTx: vi.fn(), pendingTxs });

        const first = enqueue(h, TX_HEX);
        await vi.waitFor(() => expect(txidReads).toBe(1));
        const retry = await enqueue(h, TX_HEX);
        firstVerdict.resolve();
        const initial = await first;

        expect(retry.ok, JSON.stringify(retry.error ?? {})).toBe(true);
        expect(initial.ok, JSON.stringify(initial.error ?? {})).toBe(true);
        expect(await h.list()).toHaveLength(1);
    });

    it('releases admission after discard so conflicting bytes can replace the entry', async () => {
        const h = makeHost({ broadcastTx: vi.fn() });
        const first = await enqueue(h, TX_HEX);
        expect(first.ok, JSON.stringify(first.error ?? {})).toBe(true);
        expect((await h.call('broadcast.queue.discard', { walletId: W, id: first.result.id })).ok).toBe(true);

        const replacement = await enqueue(h, TX_HEX_ALT);

        expect(replacement.ok, JSON.stringify(replacement.error ?? {})).toBe(true);
    });
});

describe('broadcast.queue.broadcast removes by identity after the network await', () => {
    it('a discard of a lower entry during the broadcast removes the broadcast entry, not its neighbour', async () => {
        const gate = deferred();
        const broadcastTx = vi.fn(() => gate.promise);
        const h = makeHost({ entries: [entry('A'), entry('B'), entry('C')], broadcastTx });

        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: 'C' });
        // Let the handler reach the await on broadcastTx.
        await vi.waitFor(() => expect(broadcastTx).toHaveBeenCalledTimes(1));

        const discard = await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });
        expect(discard.result).toEqual({ discarded: true });

        gate.resolve({ txid: 'tx-C' });
        const res = await inFlight;
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(res.result.txid).toBe('tx-C');

        // C is gone (it broadcast) and B survived (it was never touched).
        expect((await h.list()).map((e) => e.id)).toEqual(['B']);
        expect(h.saved.at(-1)).toEqual({ [W]: [expect.objectContaining({ id: 'B' })] });
    });

    it('a permanent rejection also removes by identity', async () => {
        const gate = deferred();
        const broadcastTx = vi.fn(() => gate.promise);
        const h = makeHost({ entries: [entry('A'), entry('B'), entry('C')], broadcastTx });

        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: 'C' });
        await vi.waitFor(() => expect(broadcastTx).toHaveBeenCalledTimes(1));
        await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });

        gate.reject(new Error('bad-txns-inputs-missingorspent'));
        const res = await inFlight;
        expect(res.ok).toBe(false);
        expect((await h.list()).map((e) => e.id)).toEqual(['B']);
    });

    it('a transient rejection leaves the entry queued', async () => {
        const broadcastTx = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
        const h = makeHost({ entries: [entry('A')], broadcastTx });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok).toBe(false);
        expect((await h.list()).map((e) => e.id)).toEqual(['A']);
    });

    it('backs off transient retries across a host restart without sending twice', async () => {
        let now = 1_000_000;
        const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
        let snapshot = { [W]: [entry('A')] };
        const storage = {
            load: async () => JSON.parse(JSON.stringify(snapshot)),
            save: async (next) => { snapshot = JSON.parse(JSON.stringify(next)); },
            clear: async () => { snapshot = {}; },
        };
        try {
            const firstBroadcast = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
            const first = makeHost({ storage, broadcastTx: firstBroadcast });
            const rejected = await first.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
            expect(rejected.ok).toBe(false);
            expect(rejected.error).toMatchObject({
                name: 'BroadcastFailedTransientError',
                retryAfterMs: 1_000,
            });
            expect(firstBroadcast).toHaveBeenCalledTimes(1);
            expect(snapshot[W]).toEqual([
                expect.objectContaining({ id: 'A', retryAttempt: 1, nextRetryAt: now + 1_000 }),
            ]);

            const restartedBroadcast = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
            const restarted = makeHost({ storage, broadcastTx: restartedBroadcast });
            expect(await restarted.list()).toHaveLength(1);
            expect(await restarted.list()).toHaveLength(1);

            const early = await restarted.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
            expect(early.ok).toBe(false);
            expect(early.error).toMatchObject({
                name: 'BroadcastFailedTransientError',
                retryAfterMs: 1_000,
            });
            expect(restartedBroadcast).not.toHaveBeenCalled();

            now += 1_000;
            const retried = await restarted.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
            expect(retried.ok).toBe(false);
            expect(retried.error.retryAfterMs).toBe(2_000);
            expect(restartedBroadcast).toHaveBeenCalledTimes(1);
            expect(snapshot[W]).toEqual([
                expect.objectContaining({ id: 'A', retryAttempt: 2, nextRetryAt: now + 2_000 }),
            ]);
        } finally {
            nowSpy.mockRestore();
        }
    });

    it('ignores a retry deadline inflated by a backward clock correction', async () => {
        const broadcastTx = vi.fn(async () => ({ txid: 'tx-A' }));
        const h = makeHost({
            entries: [entry('A', { retryAttempt: 1, nextRetryAt: Date.now() + 3_600_000 })],
            broadcastTx,
        });

        const result = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(result.ok, JSON.stringify(result.error ?? {})).toBe(true);
        expect(broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('keeps a legitimate in-cap retry pause', async () => {
        const broadcastTx = vi.fn();
        const h = makeHost({
            entries: [entry('A', { retryAttempt: 7, nextRetryAt: Date.now() + 30_000 })],
            broadcastTx,
        });

        const result = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(result.ok).toBe(false);
        expect(result.error).toMatchObject({ name: 'BroadcastFailedTransientError' });
        expect(broadcastTx).not.toHaveBeenCalled();
    });

    it('a second broadcast of the same entry fails before it reaches the network', async () => {
        const gate = deferred();
        const broadcastTx = vi.fn(() => gate.promise);
        const h = makeHost({ entries: [entry('A')], broadcastTx });

        const first = h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        const second = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(second.ok).toBe(false);
        expect(second.error.message).toMatch(/already being broadcast/);

        gate.resolve('tx-A');
        expect((await first).ok).toBe(true);
        expect(broadcastTx).toHaveBeenCalledTimes(1);

        // The claim is released with the handler: the entry is gone, so the
        // route now reports it missing rather than in flight.
        const third = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(third.error.message).toMatch(/no queued entry/);
    });
});

describe('broadcast.queue.broadcast books the ADS verdict the entry carries', () => {
    const mainEntry = (id, extra = {}) => entry(id, { chainId: MAIN, ...extra });

    it.each([
        ['lands', vi.fn(async () => ({ txid: 'tx-A' }))],
        ['is already known', vi.fn(async () => { throw new Error('txn-already-known'); })],
    ])('books a keyed verdict before terminal settlement when the retry %s', async (_label, broadcastTx) => {
        const terminal = deferred();
        const pendingTxs = memCollection();
        const update = pendingTxs.update;
        pendingTxs.update = async (id, decide) => {
            const next = decide(await pendingTxs.get(id));
            if (next?.status === 'broadcast') await terminal.promise;
            return update(id, () => next);
        };
        await pendingTxs.put({
            id: 'p1', chain: 'bitcoin', network: 'mainnet', fromAddress: OWNED_ADDR,
            status: 'queued', txHex: TX_HEX,
        });
        const adsCommit = {
            chainId: MAIN, donationIncluded: false, mainnet: true, bookingKey: 'p1',
        };
        const h = makeHost({
            entries: [mainEntry('A', { pendingTxId: 'p1', adsCommit })], pendingTxs, broadcastTx,
        });

        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        await vi.waitFor(() => expect(h.ads().queued).toBe('30.05'));
        expect(await pendingTxs.get('p1')).toMatchObject({ status: 'broadcasting' });
        terminal.resolve();
        expect((await inFlight).ok).toBe(true);
    });

    it('donationIncluded=true takes the donated amount off the queue once the bytes land', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: PAID })],
            broadcastTx: vi.fn(async () => ({ txid: 'tx-A' })),
        });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.ads()).toMatchObject({ donated: '25', queued: '5.05', donationCount: 1 });
    });

    it('donationIncluded=false only accrues this send', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: { chainId: MAIN, donationIncluded: false } })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(h.ads()).toMatchObject({ donated: '0', queued: '30.05', donationCount: 0 });
    });

    it('an entry from an older build that carried no amount only accrues', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: { chainId: MAIN, donationIncluded: true } })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(h.ads()).toMatchObject({ donated: '0', queued: '30.05', donationCount: 0 });
    });

    it('a regtest entry neither accrues nor takes anything off the queue', async () => {
        const h = makeHost({
            entries: [entry('A', { adsCommit: { ...PAID, chainId: CHAIN } })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect(h.vault.settings.put).not.toHaveBeenCalled();
        expect(h.ads()).toMatchObject({ donated: '0', queued: '30', donationCount: 0 });
    });

    it('an entry whose verdict says it was not a mainnet send does not accrue', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: { chainId: MAIN, donationIncluded: false, mainnet: false } })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(h.vault.settings.put).not.toHaveBeenCalled();
    });

    it('an entry with no verdict books nothing', async () => {
        const h = makeHost({ entries: [mainEntry('A')], broadcastTx: vi.fn(async () => 'tx-A') });
        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(h.vault.settings.put).not.toHaveBeenCalled();
    });

    it('a failed broadcast books nothing and still surfaces the error', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: { chainId: MAIN, donationIncluded: true } })],
            broadcastTx: vi.fn(async () => { throw new Error('ECONNREFUSED'); }),
        });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok).toBe(false);
        expect(res.error.message).toMatch(/ECONNREFUSED/);
        expect(h.vault.settings.put).not.toHaveBeenCalled();
    });

    it('books the verdict once when the node answers the retry as already known', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: PAID })],
            broadcastTx: vi.fn(async () => { throw new Error('txn-already-known'); }),
        });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.ads()).toMatchObject({ donated: '25', donationCount: 1 });
    });

    it('books a resumed claim the node already knows once', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { resumedClaim: true, adsCommit: { chainId: MAIN, donationIncluded: true } })],
            broadcastTx: vi.fn(async () => { throw new Error('txn-already-known'); }),
        });
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        // The interrupted attempt died inside the network call, before any booking,
        // so the already-known answer is the only exit that can book this verdict.
        // It carried no amount, so it only accrues.
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.ads()).toMatchObject({ donated: '0', queued: '30.05', donationCount: 0 });
    });

    it('a resumed claim the node already knows is booked once and a second press finds no entry', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { resumedClaim: true, adsCommit: PAID })],
            broadcastTx: vi.fn(async () => { throw new Error('txn-already-known'); }),
        });
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(false);
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.ads()).toMatchObject({ donated: '25', queued: '5.05', donationCount: 1 });
    });

    it('a resumed claim without a verdict books nothing when the node already knows it', async () => {
        const h = makeHost({
            entries: [entry('A', { resumedClaim: true })],
            broadcastTx: vi.fn(async () => { throw new Error('txn-already-known'); }),
        });
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect(h.vault.settings.put).not.toHaveBeenCalled();
    });

    it('a resumed claim whose retry lands books its carried amount once', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { resumedClaim: true, adsCommit: PAID })],
            broadcastTx: vi.fn(async () => ({ txid: 'tx-A' })),
        });
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.ads()).toMatchObject({ donated: '25', queued: '5.05', donationCount: 1 });
    });

    it('a settings write failure never turns a landed broadcast into an error', async () => {
        const h = makeHost({
            entries: [mainEntry('A', { adsCommit: { chainId: MAIN, donationIncluded: true } })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        h.vault.settings.put.mockImplementation(async () => { throw new Error('vault locked'); });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
            expect(res.ok).toBe(true);
            expect(res.result.txid).toBe('tx-A');
            expect(await h.list()).toEqual([]);
        } finally {
            warn.mockRestore();
        }
    });
});

describe('the host queue settles the PendingTx half it was handed', () => {
    const queuedRecord = (id) => ({
        id, chain: 'bitcoin', network: 'regtest', fromAddress: OWNED_ADDR,
        status: 'queued', txHex: TX_HEX, txid: null, error: 'offline',
    });

    it('a successful broadcast moves the record from queued to broadcast', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => ({ txid: 'tx-A' })),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        const rec = await h.vault.pendingTxs.get('p1');
        expect(rec.status).toBe('broadcast');
        expect(rec.txid).toBe('tx-A');
        expect(rec.error).toBeNull();
        expect(typeof rec.broadcastAt).toBe('string');
    });

    it('a successful broadcast settles every PendingTx merged into the row', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => ({ txid: 'tx-A' })),
            ...ownedWalletTables(),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        await h.vault.pendingTxs.put(queuedRecord('p2'));
        await h.list();

        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });

        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });
        expect(await h.vault.pendingTxs.get('p2')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });
        expect(await h.list()).toEqual([]);
    });

    it('a permanent rejection moves the record to failed; a transient one leaves it queued', async () => {
        const perm = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => { throw new Error('bad-txns-inputs-missingorspent'); }),
        });
        await perm.vault.pendingTxs.put(queuedRecord('p1'));
        await perm.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(await perm.vault.pendingTxs.get('p1')).toMatchObject({ status: 'failed', error: 'bad-txns-inputs-missingorspent' });

        const trans = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => { throw new Error('ECONNREFUSED'); }),
        });
        await trans.vault.pendingTxs.put(queuedRecord('p1'));
        await trans.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect((await trans.vault.pendingTxs.get('p1')).status).toBe('queued');
    });

    it('a broadcast of an entry a discard is still retiring is refused before it reaches the network', async () => {
        const records = memCollection();
        await records.put(queuedRecord('p1'));
        const broadcastTx = vi.fn(async () => 'tx-A');
        const h = makeHost({ entries: [entry('A', { pendingTxId: 'p1' })], broadcastTx, pendingTxs: records });
        await h.list();
        // Park the discard on its read of p1, after the load has finished reading it.
        const hold = deferred();
        const read = records.get;
        records.get = async (id) => { if (id === 'p1') await hold.promise; return read(id); };

        const discarding = h.call('broadcast.queue.discard', { walletId: W, id: 'A' });
        const racingCall = h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
        hold.resolve();
        const racing = await racingCall;
        expect(racing.ok).toBe(false);
        expect(racing.error.message).toMatch(/already being broadcast/);
        expect(broadcastTx).not.toHaveBeenCalled();
        expect((await discarding).result).toEqual({ discarded: true });
        expect(await read('p1')).toBeNull();
        expect(await h.list()).toEqual([]);
    });

    it('discard retires the queued record', async () => {
        const h = makeHost({ entries: [entry('A', { pendingTxId: 'p1' })], broadcastTx: vi.fn() });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        const res = await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });
        expect(res.result).toEqual({ discarded: true });
        expect(await h.vault.pendingTxs.get('p1')).toBeNull();
        expect(await h.list()).toEqual([]);
    });

    it('permanent rejection and discard settle every PendingTx merged into a row', async () => {
        const rejected = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => { throw new Error('bad-txns-inputs-missingorspent'); }),
            ...ownedWalletTables(),
        });
        await rejected.vault.pendingTxs.put(queuedRecord('p1'));
        await rejected.vault.pendingTxs.put(queuedRecord('p2'));
        await rejected.list();
        await rejected.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect((await rejected.vault.pendingTxs.get('p1')).status).toBe('failed');
        expect((await rejected.vault.pendingTxs.get('p2')).status).toBe('failed');

        const discarded = makeHost({
            entries: [entry('B', { pendingTxId: 'p3' })], broadcastTx: vi.fn(), ...ownedWalletTables(),
        });
        await discarded.vault.pendingTxs.put(queuedRecord('p3'));
        await discarded.vault.pendingTxs.put(queuedRecord('p4'));
        await discarded.list();
        await discarded.call('broadcast.queue.discard', { walletId: W, id: 'B' });
        expect(await discarded.vault.pendingTxs.get('p3')).toBeNull();
        expect(await discarded.vault.pendingTxs.get('p4')).toBeNull();
    });

    it('ignores sibling PendingTx ids supplied by queue storage', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1', siblingPendingTxIds: ['p2'] })],
            broadcastTx: vi.fn(async () => ({ txid: 'tx-A' })),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        await h.vault.pendingTxs.put(queuedRecord('p2'));

        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);

        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast' });
        expect(await h.vault.pendingTxs.get('p2')).toMatchObject({ status: 'queued' });
    });

    it('discard retires every PendingTx represented by a deduplicated row', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(),
            ...ownedWalletTables(),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        await h.vault.pendingTxs.put(queuedRecord('p2'));
        await h.list();

        const res = await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });

        expect(res.result).toEqual({ discarded: true });
        expect(await h.vault.pendingTxs.get('p1')).toBeNull();
        expect(await h.vault.pendingTxs.get('p2')).toBeNull();
        expect(await h.list()).toEqual([]);
    });

    it('a record that already left queued is not rewritten', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        await h.vault.pendingTxs.put({ ...queuedRecord('p1'), status: 'indexed', txid: 'tx-A' });
        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect((await h.vault.pendingTxs.get('p1')).status).toBe('indexed');
    });

    it('an entry with no record (renderer enqueue) and a locked vault both still broadcast', async () => {
        const plain = makeHost({ entries: [entry('A')], broadcastTx: vi.fn(async () => 'tx-A') });
        expect((await plain.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);

        const locked = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        locked.vault.pendingTxs.update = async () => { throw new Error('VaultStateError: vault is closed'); };
        const res = await locked.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok).toBe(true);
        expect(await locked.list()).toEqual([]);
    });
});

describe('a settlement the vault refused survives the entry that owed it', () => {
    const queuedRecord = (id) => ({
        id, chain: 'bitcoin', network: 'regtest', fromAddress: OWNED_ADDR,
        status: 'queued', txHex: TX_HEX, txid: null, error: 'offline',
    });
    const KEY = 'xchain.broadcastQueue';

    /** chrome.storage.local double, callback-shaped like the real one. */
    function fakeChrome() {
        const store = {};
        return {
            store,
            api: {
                runtime: {},
                storage: {
                    local: {
                        get: (key, cb) => cb({ [key]: store[key] }),
                        set: (obj, cb) => { Object.assign(store, JSON.parse(JSON.stringify(obj))); cb(); },
                        remove: (key, cb) => { delete store[key]; cb(); },
                    },
                },
            },
        };
    }

    it('a vault that will not take the write settles the record on the next list', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => 'tx-A'),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        const open = h.vault.pendingTxs.update;
        h.vault.pendingTxs.update = async () => { throw new Error('VaultStateError: vault is closed'); };

        // The bytes land and the entry leaves the queue, so nothing but the
        // journal still names the record the broadcast settles.
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect(await h.list()).toEqual([]);

        h.vault.pendingTxs.update = open;
        await h.list();
        const rec = await h.vault.pendingTxs.get('p1');
        expect(rec.status).toBe('broadcast');
        expect(rec.txid).toBe('tx-A');
        expect(rec.error).toBeNull();
    });

    it('journals every merged PendingTx when the vault is unavailable', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => 'tx-A'),
            ...ownedWalletTables(),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        await h.vault.pendingTxs.put(queuedRecord('p2'));
        await h.list();
        const open = h.vault.pendingTxs.update;
        h.vault.pendingTxs.update = async () => { throw new Error('VaultStateError: vault is closed'); };

        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        h.vault.pendingTxs.update = open;
        await h.list();

        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });
        expect(await h.vault.pendingTxs.get('p2')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });
    });

    it('a permanent rejection the vault refused reaches the record too', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => { throw new Error('bad-txns-inputs-missingorspent'); }),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        const open = h.vault.pendingTxs.update;
        h.vault.pendingTxs.update = async () => { throw new Error('VaultStateError: vault is closed'); };

        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        h.vault.pendingTxs.update = open;
        await h.list();
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({
            status: 'failed', error: 'bad-txns-inputs-missingorspent',
        });
    });

    it('a discard the vault refused still retires the record', async () => {
        const h = makeHost({ entries: [entry('A', { pendingTxId: 'p1' })], broadcastTx: vi.fn() });
        await h.vault.pendingTxs.put(queuedRecord('p1'));
        const open = h.vault.pendingTxs.get;
        h.vault.pendingTxs.get = async () => { throw new Error('VaultStateError: vault is closed'); };

        expect((await h.call('broadcast.queue.discard', { walletId: W, id: 'A' })).result)
            .toEqual({ discarded: true });

        h.vault.pendingTxs.get = open;
        await h.list();
        expect(await h.vault.pendingTxs.get('p1')).toBeNull();
    });

    it('the owed write survives a worker restart, under the queue key alone', async () => {
        const fake = fakeChrome();
        const prior = globalThis.chrome;
        globalThis.chrome = fake.api;
        try {
            fake.store[KEY] = { queues: { [W]: [entry('A', { pendingTxId: 'p1' })] } };
            const records = memCollection();
            await records.put(queuedRecord('p1'));

            const locked = makeHost({
                storage: createBroadcastQueueStorage(),
                pendingTxs: {
                    ...records,
                    update: async () => { throw new Error('VaultStateError: vault is closed'); },
                },
                broadcastTx: vi.fn(async () => 'tx-A'),
            });
            expect((await locked.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
            await new Promise((r) => setTimeout(r, 0));

            // The wallet wipe clears the local store by enumerated key, so the
            // journal has to share the key the queue already registers.
            expect(Object.keys(fake.store)).toEqual([KEY]);
            expect((await records.get('p1')).status).toBe('queued');

            // A fresh worker over the same store: the queue is empty, and the
            // journal is the only thing that still knows what the bytes did.
            const broadcastTx = vi.fn(async () => 'tx-A');
            const reopened = makeHost({
                storage: createBroadcastQueueStorage(),
                pendingTxs: records,
                broadcastTx,
            });
            expect(await reopened.list()).toEqual([]);
            expect(broadcastTx).not.toHaveBeenCalled();
            expect(await records.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });

            // The drained journal leaves nothing behind for the next boot.
            await new Promise((r) => setTimeout(r, 0));
            expect(fake.store[KEY].settlements).toEqual([]);
        } finally {
            if (prior === undefined) delete globalThis.chrome;
            else globalThis.chrome = prior;
        }
    });
});

describe('a failed rehydrate never lets the next mutation erase the persisted queue', () => {
    /**
     * Host over a storage double that can be switched between "unreadable"
     * and "readable", backed by a single mutable snapshot both the load and
     * the save see. Two wallets, because the erasure guarded against here is
     * cross-wallet: a failed read of A followed by an enqueue for B must never
     * write a snapshot in which A never existed.
     */
    function makeTwoWalletHost() {
        let readable = false;
        let backing = { w1: [entry('A1')] };
        const saves = [];
        const storage = {
            load: async () => {
                if (!readable) throw new Error('storage unreadable');
                return JSON.parse(JSON.stringify(backing));
            },
            save: async (snapshot) => {
                backing = JSON.parse(JSON.stringify(snapshot));
                saves.push(JSON.parse(JSON.stringify(snapshot)));
            },
            clear: async () => { backing = {}; },
        };
        const tracker = trackerFor([...SIGNED.prevouts, ...SIGNED_OTHER.prevouts], networks.regtest);
        const sdk = {
            encoder: { broadcastTx: vi.fn(), getUTXOs: tracker.getUTXOs },
            wallet: { getBitcoinNetwork: () => networks.regtest },
        };
        const host = createBackgroundHost({
            vault: {
                pendingTxs: memCollection(),
                wallets: { list: async () => [{ id: 'w1' }, { id: 'w2' }] },
                settings: { get: async () => adsSettings(), put: async () => {} },
            },
            chainRegistry: { get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }), list: () => [] },
            sdkRegistry: { get: () => sdk, for: () => sdk },
            signerPool: { get: () => null, has: () => false },
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStorage: storage,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const call = async (type, request) => host.handle({ type, request });
        // pushQueueEntry persists fire-and-forget, so let the microtask and
        // timer queues drain before asserting on what storage received.
        const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
        return {
            call,
            settle,
            saves,
            backing: () => backing,
            recover: () => { readable = true; },
        };
    }

    it('skips the save while the read is failing, so wallet A survives an enqueue for wallet B', async () => {
        const h = makeTwoWalletHost();
        await h.settle();

        const res = await h.call('broadcast.queue.enqueue', {
            walletId: 'w2', chainId: CHAIN, signedTxHex: TX_HEX, summary: 'B1',
        });
        expect(res.ok).toBe(true);
        await h.settle();

        // The mutation is live in this process...
        expect((await h.call('broadcast.queue.list', { walletId: 'w2' })).result).toHaveLength(1);
        // ...but nothing was written over the snapshot the failed read never
        // delivered. Before the fix the queue latched as "loaded" anyway and
        // this save landed as { w2: [B1] }, deleting wallet A's signed txs.
        expect(h.saves).toEqual([]);
        expect(h.backing()).toEqual({ w1: [entry('A1')] });
    });

    it('merges the recovered snapshot with the entries queued while degraded', async () => {
        const h = makeTwoWalletHost();
        await h.settle();
        await h.call('broadcast.queue.enqueue', {
            walletId: 'w2', chainId: CHAIN, signedTxHex: TX_HEX, summary: 'B1',
        });
        await h.settle();

        h.recover();
        const w1 = (await h.call('broadcast.queue.list', { walletId: 'w1' })).result;
        expect(w1.map((e) => e.id)).toEqual(['A1']);

        // The next mutation now writes a snapshot holding BOTH wallets.
        await h.call('broadcast.queue.enqueue', {
            walletId: 'w2', chainId: CHAIN, signedTxHex: TX_HEX_OTHER, summary: 'B2',
        });
        await h.settle();
        expect(h.saves.length).toBeGreaterThan(0);
        const last = h.saves[h.saves.length - 1];
        expect(last.w1).toEqual([entry('A1')]);
        expect(last.w2.map((e) => e.signedTxHex)).toEqual([TX_HEX, TX_HEX_OTHER]);
    });

    it('retries the load on the next access instead of latching the dead read', async () => {
        const h = makeTwoWalletHost();
        await h.settle();
        expect((await h.call('broadcast.queue.list', { walletId: 'w1' })).result).toEqual([]);
        h.recover();
        expect((await h.call('broadcast.queue.list', { walletId: 'w1' })).result.map((e) => e.id))
            .toEqual(['A1']);
    });
});

describe('submitAction hands the queue what it needs to settle both halves', () => {
    it('names the PendingTx it stamped queued and carries the ADS verdict of the signed bytes', async () => {
        let settings = adsSettings();
        const vault = {
            pendingTxs: memCollection(),
            settings: {
                get: vi.fn(async () => JSON.parse(JSON.stringify(settings))),
                put: vi.fn(async (r) => { settings = JSON.parse(JSON.stringify(r)); }),
            },
        };
        const sdk = {
            encoder: { createTx: vi.fn(), broadcastTx: vi.fn(async () => { throw new Error('ECONNREFUSED'); }) },
            actions: { createAction: vi.fn() },
            wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
        };
        const signer = {
            kind: 'software',
            signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: 'txid-1' })),
        };
        const onBroadcastFailure = vi.fn(async () => {});
        afterLaunch();
        try {
            await expect(submitAction({
                vault,
                walletId: W,
                chainRegistry: { get: () => descriptorFor(MAIN) },
                sdkRegistry: { get: () => sdk },
                chainId: MAIN,
                actionData: { action: 'ISSUE', params: { TICK: 'JDOG' } },
                encoderOpts: { pubkey: 'pub' },
                prebuiltPsbt: {
                    psbtHex: 'PSBT', encoding: 'OP_RETURN', actionString: 'ISSUE|0|JDOG', version: 0,
                    deferredFeeOutput: null, deferredOutputs: [],
                    adsDonation: { included: true, fiat: '25', currency: 'USD' },
                },
                pendingTxMeta: { fromAddress: 'from', toAddress: 'to', actionSummary: 'Issue JDOG' },
                signer,
                signingPaths: [{ inputIndex: 0, path: 'm/0' }],
                onBroadcastFailure,
            })).rejects.toThrow();
        } finally {
            vi.restoreAllMocks();
        }

        expect(onBroadcastFailure).toHaveBeenCalledTimes(1);
        const payload = onBroadcastFailure.mock.calls[0][0];
        const [record] = await vault.pendingTxs.list();
        expect(record.status).toBe('queued');
        expect(payload.pendingTxId).toBe(record.id);
        // The verdict names the claim these bytes hold, so the queue settles it,
        // and books under the record id, the key every booking of this send shares.
        expect(payload.adsCommit).toEqual({
            ...PAID, mainnet: true, reservationId: record.id, bookingKey: record.id, encoding: 'OP_RETURN',
        });
        // Nothing books on the failed attempt (the queued tx is what donates),
        // but the claim stays held while the bytes wait in the queue.
        expect(settings.ads).toMatchObject({ queued: '30', donated: '0', donationCount: 0 });
        expect(settings.ads.reserved).toMatchObject({ id: record.id, fiat: '25', currency: 'USD', pendingTxId: record.id });
    });

    /**
     * The PendingTx record and the host queue are INDEPENDENT durability
     * halves. A failing vault write must not abort the catch block before the
     * enqueue runs: a broken vault would take the healthy half down with it
     * and hand the caller a storage error where the classified broadcast error
     * belongs.
     */
    function broadcastFailingSubmit({ putFails, broadcastError }) {
        const puts = [];
        const vault = {
            pendingTxs: {
                ...memCollection(),
                put: vi.fn(async (rec) => {
                    puts.push(JSON.parse(JSON.stringify(rec)));
                    if (putFails(rec)) throw new Error('VaultWriteError: disk full');
                }),
            },
            settings: { get: async () => adsSettings(), put: vi.fn(async () => {}) },
        };
        const sdk = {
            encoder: { createTx: vi.fn(), broadcastTx: vi.fn(async () => { throw broadcastError; }) },
            actions: { createAction: vi.fn() },
            wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
        };
        const onBroadcastFailure = vi.fn(async () => {});
        const run = () => submitAction({
            vault,
            walletId: W,
            chainRegistry: { get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }) },
            sdkRegistry: { get: () => sdk },
            chainId: CHAIN,
            actionData: { action: 'ISSUE', params: { TICK: 'JDOG' } },
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: {
                psbtHex: 'PSBT', encoding: 'OP_RETURN', actionString: 'ISSUE|0|JDOG', version: 0,
                deferredFeeOutput: null, deferredOutputs: [], adsDonation: null,
            },
            pendingTxMeta: { fromAddress: 'from', toAddress: 'to', actionSummary: 'Issue JDOG' },
            signer: {
                kind: 'software',
                signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: 'txid-1' })),
            },
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
            onBroadcastFailure,
        });
        return { run, onBroadcastFailure, puts };
    }

    it('still enqueues the signed bytes when the queued PendingTx write rejects', async () => {
        const h = broadcastFailingSubmit({
            putFails: (rec) => rec.status === 'queued',
            broadcastError: new Error('ECONNREFUSED'),
        });
        const err = await h.run().then(() => null, (e) => e);

        // The classified broadcast error is what the caller switches on; a
        // storage error here sends it down the re-compose branch instead.
        expect(err?.name).toBe('BroadcastFailedTransientError');
        expect(err.pendingTxWriteError).toMatch(/VaultWriteError/);
        // The independent half still ran, carrying the signed bytes.
        expect(h.onBroadcastFailure).toHaveBeenCalledTimes(1);
        expect(h.onBroadcastFailure.mock.calls[0][0].signedTxHex).toBe('TX(PSBT)');
    });

    it('keeps the permanent classification when the failed PendingTx write rejects', async () => {
        const h = broadcastFailingSubmit({
            putFails: (rec) => rec.status === 'failed',
            broadcastError: new Error('bad-txns-inputs-missingorspent'),
        });
        const err = await h.run().then(() => null, (e) => e);

        expect(err?.name).toBe('BroadcastFailedPermanentError');
        // A permanent rejection has nothing to queue, and that must not change.
        expect(h.onBroadcastFailure).not.toHaveBeenCalled();
    });
});

describe('submitAction never retires a transaction the network already holds as failed', () => {
    // `answers` scripts broadcastTx per call; `phase1Sign` / `phase2Sign` replace the signer per PSBT.
    function landedSubmit({
        encoding = 'OP_RETURN', answers = [], spendP2sh, phase1Sign, phase2Sign, waitForTxid, putFails = () => false,
        chainId = CHAIN,
    } = {}) {
        const puts = [];
        const pendingTxs = memCollection();
        let settings = adsSettings();
        const vault = {
            pendingTxs: {
                ...pendingTxs,
                put: vi.fn(async (rec) => {
                    puts.push(JSON.parse(JSON.stringify(rec)));
                    if (putFails(rec)) throw new Error('VaultWriteError: disk full');
                    await pendingTxs.put(rec);
                }),
            },
            settings: {
                get: vi.fn(async () => JSON.parse(JSON.stringify(settings))),
                put: vi.fn(async (r) => { settings = JSON.parse(JSON.stringify(r)); }),
            },
        };
        let n = 0;
        const sdk = {
            encoder: {
                createTx: vi.fn(),
                broadcastTx: vi.fn(async () => { const a = answers[n++]; if (a instanceof Error) throw a; return {}; }),
                spendP2sh: spendP2sh ?? vi.fn(async () => ({ psbt: 'PHASE2' })),
            },
            actions: { createAction: vi.fn() },
            wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
        };
        const sign = async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: `txid-${psbtHex}` });
        const signer = {
            kind: 'software',
            signPsbt: vi.fn(async (req) => {
                const own = req.psbtHex === 'PHASE2' ? phase2Sign : phase1Sign;
                return own ? own(req) : sign(req);
            }),
        };
        const onBroadcastFailure = vi.fn(async () => {});
        const run = () => submitAction({
            vault,
            walletId: W,
            chainRegistry: { get: () => descriptorFor(chainId) },
            sdkRegistry: { get: () => sdk },
            chainId,
            actionData: { action: 'ISSUE', params: { TICK: 'JDOG' } },
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: {
                psbtHex: 'PHASE1', encoding, actionString: 'ISSUE|0|JDOG', version: 0,
                deferredFeeOutput: null, deferredOutputs: [], adsDonation: { included: true },
            },
            pendingTxMeta: { fromAddress: 'from', toAddress: 'to', actionSummary: 'Issue JDOG' },
            signer,
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
            waitForTxid,
            onBroadcastFailure,
        });
        return { run, puts, sdk, vault, onBroadcastFailure, last: () => puts[puts.length - 1] };
    }

    it('settles a first broadcast the node already holds as broadcast and books ADS once', async () => {
        afterLaunch();
        try {
            const h = landedSubmit({ chainId: MAIN, answers: [new Error('Encoder RPC error: txn-already-in-mempool')] });
            const result = await h.run();
            expect(result.txid).toBe('txid-PHASE1');
            expect(h.puts.some((p) => p.status === 'failed')).toBe(false);
            expect(h.last()).toMatchObject({ status: 'broadcast', txid: 'txid-PHASE1' });
            expect(h.last().broadcastAt).toBeTruthy();
            expect(h.onBroadcastFailure).not.toHaveBeenCalled();
            expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('books no ADS for a regtest send the node already holds', async () => {
        const h = landedSubmit({ answers: [new Error('Encoder RPC error: txn-already-in-mempool')] });
        await h.run();
        expect(h.vault.settings.put).not.toHaveBeenCalled();
    });

    it('keeps a broadcast record live when the indexer wait gives up, and rethrows the wait error untouched', async () => {
        const waitErr = legNotIndexedError({ chainState: 'mempool', legLabel: 'leg 1', txid: 'txid-PHASE1', patienceMs: 1, isChunk: false });
        const h = landedSubmit({ answers: ['ok'], waitForTxid: vi.fn(async () => { throw waitErr; }) });
        const err = await h.run().then(() => null, (e) => e);
        expect(err).toBe(waitErr);
        expect(legMayBeOnChain(err)).toBe(true);
        expect(h.last()).toMatchObject({ status: 'broadcast', txid: 'txid-PHASE1' });
        expect(h.last().error).toBeTruthy();
    });

    it('keeps the original wait error when the catch write is refused', async () => {
        const waitErr = legNotIndexedError({ chainState: 'confirmed', legLabel: 'leg 1', txid: 'txid-PHASE1', patienceMs: 1, isChunk: false });
        const h = landedSubmit({
            answers: ['ok'],
            waitForTxid: vi.fn(async () => { throw waitErr; }),
            putFails: (rec) => typeof rec.error === 'string' && rec.error.length > 0,
        });
        const err = await h.run().then(() => null, (e) => e);
        expect(err).toBe(waitErr);
        expect(err.pendingTxWriteError).toMatch(/VaultWriteError/);
    });

    it.each([
        ['spendP2sh rejects', { spendP2sh: vi.fn(async () => { throw new Error('encoder down'); }) }],
        ['the phase-2 signature is refused', { phase2Sign: async () => { throw new Error('user rejected on device'); } }],
    ])('broadcasts no P2SH phase 1 and marks the send failed when %s', async (_label, opts) => {
        const h = landedSubmit({ encoding: 'P2SH', answers: ['ok'], ...opts });
        await expect(h.run()).rejects.toThrow();
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(h.last().status).toBe('failed');
    });

    it('still marks a send failed when the phase-1 signature is refused', async () => {
        const h = landedSubmit({ phase1Sign: async () => { throw new Error('user rejected on device'); } });
        await expect(h.run()).rejects.toThrow(/user rejected/);
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(h.last().status).toBe('failed');
    });

    it('still marks a send failed when the broadcasting claim cannot be written', async () => {
        const h = landedSubmit({ putFails: (rec) => rec.status === 'broadcasting' });
        await expect(h.run()).rejects.toThrow(/VaultWriteError/);
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(h.last().status).toBe('failed');
    });
});

describe('a reload rebuilds the queue from the durable PendingTx half', () => {
    const A_ADDR = 'bcrt1qwallet-a';
    const B_ADDR = 'bcrt1qwallet-b';
    const W2 = 'w2';

    const queuedRecord = (id, fromAddress, extra = {}) => ({
        id,
        chain: 'bitcoin',
        network: 'regtest',
        fromAddress,
        toAddress: 'bcrt1qdest',
        action: 'SEND',
        actionSummary: `Send from ${fromAddress}`,
        status: 'queued',
        txHex: TX_HEX,
        txid: null,
        error: 'ECONNREFUSED',
        createdAt: '2026-01-01T00:00:00.000Z',
        ...extra,
    });

    /** Two wallets, one account and one address each: the ownership join's input. */
    const tables = () => ({
        wallets: {
            list: async () => [{ id: W }, { id: W2 }],
            get: async (id) => ({ id, importedKeys: [] }),
        },
        accounts: {
            findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []),
        },
        addresses: {
            list: async () => ([
                {
                    id: 'addr-a', accountId: `acct-${W}`,
                    chain: 'bitcoin', network: 'regtest', address: A_ADDR,
                },
                {
                    id: 'addr-b', accountId: `acct-${W2}`,
                    chain: 'bitcoin', network: 'regtest', address: B_ADDR,
                },
            ]),
        },
    });

    const withRecords = async (records) => {
        const store = memCollection();
        for (const r of records) await store.put(r);
        return store;
    };

    it('lists a signed transaction whose queue entry the local store never kept', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx: vi.fn(), ...tables() });

        const listed = await h.list();
        expect(listed).toHaveLength(1);
        expect(listed[0]).toMatchObject({
            chainId: CHAIN,
            signedTxHex: TX_HEX,
            pendingTxId: 'p1',
            summary: `Send from ${A_ADDR}`,
        });
    });

    it('rebuilds duplicate PendingTx records as one row and settles both', async () => {
        const records = await withRecords([
            queuedRecord('p1', A_ADDR),
            queuedRecord('p2', A_ADDR),
        ]);
        const h = makeHost({
            entries: [], pendingTxs: records, broadcastTx: vi.fn(async () => 'tx-shared'), ...tables(),
        });

        const listed = await h.list();
        expect(listed).toEqual([expect.objectContaining({
            pendingTxId: 'p1', siblingPendingTxIds: ['p2'],
        })]);
        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: listed[0].id })).ok).toBe(true);
        expect(await records.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-shared' });
        expect(await records.get('p2')).toMatchObject({ status: 'broadcast', txid: 'tx-shared' });
        expect(await h.list()).toEqual([]);
    });

    it('settles duplicate records when broadcast is called directly after restart', async () => {
        const records = await withRecords([
            queuedRecord('p1', A_ADDR),
            queuedRecord('p2', A_ADDR),
        ]);
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            pendingTxs: records,
            broadcastTx: vi.fn(async () => 'tx-shared'),
            ...tables(),
        });

        expect((await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect(await records.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-shared' });
        expect(await records.get('p2')).toMatchObject({ status: 'broadcast', txid: 'tx-shared' });
    });

    it('retires duplicate records when discard is called directly after restart', async () => {
        const records = await withRecords([
            queuedRecord('p1', A_ADDR),
            queuedRecord('p2', A_ADDR),
        ]);
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            pendingTxs: records,
            broadcastTx: vi.fn(),
            ...tables(),
        });

        const discarded = await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });
        expect(discarded.result).toEqual({ discarded: true });
        expect(await records.get('p1')).toBeNull();
        expect(await records.get('p2')).toBeNull();
    });

    it('rebuilds only the records the asking wallet owns', async () => {
        const records = await withRecords([
            queuedRecord('p1', A_ADDR),
            queuedRecord('p2', B_ADDR),
        ]);
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx: vi.fn(), ...tables() });

        const mine = await h.list();
        expect(mine.map((e) => e.pendingTxId)).toEqual(['p1']);
        expect(mine.map((e) => e.signedTxHex)).toEqual([TX_HEX]);

        const theirs = (await h.call('broadcast.queue.list', { walletId: W2 })).result;
        expect(theirs.map((e) => e.pendingTxId)).toEqual(['p2']);
        expect(theirs.map((e) => e.signedTxHex)).toEqual([TX_HEX]);
    });

    it('restores a raw broadcast record that keeps an owned sender', async () => {
        const records = await withRecords([
            queuedRecord('p-raw', A_ADDR, { action: 'BROADCAST_SIGNED_TX' }),
        ]);
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx: vi.fn(), ...tables() });

        expect(await h.list()).toEqual([
            expect.objectContaining({ pendingTxId: 'p-raw', signedTxHex: TX_HEX }),
        ]);
    });

    it('refuses a raw broadcast record whose sender cannot be attributed', async () => {
        const records = await withRecords([
            queuedRecord('p-unknown', 'unknown', { action: 'BROADCAST_SIGNED_TX' }),
        ]);
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx: vi.fn(), ...tables() });

        expect(await h.list()).toEqual([]);
    });

    it('restores nothing from a vault whose address tables it cannot read', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const t = tables();
        const h = makeHost({
            entries: [],
            pendingTxs: records,
            broadcastTx: vi.fn(),
            ...t,
            addresses: { list: async () => { throw new Error('VaultStateError: vault is closed'); } },
        });

        expect(await h.list()).toEqual([]);
        // Un-latched, so the reconcile runs again once the table answers.
        h.vault.addresses.list = t.addresses.list;
        expect((await h.list()).map((e) => e.pendingTxId)).toEqual(['p1']);
    });

    // The claim before the network lands; the settlement after it does not,
    // which is the shape that leaves a claimed transaction stranded at
    // 'broadcasting' with valid signed bytes and no surface that can see them.
    const strandedClaim = async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const refusesAfterClaim = {
            ...records,
            put: async (rec) => {
                if (rec.status !== 'broadcasting') throw new Error('VaultStateError: vault is closed');
                return records.put(rec);
            },
            update: (id, decide) => records.update(id, (current) => {
                const next = decide(current);
                if (next?.status !== 'broadcasting') throw new Error('VaultStateError: vault is closed');
                return next;
            }),
        };
        const first = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            pendingTxs: refusesAfterClaim,
            broadcastTx: vi.fn(async () => 'tx-A'),
            ...tables(),
        });
        expect((await first.call('broadcast.queue.broadcast', { walletId: W, id: 'A' })).ok).toBe(true);
        expect((await records.get('p1')).status).toBe('broadcasting');
        return records;
    };

    it('rebuilds an interrupted claim as a resumed entry rather than hiding it', async () => {
        const records = await strandedClaim();

        // A fresh worker over an empty local store and the same vault. Reading
        // only 'queued' leaves these signed bytes unreachable from every
        // surface: the History mapper skips a PendingTx with no txid, and the
        // record never leaves 'broadcasting' on its own.
        const broadcastTx = vi.fn(async () => 'tx-A');
        const reopened = makeHost({ entries: [], pendingTxs: records, broadcastTx, ...tables() });
        const listed = await reopened.list();
        expect(listed.map((e) => e.pendingTxId)).toEqual(['p1']);
        expect(listed[0].resumedClaim).toBe(true);
        // Listing is not sending: the user decides.
        expect(broadcastTx).not.toHaveBeenCalled();
    });

    it('settles a resumed claim the node already knows as broadcast, not failed', async () => {
        const records = await strandedClaim();

        // Re-sending the identical bytes is how the wallet learns what happened
        // to them. "Already known" means the node holds this txid, so the
        // transaction was delivered; retiring it as 'failed' here would invite
        // a re-compose, the one action on this path that can spend twice.
        const broadcastTx = vi.fn(async () => { throw new Error('txn-already-known'); });
        const reopened = makeHost({ entries: [], pendingTxs: records, broadcastTx, ...tables() });
        const listed = await reopened.list();
        const res = await reopened.call('broadcast.queue.broadcast', { walletId: W, id: listed[0].id });

        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(res.result.alreadyOnNetwork).toBe(true);
        expect((await records.get('p1')).status).toBe('broadcast');
        expect(await reopened.list()).toEqual([]);
    });

    it('settles a never-claimed entry the node already holds as broadcast, not failed', async () => {
        // A queued entry exists only because an earlier attempt ended ambiguously,
        // so "already known" on these same bytes means they were delivered.
        for (const reject of ['txn-already-known', 'txn-already-in-mempool']) {
            const records = await withRecords([queuedRecord('p1', A_ADDR)]);
            const broadcastTx = vi.fn(async () => { throw new Error(reject); });
            const h = makeHost({ entries: [], pendingTxs: records, broadcastTx, ...tables() });
            const listed = await h.list();
            expect(listed[0].resumedClaim).toBeUndefined();

            const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: listed[0].id });
            expect(res.ok, reject).toBe(true);
            expect(res.result.alreadyOnNetwork).toBe(true);
            expect((await records.get('p1')).status).toBe('broadcast');
            expect(await h.list()).toEqual([]);
        }
    });

    it('reads the already-known reject from a nested cause as the classifier does', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const nested = Object.assign(new Error('Encoder RPC error'), {
            cause: { response: { data: { error: 'txn-already-in-mempool' } } },
        });
        const h = makeHost({
            entries: [], pendingTxs: records, broadcastTx: vi.fn(async () => { throw nested; }), ...tables(),
        });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: (await h.list())[0].id });
        expect(res.ok).toBe(true);
        expect((await records.get('p1')).status).toBe('broadcast');
    });

    it('still retires a never-claimed entry whose inputs are gone as failed', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const broadcastTx = vi.fn(async () => { throw new Error('bad-txns-inputs-missingorspent'); });
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx, ...tables() });
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: (await h.list())[0].id });
        expect(res.ok).toBe(false);
        expect((await records.get('p1')).status).toBe('failed');
    });

    it('does not re-admit an interrupted claim the settlement journal still owes a write to', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR, { status: 'broadcasting' })]);
        const h = makeHost({
            entries: [],
            pendingTxs: records,
            broadcastTx: vi.fn(),
            storage: {
                load: async () => ({}),
                save: async () => {},
                loadSettlements: async () => ([{
                    id: 's1', pendingTxId: 'p1', op: 'patch', patch: { status: 'broadcast', txid: 'tx-A' },
                }]),
                saveSettlements: async () => {},
                clear: async () => {},
            },
            ...tables(),
        });

        // The journal names this record, so its broadcast already resolved and
        // the replay owns it.
        expect(await h.list()).toEqual([]);
    });

    it('does not rebuild an entry the settlement journal still owes a write to', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const h = makeHost({
            pendingTxs: {
                ...records,
                put: async () => { throw new Error('VaultStateError: vault is closed'); },
                update: async () => { throw new Error('VaultStateError: vault is closed'); },
            },
            broadcastTx: vi.fn(),
            storage: {
                load: async () => ({}),
                save: async () => {},
                loadSettlements: async () => ([{
                    id: 's1', pendingTxId: 'p1', op: 'patch', patch: { status: 'broadcast', txid: 'tx-A' },
                }]),
                saveSettlements: async () => {},
                clear: async () => {},
            },
            ...tables(),
        });

        // The record still reads 'queued' only because the replay cannot land.
        expect(await h.list()).toEqual([]);
        expect((await records.get('p1')).status).toBe('queued');
    });

    it('rebuilds once, writes the entry back, and does not duplicate on a second list', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx: vi.fn(), ...tables() });

        expect(await h.list()).toHaveLength(1);
        expect(await h.list()).toHaveLength(1);
        for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
        expect(h.saved.at(-1)[W]).toHaveLength(1);
    });

    it('the rebuilt entry broadcasts and settles the record it came from', async () => {
        const records = await withRecords([queuedRecord('p1', A_ADDR)]);
        const broadcastTx = vi.fn(async () => 'tx-p1');
        const h = makeHost({ entries: [], pendingTxs: records, broadcastTx, ...tables() });

        const [restored] = await h.list();
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: restored.id });
        expect(res.ok, JSON.stringify(res.error ?? {})).toBe(true);
        expect(broadcastTx).toHaveBeenCalledWith(TX_HEX);
        expect(await records.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-p1' });
        expect(await h.list()).toEqual([]);
    });
});

describe('the broadcast route claims its record before the bytes go out', () => {
    const queuedRecord = (id) => ({
        id, chain: 'bitcoin', network: 'regtest', status: 'queued', txHex: `hex-${id}`, txid: null, error: 'offline',
    });

    it('the record reads broadcasting for the length of the network call', async () => {
        const gate = deferred();
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(() => gate.promise),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));

        const inFlight = h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        await vi.waitFor(async () => {
            expect((await h.vault.pendingTxs.get('p1')).status).toBe('broadcasting');
        });

        gate.resolve('tx-A');
        expect((await inFlight).ok).toBe(true);
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: 'tx-A' });
    });

    it('a transient rejection releases the claim back to queued', async () => {
        const h = makeHost({
            entries: [entry('A', { pendingTxId: 'p1' })],
            broadcastTx: vi.fn(async () => { throw new Error('ECONNREFUSED'); }),
        });
        await h.vault.pendingTxs.put(queuedRecord('p1'));

        await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({
            status: 'queued', error: 'ECONNREFUSED',
        });
    });
});

describe('the host queue keeps a reveal whose commit landed out of failed', () => {
    const A_ADDR = 'bcrt1qwallet-a';
    const landedRecord = (id) => ({
        id, chain: 'bitcoin', network: 'regtest', fromAddress: A_ADDR, status: 'queued',
        txHex: `hex-${id}`, txid: 'reveal-txid', error: 'ETIMEDOUT',
        commitLanded: true, commitTxid: 'commit-txid', createdAt: '2026-01-01T00:00:00.000Z',
    });
    const landed = { pendingTxId: 'p1', txid: 'reveal-txid', commitLanded: true, commitTxid: 'commit-txid' };

    it('a permanent retry verdict keeps the record broadcast on the commit txid and names the error permanent', async () => {
        const h = makeHost({
            entries: [entry('A', landed)],
            broadcastTx: vi.fn(async () => { throw new Error('missing inputs'); }),
        });
        await h.vault.pendingTxs.put(landedRecord('p1'));
        const res = await h.call('broadcast.queue.broadcast', { walletId: W, id: 'A' });
        expect(res.ok).toBe(false);
        expect(res.error.name).toBe('BroadcastFailedPermanentError');
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({
            status: 'broadcast', txid: 'commit-txid', error: 'missing inputs',
        });
        expect(await h.list()).toEqual([]);
    });

    it('a discard keeps the commit-landed record instead of deleting it', async () => {
        const h = makeHost({ entries: [entry('A', landed)], broadcastTx: vi.fn() });
        await h.vault.pendingTxs.put(landedRecord('p1'));
        const res = await h.call('broadcast.queue.discard', { walletId: W, id: 'A' });
        expect(res.result).toEqual({ discarded: true });
        expect(await h.vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: 'commit-txid' });
    });

    it('a reload rebuilds the commit-landed marker onto the queue entry', async () => {
        const records = memCollection();
        await records.put(landedRecord('p1'));
        const h = makeHost({
            entries: [],
            pendingTxs: records,
            broadcastTx: vi.fn(),
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{
                id: 'addr-a', accountId: `acct-${W}`,
                chain: 'bitcoin', network: 'regtest', address: A_ADDR,
            }] },
        });
        const listed = await h.list();
        expect(listed).toHaveLength(1);
        expect(listed[0]).toMatchObject({ pendingTxId: 'p1', commitLanded: true, commitTxid: 'commit-txid' });
    });
});
