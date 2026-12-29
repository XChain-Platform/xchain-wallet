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

// Confirm a queued send while Remove runs, and check that the donation it paid is not due again.

import { describe, expect, it } from 'vitest';
import { isAdsDue, reserveAdsPayout } from '../../../packages/core/src/flows/ads.js';
import { discardQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import { markPendingTxIndexed } from '../../../packages/core/src/notifications/pendingTxBridge.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedReveal } from '../../helpers/carrierReveal.js';
import { signedTxFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-mainnet';
const ADDR = 'bc1qsrc';
const W = 'w1';
const PAID = { fiat: '30', currency: 'USD', chainId: CHAIN };
const REVEAL = signedReveal({ encoding: 'P2WSH' });
const COMMIT_TXID = REVEAL.prevouts[0].prevTxHash;
const SINGLE = signedTxFor({ inputs: [{ type: 'p2wpkh' }] }).txHex;
const SINGLE_TXID = rawTxid(SINGLE);
const descriptor = { id: CHAIN, coin: 'bitcoin', networkKind: 'mainnet' };
const chainRegistry = { get: () => descriptor, list: () => [], chainIdFor: () => CHAIN };

const record = (encoding, over) => ({
    ...createPendingTx({
        chain: 'bitcoin', network: 'mainnet', fromAddress: ADDR, toAddress: null, action: 'DEPLOY', actionSummary: 'Deploy', psbtHex: '',
    }),
    id: 'p1', status: 'queued', broadcastUnanswered: true,
    adsCommit: { chainId: CHAIN, donationIncluded: true, donatedFiat: '30', currency: 'USD', mainnet: true, reservationId: 'p1', encoding },
    ...over,
});
const pair = (encoding) => record(encoding, {
    txHex: '00', txid: COMMIT_TXID, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid,
});
const landedReveal = (encoding) => record(encoding, {
    txHex: REVEAL.txHex, txid: REVEAL.txid, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid, commitLanded: true, commitTxid: COMMIT_TXID,
});
const single = () => record('OP_RETURN', { txHex: SINGLE, txid: SINGLE_TXID });
const matchPayment = () => ({ ...single(), action: 'COINPAY' });

async function wallet(stored) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    await vault.pendingTxs.put(stored);
    const base = createDefaultSettings();
    await vault.settings.put({
        ...base,
        ads: {
            ...base.ads, currency: 'USD', queued: '30', sendAt: '25', perTransaction: '0.05',
            reserved: { id: 'p1', ...PAID, pendingTxId: 'p1', at: Date.now() },
        },
    });
    return {
        vault,
        /** Confirm `txid` once, right after the first read Remove makes. */
        confirmDuringRemove: (txid) => {
            const read = vault.pendingTxs.get.bind(vault.pendingTxs);
            let once = true;
            vault.pendingTxs.get = async (id) => {
                const copy = await read(id);
                if (once) { once = false; await markPendingTxIndexed(vault, txid, { inclusion: { blockIndex: 700 } }); }
                return copy;
            };
        },
        remove: () => discardQueuedBroadcast({ vault, pendingTxId: 'p1' }),
        dueAgain: async () => isAdsDue(await vault.settings.get())
            || reserveAdsPayout({ vault, id: 'next', ...PAID }),
    };
}

/** Remove through the queue route, which ends the claim once more from its own entry. */
function hostOf(vault, entry) {
    const blob = { [W]: [entry] };
    const host = createBackgroundHost({
        vault: {
            pendingTxs: vault.pendingTxs,
            settings: vault.settings,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
            addresses: { list: async () => [{ id: 'a', accountId: 'acct', chain: 'bitcoin', network: 'mainnet', address: ADDR }] },
        },
        chainRegistry,
        sdkRegistry: { get: () => ({}), for: () => ({}) },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => structuredClone(blob), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return () => host.handle({ type: 'broadcast.queue.discard', request: { walletId: W, id: entry.id } });
}

describe('a donation whose send a block takes while Remove runs', () => {
    it.each([
        ['a pair whose reveal confirms', () => pair('TAPROOT'), REVEAL.txid],
        ['a chunked pair whose reveal confirms', () => pair('P2WSH'), REVEAL.txid],
        ['a pair whose paying commit confirms', () => pair('TAPROOT'), COMMIT_TXID],
        ['a sent commit whose paying reveal confirms', () => landedReveal('P2WSH'), REVEAL.txid],
        ['a single transaction that confirms', single, SINGLE_TXID],
        ['a match payment that confirms', matchPayment, SINGLE_TXID],
    ])('is not due again: %s', async (_name, stored, txid) => {
        const w = await wallet(stored());
        w.confirmDuringRemove(txid);
        await w.remove();
        expect((await w.vault.settings.get()).ads.donated).not.toBe('0');
        expect(await w.dueAgain()).toBe(false);
    });

    it.each([
        ['while Remove reads it', (w, txid) => w.confirmDuringRemove(txid)],
        ['just before Remove reads it', (w, txid) => markPendingTxIndexed(w.vault, txid, { inclusion: { blockIndex: 700 } })],
    ])('is not due again through the queue route when the block comes %s', async (_when, confirm) => {
        const stored = pair('TAPROOT');
        const w = await wallet(stored);
        const discard = hostOf(w.vault, {
            id: 'q1', chainId: CHAIN, signedTxHex: '00', txid: COMMIT_TXID, summary: 'Deploy', signedAt: 1, pendingTxId: 'p1',
            revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid, broadcastUnanswered: true, adsCommit: stored.adsCommit,
        });
        await confirm(w, REVEAL.txid);
        expect((await discard()).ok).toBe(true);
        expect(await w.dueAgain()).toBe(false);
    });
});

describe('a donation no transaction paid', () => {
    it.each([
        ['a pair nothing confirmed', () => pair('TAPROOT'), null],
        ['a chunked pair whose commit confirms, since its reveal pays', () => pair('P2WSH'), COMMIT_TXID],
        ['a chunked reveal nothing confirmed', () => landedReveal('P2WSH'), null],
        ['a single transaction nothing confirmed', single, null],
        ['a match payment nothing confirmed', matchPayment, null],
    ])('is due again after Remove: %s', async (_name, stored, txid) => {
        const w = await wallet(stored());
        if (txid) w.confirmDuringRemove(txid);
        await w.remove();
        const { ads } = await w.vault.settings.get();
        expect(ads).toMatchObject({ queued: '30', donated: '0' });
        expect(await w.dueAgain()).toBe(true);
    });
});
