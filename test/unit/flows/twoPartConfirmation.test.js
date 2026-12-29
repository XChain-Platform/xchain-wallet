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

// A two-part send is confirmed by its reveal, whichever read asks about it.

import { describe, expect, it } from 'vitest';
import { Transaction } from 'bitcoinjs-lib';
import { reconcileNativePendingTxs } from '../../../packages/core/src/flows/nativePendingConfirmation.js';
import { livePendingTxs } from '../../../packages/core/src/flows/pendingTxFeed.js';
import { addressBalances } from '../../../packages/core/src/flows/balances.js';
import {
    getBroadcastTxids,
    markPendingTxIndexed,
} from '../../../packages/core/src/notifications/pendingTxBridge.js';

const CHAIN_ID = 'bitcoin-regtest';
const OURS = 'bcrt1qours';
const SENT = '2026-01-01T00:00:00.000Z';
const NOW = '2026-01-01T01:00:00.000Z';

function rawTx(parentTxid, value) {
    const tx = new Transaction();
    tx.addInput(Buffer.from(parentTxid, 'hex').reverse(), 0);
    tx.addOutput(Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value);
    return { txHex: tx.toHex(), txid: tx.getId() };
}
const COMMIT = rawTx('aa'.repeat(32), 1_092);
const REVEAL = rawTx(COMMIT.txid, 546);

const descriptor = { id: CHAIN_ID, coin: 'bitcoin', networkKind: 'regtest' };
const chainRegistry = {
    get: (id) => (id === CHAIN_ID ? descriptor : null),
    descriptorFor: (id) => (id === CHAIN_ID ? descriptor : null),
    chainIdFor: () => CHAIN_ID,
};

/** Build a record as the submit checkpoint leaves it while its reveal waits. */
function pair(over = {}) {
    return {
        id: 'pair', chain: 'bitcoin', network: 'regtest', fromAddress: OURS, toAddress: null,
        action: 'SEND', actionSummary: 'Send PEPE', status: 'broadcast', carrier: 'TAPROOT',
        createdAt: SENT, broadcastAt: SENT, confirmedAt: null, rbfReplacement: null, error: null,
        psbtHex: '70736274', rbf: true, nativeDebitSats: '1500',
        balanceDebits: [{ tick: 'PEPE', amount: '1.25' }],
        txid: COMMIT.txid, txHex: COMMIT.txHex, commitTxid: COMMIT.txid,
        commitPsbtHex: '70736274', revealPsbtHex: '70736274',
        revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid,
        ...over,
    };
}

function vaultOf(...records) {
    const rows = new Map(records.map((r) => [r.id, r]));
    return {
        rows,
        settings: { get: async () => ({}), put: async () => {} },
        pendingTxs: {
            list: async () => [...rows.values()],
            get: async (id) => rows.get(id) ?? null,
            findBy: async (field, value) => [...rows.values()].filter((r) => r[field] === value),
            put: async (r) => { rows.set(r.id, r); },
        },
    };
}

/** Build an SDK whose tracker holds the named transactions in a block. */
function sdkWith(mined) {
    return {
        encoder: {
            getUTXOs: async () => ({ utxos: [] }),
            getTxBlock: async (txid) => (mined.has(txid) ? { block_height: 700, block_hash: 'ab'.repeat(32) } : null),
        },
        getBalances: async () => ({ data: [{ tick: 'PEPE', quantity: '500', divisibility: 2 }], total: 1 }),
        getAddress: async () => ({ balances: { confirmed: '0.001', pending: '0' } }),
    };
}

const reconcile = (vault, mined) => {
    const sdk = sdkWith(mined);
    return reconcileNativePendingTxs({
        vault, chainRegistry, chainId: CHAIN_ID, address: OURS, sdkRegistry: { get: () => sdk },
        opts: { now: () => NOW, probeMemo: new Map() },
    });
};
const readBalance = (vault, mined) => {
    const sdk = sdkWith(mined);
    return addressBalances({
        vault, chainRegistry, chainId: CHAIN_ID, address: OURS, sdkRegistry: { get: () => sdk }, netPending: true,
    });
};

