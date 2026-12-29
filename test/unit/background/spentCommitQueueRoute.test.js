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

// Refuse a queued reveal through the queue route, then clear its token debit once a
// block holds another transaction that spent its commit coin.

import { describe, expect, it, vi } from 'vitest';
import { Transaction, networks } from 'bitcoinjs-lib';
import { addressBalances } from '../../../packages/core/src/flows/balances.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedReveal } from '../../helpers/carrierReveal.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const COMMIT = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const REVEAL = signedReveal({ encoding: 'P2WSH' });
const COMMIT_TXID = REVEAL.prevouts[0].prevTxHash;
const descriptor = { id: CHAIN, coin: 'litecoin', networkKind: 'regtest' };
const chainRegistry = { get: () => descriptor, descriptorFor: () => descriptor, list: () => [], chainIdFor: () => CHAIN };
const rival = new Transaction();
rival.addInput(Buffer.from(COMMIT_TXID, 'hex').reverse(), REVEAL.prevouts[0].prevTxIndex);
rival.addOutput(Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), 400);
const RIVAL = { txHex: rival.toHex(), txid: rawTxid(rival.toHex()) };

const recordOf = (over) => ({
    ...createPendingTx({
        chain: 'litecoin', network: 'regtest', fromAddress: ADDR, toAddress: null, action: 'SEND', actionSummary: 'Send PEPE',
        psbtHex: '', tick: 'PEPE', amount: '1.25', balanceDebits: [{ tick: 'PEPE', amount: '1.25' }],
    }),
    id: 'p1', status: 'queued', broadcastUnanswered: false, ...over,
});
const COMMIT_OUT = { commitLanded: true, commitTxid: COMMIT_TXID };

describe('a queued reveal the network refuses for good', () => {
    it.each([
        ['queued as a pair', { txHex: COMMIT.txHex, txid: COMMIT_TXID, revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid }],
        ['queued alone after its commit went out', { txHex: REVEAL.txHex, txid: REVEAL.txid, ...COMMIT_OUT }],
        ['queued alone, naming its reveal', { txHex: REVEAL.txHex, txid: REVEAL.txid, revealTxid: REVEAL.txid, ...COMMIT_OUT }],
    ])('stops holding the tokens once another transaction took its coin: %s', async (_name, fields) => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
        await vault.open();
        await vault.pendingTxs.put(recordOf(fields));
        const { txHex, ...rest } = fields;
        const entry = {
            id: 'q1', chainId: CHAIN, signedTxHex: txHex, summary: 'Send PEPE', signedAt: 1, pendingTxId: 'p1', broadcastUnanswered: false, ...rest,
        };
        const mined = new Set();
        const sdk = {
            encoder: {
                broadcastTx: vi.fn(async (hex) => {
                    if (hex === REVEAL.txHex) throw new Error('dust');
                    return { txid: COMMIT_TXID };
                }),
                getUTXOs: trackerFor([...COMMIT.prevouts, ...REVEAL.prevouts], networks.regtest).getUTXOs,
                getTxBlock: async (txid) => (mined.has(txid) ? { block_height: 700 } : null),
            },
            getUnconfirmed: async () => [],
            getBalances: async () => ({ data: [{ tick: 'PEPE', quantity: '500', divisibility: 2 }], total: 1 }),
            getAddress: async () => ({ balances: { confirmed: '0.001', pending: '0' } }),
            wallet: { getBitcoinNetwork: () => networks.regtest },
        };
        const sdkRegistry = { get: () => sdk, for: () => sdk };
        const host = createBackgroundHost({
            vault: {
                pendingTxs: vault.pendingTxs,
                wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
                accounts: { findBy: async () => [{ id: 'acct', walletId: W }] },
                addresses: { list: async () => [{ id: 'a', accountId: 'acct', chain: 'litecoin', network: 'regtest', address: ADDR }] },
                settings: { get: async () => ({}), put: async () => {} },
            },
            chainRegistry,
            sdkRegistry,
            signerPool: { get: () => null, has: () => false },
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStorage: { load: async () => ({ [W]: [entry] }), save: async () => {}, clear: async () => {} },
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const tokens = async () => (await addressBalances({
            vault, chainRegistry, chainId: CHAIN, address: ADDR, sdkRegistry, netPending: true,
        })).tokens[0].quantity;

        expect((await host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: W, id: 'q1' } })).ok).toBe(false);
        expect(sdk.encoder.broadcastTx).toHaveBeenCalledWith(REVEAL.txHex);
        expect(await vault.pendingTxs.get('p1')).toMatchObject({ status: 'broadcast', txid: COMMIT_TXID, revealRetired: true });
        expect(await tokens()).toBe('375');

        await vault.pendingTxs.put(recordOf({
            id: 'rival', status: 'indexed', ...RIVAL, tick: null, amount: null, balanceDebits: [],
        }));
        expect(await tokens()).toBe('375');
        mined.add(RIVAL.txid);
        expect(await tokens()).toBe('500');
    });
});
