// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Sign a payment again while its first send waits in the queue without an answer.
// A refused copy must never be all the person sees when the payment landed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { flows } from '@xchain-wallet/core';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { mergePendingEntries, pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const OTHER = 'rltc1qother';
const TX = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TXID = rawTxid(TX.txHex);
// Spend the same coin at another fee, which makes another transaction.
const OTHER_FEE = signedTxFor({
    inputs: [{ type: 'p2wpkh' }], outputs: [{ script: `0014${'cc'.repeat(20)}`, value: 89_500 }],
});
const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: () => CHAIN,
};
const refusal = (message, nodeCode) => Object.assign(new Error(`Encoder RPC error: ${message}`), {
    details: { context: { reason: 'NODE_REJECTED', node_code: nodeCode } },
});

async function boot({ refuse = refusal('bad-txns-inputs-missingorspent', -25) } = {}) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    await vault.pendingTxs.put({
        ...createPendingTx({
            chain: 'litecoin', network: 'regtest', fromAddress: ADDR, toAddress: 'rltc1qdest',
            action: 'SEND', actionSummary: 'Send', psbtHex: '',
        }),
        id: 'original', status: 'queued', txHex: TX.txHex, txid: TXID,
        broadcastUnanswered: true, error: 'Encoder request timed out',
    });
    const net = { found: false };
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(async () => { throw refuse; }),
            getUTXOs: trackerFor(TX.prevouts, networks.regtest).getUTXOs,
            getTxBlock: vi.fn(async (txid) => (net.found && txid === TXID ? { block_height: 94474 } : null)),
        },
        getUnconfirmed: async () => [],
        wallet: { getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs: vault.pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async (key, value) => (key === 'walletId' ? [{ id: `acct-${value}`, walletId: value }] : []) },
            addresses: { list: async () => [{ id: 'a', accountId: `acct-${W}`, chain: 'litecoin', network: 'regtest', address: ADDR }] },
            settings: { get: async () => ({}), put: async () => {} },
        },
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = (type, request) => host.handle({ type, request });
    return {
        net,
        sdk,
        records: () => vault.pendingTxs.list(),
        queue: async () => (await call('broadcast.queue.list', { walletId: W })).result.map((e) => e.pendingTxId),
        signAgain: (tx, sender) => call('broadcast.signedTx', {
            walletId: W, chainId: CHAIN, txHex: tx.txHex, txid: rawTxid(tx.txHex), ...(sender ? { fromAddress: sender } : {}),
        }),
        // Read the state of each row, merged over the wallet's addresses as History merges them.
        history: async () => {
            const now = Date.now();
            const pending = [];
            for (const address of [OTHER, ADDR]) {
                const { result } = await call('pendingTxs.forAddress', { chainId: CHAIN, address });
                pending.push(...result.map((pendingTx) => pendingTxToEntry({
                    chainId: CHAIN, address, pendingTx, ownAddresses: new Set([ADDR, OTHER]), observedAtMs: now,
                })));
            }
            return mergePendingEntries({ confirmed: [], pending }).pending.map((e) => pendingDisplayState(e, now));
        },
    };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });

const COPIES = [['signed from the same address', ADDR], ['pasted without its sender', null]];

describe('the same payment signed again after its first send got no answer', () => {
    it.each(COPIES)('never reads as failed when the network has it: %s', async (_name, sender) => {
        const h = await boot();
        h.net.found = true;

        const res = await h.signAgain(TX, sender);

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect(res.result).toMatchObject({ txid: TXID, alreadyOnNetwork: true });
        expect(await h.queue()).toEqual([]);
        expect(await h.history()).toEqual(['awaiting-network']);

        // Poll twice: the first read proves the block, the next one lists every address after it.
        vi.setSystemTime(Date.now() + 600_000);
        expect(await h.history()).not.toContain('failed');
        expect(await h.history()).toEqual(['confirmed']);
        expect((await h.records()).map((r) => r.status)).toEqual(['indexed', 'indexed']);
    });

    it.each([
        [...COPIES[0], 'awaiting-network'],
        // Known gap: a pasted copy lists under every address, so its row wins until a block is proven.
        [...COPIES[1], 'failed'],
    ])('keeps the original waiting, then confirmed, when the first lookup misses: %s', async (_name, sender, meanwhile) => {
        const h = await boot();

        const res = await h.signAgain(TX, sender);

        expect(res.error?.name).toBe(flows.BROADCAST_FAILED_PERMANENT_NAME);
        expect(await h.queue()).toEqual(['original']);
        expect((await h.records()).map((r) => r.status)).toEqual(['queued', 'failed']);

        h.net.found = true;
        vi.setSystemTime(Date.now() + 61_000);
        expect(await h.queue()).toEqual([]);
        expect((await h.records())[0]).toMatchObject({ id: 'original', status: 'broadcast', txid: TXID });
        expect(await h.history()).toEqual([meanwhile]);

        vi.setSystemTime(Date.now() + 600_000);
        await h.history();
        expect(await h.history()).toEqual(['confirmed']);
        expect((await h.records())[0]).toMatchObject({ id: 'original', status: 'indexed', chainConfirmed: true });
    });

    it('refuses another fee over the same coins before it records or sends anything', async () => {
        const h = await boot();

        expect((await h.signAgain(OTHER_FEE, ADDR)).error?.name).toBe(flows.INPUTS_ALREADY_SPENT_NAME);

        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect((await h.records()).map((r) => r.id)).toEqual(['original']);
        expect(await h.queue()).toEqual(['original']);
    });

    it('looks nothing up for a refusal that names a fault in the bytes', async () => {
        const h = await boot({ refuse: refusal('dust', -26) });
        h.net.found = true;

        expect((await h.signAgain(TX, ADDR)).ok).toBe(false);

        expect(h.sdk.encoder.getTxBlock).not.toHaveBeenCalled();
    });
});
