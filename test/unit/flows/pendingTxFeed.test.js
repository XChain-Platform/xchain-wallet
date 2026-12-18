// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for the M2.1 read paths: this wallet's own in-flight sends
// (`livePendingTxs`) and the unconfirmed explorer rows (`addressMempool`).

import { describe, it, expect } from 'vitest';
import {
    livePendingTxs,
    dismissFailedPendingTx,
    pruneConfirmedPendingTxs,
} from '../../../packages/core/src/flows/pendingTxFeed.js';
import { addressMempool } from '../../../packages/core/src/flows/balances.js';

const CHAIN_ID = 'litecoin-regtest';
const OURS = 'mtkx2FQownAddress';

function record(over = {}) {
    return {
        id: 'ptx-1',
        chain: 'LTC',
        network: 'regtest',
        fromAddress: OURS,
        toAddress: 'moV6MFmTheirs',
        action: 'SEND',
        actionSummary: 'Send 100 XCHAIN',
        psbtHex: 'deadbeef'.repeat(64),
        txHex: 'cafebabe'.repeat(64),
        txid: 'AABBCC',
        status: 'broadcast',
        createdAt: '2026-08-27T00:00:00.000Z',
        broadcastAt: '2026-08-27T00:00:10.000Z',
        confirmedAt: null,
        rbfReplacement: null,
        error: null,
        tick: 'XCHAIN',
        amount: '100',
        ...over,
    };
}

const vaultOf = (records) => ({ pendingTxs: { list: async () => records } });
const registry = { get: () => ({ coin: 'LTC', networkKind: 'regtest' }) };

function vaultWith(records) {
    const store = new Map(records.map((r) => [r.id, r]));
    return {
        pendingTxs: {
            get: async (id) => store.get(id) ?? null,
            delete: async (id) => store.delete(id),
            list: async () => [...store.values()],
        },
        store,
    };
}

describe('livePendingTxs', () => {
    it('returns the sends that are on the network and not yet confirmed', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record()]), chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(out).toHaveLength(1);
        expect(out[0].txid).toBe('AABBCC');
    });

    it('never lets transaction material cross the messaging boundary', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record()]), chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(out[0]).not.toHaveProperty('psbtHex');
        expect(out[0]).not.toHaveProperty('txHex');
        expect(JSON.stringify(out)).not.toContain('deadbeef');
        expect(JSON.stringify(out)).not.toContain('cafebabe');
    });

    it('projects replacement-plan and wallet-owned CPFP eligibility without transaction material', async () => {
        const planless = record({ psbtHex: '', rbf: null });
        const out = await livePendingTxs({
            vault: vaultOf([planless]), chainRegistry: registry, chainId: CHAIN_ID,
            cpfpEligible: new Set(['aabbcc']),
        });
        expect(out[0]).toMatchObject({ hasStoredPlan: false, hasWalletChange: true });
        expect(out[0]).not.toHaveProperty('psbtHex');
        expect(out[0]).not.toHaveProperty('txHex');
    });

    it('routes a legacy P2SH pair without paired PSBTs through CPFP only', async () => {
        const legacy = record({ carrier: 'P2SH', revealTxid: 'DD0011', rbf: true });
        const out = await livePendingTxs({
            vault: vaultOf([legacy]), chainRegistry: registry, chainId: CHAIN_ID,
            cpfpEligible: new Set(['aabbcc']),
        });

        expect(out[0]).toMatchObject({ hasStoredPlan: false, hasWalletChange: true });
    });

    it('excludes records that have not been sent yet or are already confirmed', async () => {
        const excluded = ['composing', 'awaiting-signature', 'signed', 'queued', 'indexed'];
        for (const status of excluded) {
            const out = await livePendingTxs({
                vault: vaultOf([record({ status })]), chainRegistry: registry, chainId: CHAIN_ID,
            });
            expect(out, status).toHaveLength(0);
        }
    });

    it('excludes a live record with no txid: History has nothing to merge it on', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ txid: null })]), chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(out).toHaveLength(0);
    });

    it('lists a failed record, with its reason, because no feed will ever report the failure', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ status: 'failed', error: 'Insufficient funds' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
        });
        expect(out).toHaveLength(1);
        expect(out[0].status).toBe('failed');
        expect(out[0].error).toBe('Insufficient funds');
        expect(out[0].networkSeenNow).toBe(false);
    });

    it('lists a failed record that has no txid at all (it died in compose or signing)', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ status: 'failed', txid: null, error: 'Fee estimate unavailable' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
            seenNow: new Set(['aabbcc']),
        });
        expect(out).toHaveLength(1);
        expect(out[0].txid).toBeNull();
        expect(out[0].id).toBe('ptx-1');
        expect(out[0].networkSeenNow).toBe(false);
    });
});

