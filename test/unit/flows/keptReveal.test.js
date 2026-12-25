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

// Keep the signed reveal of a two-transaction action in the vault through
// Remove, prune, dismissal and a refused resend, without listing it again.

import { describe, expect, it } from 'vitest';
import { classifyBroadcastFailure, spendsOnlyCommit } from '../../../packages/core/src/flows/broadcastPermanence.js';
import {
    dismissFailedPendingTx,
    livePendingTxs,
    pruneConfirmedPendingTxs,
} from '../../../packages/core/src/flows/pendingTxFeed.js';
import { discardQueuedBroadcast, drainQueuedBroadcast } from '../../../packages/core/src/flows/queuedBroadcast.js';
import { createPendingTx, validatePendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const COMMIT = 'commit-txid';
const REVEAL = 'reveal-txid';
const LONG_AGO = '2025-01-01T00:00:00.000Z';
const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    chainIdFor: () => CHAIN,
};

function vaultOf(...records) {
    const rows = new Map(records.map((record) => [record.id, structuredClone(record)]));
    const copy = (value) => structuredClone(value);
    return {
        pendingTxs: {
            get: async (id) => (rows.has(id) ? copy(rows.get(id)) : null),
            put: async (record) => { rows.set(record.id, copy(record)); },
            delete: async (id) => rows.delete(id),
            list: async () => [...rows.values()].map(copy),
            findBy: async (key, value) => [...rows.values()].filter((r) => r[key] === value).map(copy),
        },
        settings: { get: async () => ({}), put: async () => {} },
    };
}

const base = (extra) => ({
    ...createPendingTx({
        chain: 'litecoin', network: 'regtest', fromAddress: 'rltc1qsrc', toAddress: null,
        action: 'DEPLOY', actionSummary: 'Deploy', psbtHex: 'psbt',
    }),
    id: 'p1',
    ...extra,
});
// The pair before its commit is known to be out, and the reveal once it is.
const pair = (extra) => base({
    status: 'queued', txHex: 'commit-hex', txid: COMMIT, commitTxid: COMMIT,
    revealTxHex: 'reveal-hex', revealTxid: REVEAL, ...extra,
});
const landedReveal = (extra) => base({
    status: 'queued', txHex: 'reveal-hex', txid: REVEAL, commitLanded: true, commitTxid: COMMIT, ...extra,
});
const listed = (vault) => livePendingTxs({ vault, chainRegistry, chainId: CHAIN });

describe('Remove on a queued two-transaction action', () => {
    it.each([
        ['queued', pair()],
        ['left mid-send by an interrupted claim', pair({ status: 'broadcasting' })],
        ['a sped up reveal', base({ status: 'queued', txHex: 'reveal-hex', txid: 'new-reveal', commitTxid: COMMIT })],
    ])('keeps the signed bytes when the record is %s, and lists nothing', async (_name, record) => {
        const vault = vaultOf(record);

        expect(await discardQueuedBroadcast({ vault, pendingTxId: 'p1' })).toBe(true);

        const kept = await vault.pendingTxs.get('p1');
        expect(kept).toMatchObject({ txHex: record.txHex, status: 'failed', revealKept: true });
        expect(kept.revealTxHex).toBe(record.revealTxHex);
        expect(validatePendingTx(kept)).toEqual({ ok: true, errors: [] });
        expect(await listed(vault)).toEqual([]);
        expect(await discardQueuedBroadcast({ vault, pendingTxId: 'p1' })).toBe(false);
    });

    it('keeps a second copy of a reveal whose commit landed', async () => {
        const vault = vaultOf(landedReveal());

        expect(await discardQueuedBroadcast({ vault, pendingTxId: 'p1' })).toBe(true);

        expect(await vault.pendingTxs.get('p1')).toMatchObject({
            status: 'broadcast', txid: COMMIT, txHex: 'reveal-hex', revealTxHex: 'reveal-hex', revealRetired: true,
        });
    });

    it('still deletes a transaction that is the whole action', async () => {
        const vault = vaultOf(base({ status: 'queued', txHex: 'only-hex', txid: 'only' }));
        expect(await discardQueuedBroadcast({ vault, pendingTxId: 'p1' })).toBe(true);
        expect(await vault.pendingTxs.get('p1')).toBeNull();
    });
});

describe('prune of confirmed records', () => {
    const confirmed = { status: 'indexed', confirmedAt: LONG_AGO, chainConfirmed: true };

    it.each([
        ['removed from the queue', landedReveal({ ...confirmed, txid: COMMIT, revealRetired: true })],
        ['refused on its first send', pair(confirmed)],
    ])('keeps a confirmed commit whose reveal was %s, and stops listing it', async (_name, record) => {
        const vault = vaultOf(record);
        expect(await listed(vault)).toEqual([]);
        expect(await pruneConfirmedPendingTxs({ vault })).toEqual([]);
        expect(await vault.pendingTxs.get('p1')).toEqual(record);
    });

    it('lists that commit as confirmed until its retention ends', async () => {
        const vault = vaultOf(pair({ ...confirmed, confirmedAt: new Date().toISOString() }));
        expect(await listed(vault)).toEqual([expect.objectContaining({ txid: COMMIT })]);
    });

    it.each([
        ['a pair', pair({ ...confirmed, txid: REVEAL })],
        ['a queued reveal', landedReveal(confirmed)],
        ['a single transaction', base({ ...confirmed, txHex: 'only-hex', txid: 'only' })],
    ])('still removes %s that was sent whole', async (_name, record) => {
        const vault = vaultOf(record);
        expect(await pruneConfirmedPendingTxs({ vault })).toEqual(['p1']);
    });
});

