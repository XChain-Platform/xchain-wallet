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

// Rebuild the old release fixture by running the writers, and check that
// removing a wallet still erases a record kept for its reveal.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const submitWithSignerMock = vi.fn();
vi.mock('../../../packages/core/src/sdk/submitWithSigner.js', async (importOriginal) => ({
    ...(await importOriginal()),
    submitWithSigner: (...args) => submitWithSignerMock(...args),
}));

const { submitAction } = await import('../../../packages/core/src/flows/submitAction.js');
const { BroadcastFailedError } = await import('../../../packages/core/src/sdk/submitWithSigner.js');
const { removeWallet } = await import('../../../packages/core/src/flows/removeWallet.js');
const { recordPendingCommit } = await import('../../../packages/core/src/shared/utils/envelopeRecoveryMemory.js');
const { createBroadcastQueueEngine } = await import('../../../packages/extension/src/background/broadcastQueueEngine.js');
const { createBroadcastQueueStore } = await import('../../../packages/extension/src/background/broadcastQueueStore.js');
const { createBroadcastQueueStorage } = await import('../../../packages/extension/src/background/broadcastQueueStorage.js');

const OLD = JSON.parse(readFileSync(new URL('./oldReleaseState.fixture.json', import.meta.url), 'utf8'));
const { commit: COMMIT, reveal: REVEAL } = OLD;

function memCollection(...seed) {
    const m = new Map(seed.map((r) => [r.id, structuredClone(r)]));
    return {
        get: async (id) => (m.has(id) ? structuredClone(m.get(id)) : null),
        put: async (rec) => { m.set(rec.id, structuredClone(rec)); },
        list: async () => [...m.values()].map((r) => structuredClone(r)),
        delete: async (id) => m.delete(id),
        findBy: async (field, value) => [...m.values()].filter((r) => r[field] === value).map((r) => structuredClone(r)),
    };
}

function stubLocalStorage() {
    const items = new Map();
    vi.stubGlobal('localStorage', {
        get length() { return items.size; }, key: (i) => [...items.keys()][i] ?? null,
        getItem: (k) => items.get(k) ?? null, setItem: (k, v) => { items.set(k, String(v)); }, removeItem: (k) => { items.delete(k); },
    });
}

/** Replace the values that differ on every run. */
function settled(value, id) {
    return JSON.parse(JSON.stringify(value).replaceAll(id, 'ID')
        .replace(/"q-\d+-[a-z0-9]+"/g, '"Q"').replace(/"createdAt":("[^"]+"|\d+)/g, '"createdAt":0'));
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('the old release fixture', () => {
    it.each(['landed', 'pair'])('matches what the writers store for the %s state', async (state) => {
        stubLocalStorage();
        const pendingTxs = memCollection();
        const engine = createBroadcastQueueEngine({
            store: createBroadcastQueueStore({ storage: createBroadcastQueueStorage(), prunedLedger: null }),
            importedAddressIdsFor: async () => new Set(), discardQueuedBroadcast: async () => true,
        });
        await engine.ensureQueueLoaded();
        const fail = (fields) => new BroadcastFailedError({
            cause: new Error('ETIMEDOUT'), chainId: 'litecoin-regtest', signedAt: 1, encoding: 'P2WSH', ...fields,
        });
        submitWithSignerMock.mockImplementation(async ({ onProgress }) => {
            await onProgress('signing', { encoding: 'P2WSH' });
            const carried = state === 'pair' ? { revealTxHex: REVEAL.txHex, revealTxid: REVEAL.txid } : {};
            await onProgress('broadcasting', { txid: COMMIT.txid, txHex: COMMIT.txHex, ...carried });
            if (state === 'pair') throw fail({ signedTxHex: COMMIT.txHex, txid: COMMIT.txid, phase: 'phase1', ...carried });
            onProgress('p2sh_spending', { phase1Txid: COMMIT.txid });
            throw fail({ signedTxHex: REVEAL.txHex, txid: REVEAL.txid, phase: 'phase2' });
        });
        await submitAction({
            vault: { pendingTxs, accounts: memCollection(), addresses: memCollection(), wallets: memCollection(), settings: { get: async () => ({}), put: async () => {} } },
            walletId: 'w1',
            chainRegistry: { get: () => ({ coin: 'litecoin', networkKind: 'regtest', defaultAddressType: 'p2wpkh', addressTypes: ['p2wpkh'] }) },
            sdkRegistry: {}, chainId: 'litecoin-regtest',
            actionData: { action: 'BROADCAST', params: { MESSAGE: 'hi' } },
            encoderOpts: { pubkey: 'ab', change: 'rltc1qsrc', sourceAddress: 'rltc1qsrc' },
            signingPaths: [{ inputIndex: 0, path: "m/84'/1'/0'/0/0" }],
            signer: { id: 's', kind: 'software' },
            pendingTxMeta: { fromAddress: 'rltc1qsrc', toAddress: null, actionSummary: 'Broadcast' },
            onBroadcastFailure: engine.enqueueOnBroadcastFailure('w1'),
        }).catch((err) => err);
        const [record] = await pendingTxs.list();
        const want = OLD[state];
        // Check the unanswered mark apart, since the old release did not store it.
        const { broadcastUnanswered, ...stored } = record;
        expect(broadcastUnanswered).toBe(true);
        expect(settled(stored, record.id)).toEqual(settled(want.record, want.record.id));
        const queues = JSON.parse(localStorage.getItem('xchain.broadcastQueue'));
        const old = JSON.parse(want.stored['xchain.broadcastQueue'], (_key, value) => (
            value?.signedTxHex ? { ...value, broadcastUnanswered: true } : value
        ));
        expect(settled(queues, record.id)).toEqual(settled(old, want.record.id));
    });

    it('matches what the commit recovery writer stores', async () => {
        stubLocalStorage();
        const [{ createdAt: _at, ...saved }] = JSON.parse(OLD.recovery['xc:envelopeCommits']);
        await recordPendingCommit(saved);
        expect(settled(JSON.parse(localStorage.getItem('xc:envelopeCommits')), 'ID'))
            .toEqual(settled(JSON.parse(OLD.recovery['xc:envelopeCommits']), 'ID'));
    });
});

describe('removing a wallet', () => {
    it('erases a record kept for its reveal, and leaves another wallet its own', async () => {
        const kept = { ...OLD.pair.record, status: 'failed', revealKept: true };
        const address = (id, accountId, addr) => ({ id, accountId, chain: 'litecoin', network: 'regtest', address: addr });
        const names = ['signers', 'pendingAirdrops', 'pendingDeploys', 'multisigSigningSessions', 'coSignerAccounts',
            'watchlistEntries', 'priceAlerts', 'gatedKeys', 'autopayOrders', 'connectedSites', 'pendingFileUploads'];
        const vault = {
            ...Object.fromEntries(names.map((name) => [name, memCollection()])),
            wallets: memCollection({ id: 'w1', importedKeys: [] }, { id: 'w2', importedKeys: [] }),
            accounts: memCollection({ id: 'a1', walletId: 'w1' }, { id: 'a2', walletId: 'w2' }),
            addresses: memCollection(address('x1', 'a1', 'rltc1qsrc'), address('x2', 'a2', 'rltc1qother')),
            pendingTxs: memCollection(kept, { ...kept, id: 'theirs', fromAddress: 'rltc1qother' }),
        };
        await removeWallet({ vault, walletId: 'w1' });
        expect((await vault.pendingTxs.list()).map((r) => r.id)).toEqual(['theirs']);
    });
});