describe('dismissFailedPendingTx', () => {
    it('removes a failed record and reports it', async () => {
        const vault = vaultWith([record({ status: 'failed' })]);
        expect(await dismissFailedPendingTx({ vault, pendingTxId: 'ptx-1' })).toBe(true);
        expect(vault.store.size).toBe(0);
    });

    it('refuses anything that is not failed, so a live send cannot be hidden', async () => {
        for (const status of ['broadcast', 'broadcasting', 'queued', 'indexed', 'rbf-replaced']) {
            const vault = vaultWith([record({ status })]);
            expect(await dismissFailedPendingTx({ vault, pendingTxId: 'ptx-1' }), status).toBe(false);
            expect(vault.store.size, status).toBe(1);
        }
    });

    it('is a no-op for an unknown id and rejects a missing one', async () => {
        const vault = vaultWith([record({ status: 'failed' })]);
        expect(await dismissFailedPendingTx({ vault, pendingTxId: 'nope' })).toBe(false);
        await expect(dismissFailedPendingTx({ vault, pendingTxId: '' })).rejects.toThrow('pendingTxId is required');
    });

    it('keeps a replaced record so the superseded entry can say so', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ status: 'rbf-replaced', rbfReplacement: 'FFEEDD' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
        });
        expect(out[0].rbfReplacement).toBe('FFEEDD');
    });

    it('does not leak another network\'s pending send onto this chain', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ network: 'mainnet' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
        });
        expect(out).toHaveLength(0);
    });

    it('marks a record whose coins another transaction spent at this read, and nothing else', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record(), record({ id: 'ptx-2', txid: 'DDEEFF' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
            replaced: new Set(['aabbcc']),
        });
        expect(out.map((s) => [s.txid, s.replacedElsewhere])).toEqual([['AABBCC', true], ['DDEEFF', false]]);
    });

    it('marks a record the UTXO set held at this read, and nothing else', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record(), record({ id: 'ptx-2', txid: 'DDEEFF' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
            seenNow: new Set(['aabbcc']),
        });
        expect(out.map((s) => [s.txid, s.networkSeenNow])).toEqual([['AABBCC', true], ['DDEEFF', false]]);
        // Absent set: the field is still present and false, so History never
        // reads `undefined` as a sighting.
        const plain = await livePendingTxs({
            vault: vaultOf([record()]), chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(plain[0].networkSeenNow).toBe(false);
    });

    it('does not leak another coin\'s pending send onto this chain', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ chain: 'DOGE' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
        });
        expect(out).toHaveLength(0);
    });

    it('matches on chain id alone for a chain the registry cannot resolve', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ chain: 'custom-chain' })]),
            chainRegistry: { get: () => null },
            chainId: 'custom-chain',
        });
        expect(out).toHaveLength(1);
    });

    it('restricts to one address when asked, case-insensitively', async () => {
        const vault = vaultOf([record(), record({ id: 'ptx-2', fromAddress: 'someoneElse' })]);
        const out = await livePendingTxs({
            vault, chainRegistry: registry, chainId: CHAIN_ID, address: OURS.toUpperCase(),
        });
        expect(out.map((r) => r.id)).toEqual(['ptx-1']);
    });

    it('passes through the network-sighting field M2.2 records', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([record({ mempoolSeenAt: '2026-08-27T00:01:00.000Z' })]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
        });
        expect(out[0].mempoolSeenAt).toBe('2026-08-27T00:01:00.000Z');
    });

    it('reports null rather than undefined on a record that predates M2.2', async () => {
        const { mempoolSeenAt: _drop, ...v2 } = record();
        const out = await livePendingTxs({
            vault: vaultOf([v2]), chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(out[0].mempoolSeenAt).toBeNull();
    });

    it('requires a vault and a chain', async () => {
        await expect(livePendingTxs({ chainId: CHAIN_ID })).rejects.toThrow(/vault is required/);
        await expect(livePendingTxs({ vault: vaultOf([]) })).rejects.toThrow(/chainId is required/);
    });
});