describe('confirming a two-part send from History', () => {
    it('stays pending while its commit is mined and its reveal waits', async () => {
        const vault = vaultOf(pair());
        await reconcile(vault, new Set([COMMIT.txid]));

        const [row] = await livePendingTxs({ vault, chainRegistry, chainId: CHAIN_ID, address: OURS });
        expect(row).toMatchObject({ status: 'broadcast', chainConfirmed: false, txid: COMMIT.txid });
        expect(vault.rows.get('pair')).toMatchObject({ status: 'broadcast', confirmedAt: null });
    });

    it('confirms on the reveal once both are mined, and names the reveal', async () => {
        const vault = vaultOf(pair());
        await reconcile(vault, new Set([COMMIT.txid, REVEAL.txid]));

        expect(vault.rows.get('pair')).toMatchObject({
            status: 'indexed', chainConfirmed: true, confirmedBlockIndex: 700,
            txid: REVEAL.txid, commitTxid: COMMIT.txid,
        });
    });

    it('confirms a record already holding its reveal txid as before', async () => {
        const vault = vaultOf(pair({ txid: REVEAL.txid, txHex: REVEAL.txHex }));
        await reconcile(vault, new Set([COMMIT.txid, REVEAL.txid]));
        expect(vault.rows.get('pair')).toMatchObject({ status: 'indexed', txid: REVEAL.txid });
    });

    it('confirms an old record that names only a commit as before', async () => {
        const old = pair();
        for (const field of ['revealTxHex', 'revealTxid', 'commitPsbtHex', 'revealPsbtHex']) delete old[field];
        const vault = vaultOf(old);
        await reconcile(vault, new Set([COMMIT.txid]));
        expect(vault.rows.get('pair')).toMatchObject({ status: 'indexed', txid: COMMIT.txid });
    });

    it('keeps an old record pending when the bytes it kept are the reveal', async () => {
        const old = pair({ commitLanded: true, revealRetired: true, txHex: REVEAL.txHex });
        delete old.revealTxHex;
        delete old.revealTxid;
        const vault = vaultOf(old);
        await reconcile(vault, new Set([COMMIT.txid]));
        expect(vault.rows.get('pair').status).toBe('broadcast');

        await reconcile(vault, new Set([COMMIT.txid, REVEAL.txid]));
        expect(vault.rows.get('pair')).toMatchObject({ status: 'indexed', txid: REVEAL.txid });
    });

    it('offers no fee bump for a commit a block already holds', async () => {
        const vault = vaultOf(pair());
        await reconcile(vault, new Set([COMMIT.txid]));
        const [row] = await livePendingTxs({
            vault, chainRegistry, chainId: CHAIN_ID, address: OURS, cpfpEligible: new Set([COMMIT.txid]),
        });
        expect(row).toMatchObject({ status: 'broadcast', hasStoredPlan: false, hasWalletChange: false });
    });
});

describe('confirming a two-part send from a balance read', () => {
    it('leaves a queued pair queued when its commit is mined, so the reveal can still go out', async () => {
        const vault = vaultOf(pair({ status: 'queued', broadcastAt: null }));
        const balances = await readBalance(vault, new Set([COMMIT.txid]));

        expect(vault.rows.get('pair').status).toBe('queued');
        // The mined commit already left the coin balance; the tokens leave with the reveal.
        expect(balances.native.quantity).toBe('100000');
        expect(balances.tokens[0].quantity).toBe('375');
    });

    it('settles both balances once the reveal is mined', async () => {
        const vault = vaultOf(pair());
        const balances = await readBalance(vault, new Set([COMMIT.txid, REVEAL.txid]));
        expect(vault.rows.get('pair')).toMatchObject({ status: 'indexed', txid: REVEAL.txid });
        expect(balances.native.quantity).toBe('100000');
        expect(balances.tokens[0].quantity).toBe('500');
    });
});

describe('confirming a two-part send from a notification', () => {
    it('waits for the reveal rather than the commit', async () => {
        const vault = vaultOf(pair());
        expect(await getBroadcastTxids(vault)).toEqual(new Set([REVEAL.txid]));
        await markPendingTxIndexed(vault, COMMIT.txid);
        expect(vault.rows.get('pair').status).toBe('broadcast');
        await markPendingTxIndexed(vault, REVEAL.txid);
        expect(vault.rows.get('pair')).toMatchObject({ status: 'indexed', txid: REVEAL.txid });
    });

    it('ends the replacement of an original whose commit was mined first', async () => {
        const vault = vaultOf(
            pair({ status: 'rbf-replaced', rbfReplacement: 'cc'.repeat(32) }),
            pair({ id: 'bump', txid: 'cc'.repeat(32), revealTxid: 'cc'.repeat(32), commitTxid: 'dd'.repeat(32) }),
        );
        await markPendingTxIndexed(vault, COMMIT.txid);
        expect(vault.rows.get('bump').status).toBe('failed');
        expect(vault.rows.get('pair').status).toBe('broadcast');
    });
});
