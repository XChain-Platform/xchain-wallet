// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What History says after the network refuses a send because its coins are used.
// An earlier send of the same bytes may have used them, so it never says nothing was sent.

import { describe, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { t } from '../../../packages/core/src/i18n/index.js';
import { pendingCopyFor } from '../../../packages/core/src/shared/routes/HistoryShared.jsx';
import { mergePendingEntries, pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'litecoin-regtest';
const W = 'w1';
const ADDR = 'rltc1qsrc';
const TX = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TXID = rawTxid(TX.txHex);
const chainRegistry = {
    get: () => ({ id: CHAIN, coin: 'litecoin', networkKind: 'regtest' }),
    list: () => [],
    chainIdFor: () => CHAIN,
};
const NOTHING_SENT = {
    row: 'pending.row.failed',
    headline: 'pending.detail.failed',
    help: 'pending.detail.failedHelp',
};
const CHECK_FIRST = {
    row: 'history.status.failed',
    headline: 'pending.detail.failedSectionLabel',
    help: 'shell.queuedBroadcastBanner.permanentFailureRemoved',
};

const refusal = (message, nodeCode, data = {}) => Object.assign(new Error(`Encoder RPC error: ${message}`), {
    details: { context: { reason: 'NODE_REJECTED', node_code: nodeCode, ...data } },
});
const LOOKUPS = {
    found: async () => ({ block_height: 94474 }),
    missed: async () => null,
    unanswered: async () => { throw new Error('Encoder request timed out'); },
};

async function boot(refuse, lookup) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    const sdk = {
        encoder: {
            broadcastTx: vi.fn(async () => { throw refuse; }),
            getUTXOs: trackerFor(TX.prevouts, networks.regtest).getUTXOs,
            getTxBlock: vi.fn(LOOKUPS[lookup]),
        },
        getUnconfirmed: async () => {
            if (lookup === 'unanswered') throw new Error('Explorer request timed out');
            return [];
        },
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
        sdk,
        send: () => call('broadcast.signedTx', {
            walletId: W, chainId: CHAIN, txHex: TX.txHex, txid: TXID, fromAddress: ADDR,
        }),
        // Read each row's state and copy the way History does.
        history: async () => {
            const { result } = await call('pendingTxs.forAddress', { chainId: CHAIN, address: ADDR });
            return copyOf(result);
        },
    };
}

function copyOf(records) {
    const now = Date.now();
    const pending = records.map((pendingTx) => pendingTxToEntry({
        chainId: CHAIN, address: ADDR, pendingTx, ownAddresses: new Set([ADDR]), observedAtMs: now,
    }));
    return mergePendingEntries({ confirmed: [], pending }).pending.map((entry) => {
        const state = pendingDisplayState(entry, now);
        return { state, copy: pendingCopyFor(state, entry) };
    });
}

const SPENT = [
    ['Missing inputs', refusal('Missing inputs', -25)],
    ['bad-txns-inputs-missingorspent', refusal('bad-txns-inputs-missingorspent', -25)],
    ['txn-mempool-conflict', refusal('txn-mempool-conflict', -26)],
    ['a reason carried only beside the message',
        refusal('Transaction broadcast failed', -25, { node_reason: 'INPUTS_MISSING_OR_SPENT' })],
];

describe('History after a send refused for used-up coins', () => {
    it.each(SPENT)('shows it as sent when the lookup finds it: %s', async (_name, refuse) => {
        const h = await boot(refuse, 'found');

        expect((await h.send()).ok).toBe(true);

        const [row] = await h.history();
        expect(row.state).not.toBe('failed');
        expect(row.copy.help).not.toBe(NOTHING_SENT.help);
    });

    describe.each(['missed', 'unanswered'])('lookup %s', (lookup) => {
        it.each(SPENT)('says to check activity first: %s', async (_name, refuse) => {
            const h = await boot(refuse, lookup);

            expect((await h.send()).ok).toBe(false);
            expect(h.sdk.encoder.getTxBlock).toHaveBeenCalled();

            const [row] = await h.history();
            expect(row.state).toBe('failed');
            expect(row.copy.help).not.toBe(NOTHING_SENT.help);
            expect(row.copy).toEqual(CHECK_FIRST);
        });
    });

    it('uses sentences the catalog already has', () => {
        expect(t(CHECK_FIRST.row)).toBe('Failed');
        expect(t(CHECK_FIRST.headline)).toBe('Failed transaction');
        expect(t(CHECK_FIRST.help)).toMatch(/Check your activity first: it may already have gone through\.$/);
    });

    it('still says nothing was sent when the refusal names a fault in the bytes', async () => {
        const h = await boot(refusal('dust', -26), 'missed');

        expect((await h.send()).ok).toBe(false);

        expect((await h.history())[0].copy).toEqual(NOTHING_SENT);
    });

    it.each([
        ['a send that died before signing', { error: 'Wrong password' }],
        ['a signed send a freeze stopped', { txid: TXID, error: 'Signing is paused.' }],
        ['a record with no reason', { error: null }],
    ])('still says nothing was sent for %s', (_name, over) => {
        const [row] = copyOf([{ id: 'p1', status: 'failed', fromAddress: ADDR, ...over }]);

        expect(row.copy).toEqual(NOTHING_SENT);
    });
});