describe('addressMempool', () => {
    const rows = [{ tx_hash: 'aabbcc', source: 's', action: 'SEND', data: 'd', first_seen: 1 }];

    it('returns the SDK\'s unconfirmed rows verbatim', async () => {
        const sdkRegistry = { get: () => ({ getUnconfirmed: async () => rows }) };
        expect(await addressMempool({ sdkRegistry, chainId: CHAIN_ID, address: OURS })).toEqual(rows);
    });

    it('passes options through to the SDK', async () => {
        let seen = null;
        const sdkRegistry = {
            get: () => ({ getUnconfirmed: async (addr, opts) => { seen = { addr, opts }; return []; } }),
        };
        await addressMempool({ sdkRegistry, chainId: CHAIN_ID, address: OURS, opts: { limit: 25 } });
        expect(seen).toEqual({ addr: OURS, opts: { limit: 25 } });
    });

    it('degrades to no rows against an SDK without the unconfirmed surface', async () => {
        const sdkRegistry = { get: () => ({}) };
        expect(await addressMempool({ sdkRegistry, chainId: CHAIN_ID, address: OURS })).toEqual([]);
    });

    it('degrades to no rows when the chain has no SDK at all', async () => {
        const sdkRegistry = { get: () => null };
        expect(await addressMempool({ sdkRegistry, chainId: CHAIN_ID, address: OURS })).toEqual([]);
    });

    it('requires its arguments', async () => {
        const sdkRegistry = { get: () => ({}) };
        await expect(addressMempool({ chainId: CHAIN_ID, address: OURS }))
            .rejects.toThrow(/sdkRegistry is required/);
        await expect(addressMempool({ sdkRegistry, address: OURS }))
            .rejects.toThrow(/chainId is required/);
        await expect(addressMempool({ sdkRegistry, chainId: CHAIN_ID }))
            .rejects.toThrow(/address is required/);
    });
});

describe('livePendingTxs keeps the records this wallet proved into a block', () => {
    it('lists a chain-confirmed indexed record with its proof, and no other indexed record', async () => {
        const out = await livePendingTxs({
            vault: vaultOf([
                record({ id: 'settled', txid: 'CC01', status: 'indexed', chainConfirmed: true,
                    confirmedBlockIndex: 7707, confirmedAt: '2026-08-27T00:05:00.000Z' }),
                record({ id: 'by-feed', txid: 'CC02', status: 'indexed', confirmedAt: '2026-08-27T00:05:00.000Z' }),
                record({ id: 'no-block', txid: 'CC03', status: 'indexed', chainConfirmed: true, confirmedBlockIndex: null }),
            ]),
            chainRegistry: registry, chainId: CHAIN_ID,
        });
        expect(out.map((r) => r.txid).sort()).toEqual(['CC01', 'CC03']);
        const settled = out.find((r) => r.txid === 'CC01');
        expect(settled.chainConfirmed).toBe(true);
        expect(settled.confirmedBlockIndex).toBe(7707);
        expect(settled.confirmedAt).toBe('2026-08-27T00:05:00.000Z');
        expect(out.find((r) => r.txid === 'CC03').confirmedBlockIndex).toBeNull();
        // A live record carries the fields too, unset.
        const live = await livePendingTxs({ vault: vaultOf([record()]), chainRegistry: registry, chainId: CHAIN_ID });
        expect(live[0].chainConfirmed).toBe(false);
        expect(live[0].confirmedBlockIndex).toBeNull();
    });
});