describe('dismissing a failed record', () => {
    it('keeps a signed reveal out of the list instead of deleting it', async () => {
        const vault = vaultOf(pair({ status: 'failed' }));
        expect(await listed(vault)).toHaveLength(1);
        expect(await dismissFailedPendingTx({ vault, pendingTxId: 'p1' })).toBe(true);
        expect(await vault.pendingTxs.get('p1')).toMatchObject({ revealTxHex: 'reveal-hex', revealKept: true });
        expect(await listed(vault)).toEqual([]);
    });

    it('still deletes a failed record with no reveal', async () => {
        const vault = vaultOf(base({ status: 'failed', txHex: 'only-hex', txid: 'only' }));
        expect(await dismissFailedPendingTx({ vault, pendingTxId: 'p1' })).toBe(true);
        expect(await vault.pendingTxs.get('p1')).toBeNull();
    });
});

describe('a node that does not see the commit yet', () => {
    const OWN = 'aa'.repeat(32);
    const OTHER = 'ee'.repeat(32);
    const spending = (...txids) => signedTxFor({
        inputs: txids.map((txid, vout) => ({ type: 'p2wpkh', txid, vout })),
    }).txHex;
    const REVEAL_HEX = spending(OWN, OWN);
    // Every earlier attempt was refused, so only the own-commit rule can keep the reveal queued.
    const signedPair = (commitTxid) => pair({
        txid: commitTxid, commitTxid, revealTxHex: REVEAL_HEX, broadcastUnanswered: false,
    });
    const REFUSALS = ['missing inputs', 'bad-txns-inputs-missingorspent', 'Missing or spent inputs'];
    const drain = async (record, refusal, onNetwork = () => false) => {
        const vault = vaultOf(record);
        let refused = false;
        const encoder = {
            broadcastTx: async (hex) => {
                if (hex !== REVEAL_HEX) return {};
                refused = true;
                throw new Error(refusal);
            },
            rpc: async (_method, { txid }) => ({ status: refused && onNetwork(txid) ? 'chain' : 'unknown' }),
        };
        const out = await drainQueuedBroadcast({
            vault, chainRegistry, sdkRegistry: { get: () => ({ encoder }) }, pendingTxId: 'p1',
        });
        return { out, record: await vault.pendingTxs.get('p1') };
    };

    it.each(REFUSALS)('leaves the reveal queued on "%s"', async (refusal) => {
        const { out, record } = await drain(signedPair(OWN), refusal);
        expect(out.permanence).toBe('transient');
        expect(record).toMatchObject({ status: 'queued', txHex: REVEAL_HEX, commitLanded: true });
    });

    it.each(REFUSALS)('records the reveal as sent on "%s" when the network shows it', async (refusal) => {
        const { out, record } = await drain(signedPair(OWN), refusal, (txid) => txid === rawTxid(REVEAL_HEX));
        expect(out).toMatchObject({ broadcast: true, alreadyOnNetwork: true });
        expect(record).toMatchObject({ status: 'broadcast', txid: REVEAL, txHex: REVEAL_HEX });
    });

    it.each(REFUSALS)('still retires a reveal on "%s" when its coins are not its commit output', async (refusal) => {
        const { out, record } = await drain(signedPair(OTHER), refusal);
        expect(out.permanence).toBe('permanent');
        expect(record).toMatchObject({ status: 'broadcast', txid: OTHER, txHex: REVEAL_HEX, revealRetired: true });
    });

    it('still retires a reveal no node can ever accept', async () => {
        const { out, record } = await drain(signedPair(OWN), 'dust');
        expect(out.permanence).toBe('permanent');
        expect(record).toMatchObject({ status: 'broadcast', txid: OWN, txHex: REVEAL_HEX, revealRetired: true });
    });

    it('takes only bytes whose every input spends the commit as its reveal', () => {
        expect(spendsOnlyCommit(REVEAL_HEX, OWN.toUpperCase())).toBe(true);
        expect(spendsOnlyCommit(spending(OWN, OTHER), OWN)).toBe(false);
        for (const [hex, txid] of [[REVEAL_HEX, OTHER], [REVEAL_HEX, null], ['not-hex', OWN], [null, OWN]]) {
            expect(spendsOnlyCommit(hex, txid)).toBe(false);
        }
    });

    it('reads the same refusal as permanent for any other transaction', () => {
        expect(classifyBroadcastFailure(new Error('missing inputs'))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('missing inputs'), { spendsOwnCommit: true })).toBe('transient');
        expect(classifyBroadcastFailure(new Error('txn-mempool-conflict'), { spendsOwnCommit: true })).toBe('permanent');
    });
});