describe('confirmed PendingTx retention', () => {
    const NOW = () => '2026-09-22T00:00:00.000Z';
    const STALE = '2026-01-01T00:00:00.000Z';

    it('prunes an expired chain-confirmed record during a real livePendingTxs read', async () => {
        const vault = vaultWith([
            record({
                id: 'stale',
                status: 'indexed',
                chainConfirmed: true,
                confirmedAt: '2000-01-01T00:00:00.000Z',
            }),
            record({ id: 'live' }),
        ]);

        const out = await livePendingTxs({ vault, chainRegistry: registry, chainId: CHAIN_ID });

        expect(out.map((item) => item.id)).toEqual(['live']);
        expect(await vault.pendingTxs.list()).toEqual([expect.objectContaining({ id: 'live' })]);
    });

    it('keeps confirmed records inside the retention window', async () => {
        const recent = new Date(Date.parse(NOW()) - 1000).toISOString();
        const vault = vaultWith([record({ id: 'recent', status: 'indexed', confirmedAt: recent })]);

        expect(await pruneConfirmedPendingTxs({ vault, now: NOW })).toEqual([]);
        expect(vault.store.has('recent')).toBe(true);
    });

    it('does not prune live, queued, or failed records based on age', async () => {
        const vault = vaultWith([
            record({ id: 'live', status: 'broadcast', createdAt: STALE }),
            record({ id: 'queued', status: 'queued', createdAt: STALE }),
            record({ id: 'failed', status: 'failed', createdAt: STALE }),
        ]);

        expect(await pruneConfirmedPendingTxs({ vault, now: NOW })).toEqual([]);
        expect(vault.store.size).toBe(3);
    });

    it('does not infer confirmation age from createdAt', async () => {
        const vault = vaultWith([
            record({ id: 'unknown-age', status: 'indexed', createdAt: STALE, confirmedAt: null }),
        ]);

        expect(await pruneConfirmedPendingTxs({ vault, now: NOW })).toEqual([]);
        expect(vault.store.has('unknown-age')).toBe(true);
    });

    it('supports an explicit retention window', async () => {
        const confirmedAt = new Date(Date.parse(NOW()) - 3600_001).toISOString();
        const vault = vaultWith([record({ id: 'hour-old', status: 'indexed', confirmedAt })]);

        expect(await pruneConfirmedPendingTxs({ vault, now: NOW, retentionMs: 3600_000 }))
            .toEqual(['hour-old']);
        expect(vault.store.size).toBe(0);
    });
});

describe('livePendingTxs and a confirmed fee bump', () => {
    it('drops the replaced original once its replacement is confirmed', async () => {
        const vault = vaultOf([
            record({ id: 'orig', txid: 'aa', status: 'rbf-replaced', rbfReplacement: 'bb' }),
            record({ id: 'bump', txid: 'bb', status: 'indexed', confirmedAt: '2026-08-27T01:00:00.000Z' }),
            record({ id: 'live', txid: 'cc' }),
        ]);
        const rows = await livePendingTxs({ vault, chainRegistry: registry, chainId: CHAIN_ID });
        expect(rows.map((r) => r.id)).toEqual(['live']);
    });

    it('drops every original in a chain of bumps', async () => {
        const vault = vaultOf([
            record({ id: 'o', txid: 'aa', status: 'rbf-replaced', rbfReplacement: 'bb' }),
            record({ id: 'b1', txid: 'bb', status: 'rbf-replaced', rbfReplacement: 'cc' }),
            record({ id: 'b2', txid: 'CC', status: 'indexed' }),
        ]);
        expect(await livePendingTxs({ vault, chainRegistry: registry, chainId: CHAIN_ID })).toEqual([]);
    });

    it('keeps the replaced original while its replacement is still in flight', async () => {
        const vault = vaultOf([
            record({ id: 'orig', txid: 'aa', status: 'rbf-replaced', rbfReplacement: 'bb' }),
            record({ id: 'bump', txid: 'bb' }),
        ]);
        const rows = await livePendingTxs({ vault, chainRegistry: registry, chainId: CHAIN_ID });
        expect(rows.map((r) => r.id).sort()).toEqual(['bump', 'orig']);
    });
});

describe('livePendingTxs lists a pasted raw transaction under every address', () => {
    it('keeps an unknown-sender record that has a txid and drops one without', async () => {
        const raw = record({ id: 'raw-1', fromAddress: 'unknown', txid: 'abc123', action: 'BROADCAST_SIGNED_TX' });
        const noId = record({ id: 'raw-2', fromAddress: 'unknown', txid: null, status: 'broadcasting' });
        const out = await livePendingTxs({
            vault: vaultOf([raw, noId]),
            chainRegistry: registry,
            chainId: CHAIN_ID,
            address: OURS,
        });
        expect(out.map((r) => r.id)).toEqual(['raw-1']);
    });
});
