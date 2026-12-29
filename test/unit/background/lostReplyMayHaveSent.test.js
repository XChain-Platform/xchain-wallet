// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Stop the worker after the network took a send and before the open popup hears back.
// The popup must ask for a check first, and History must hold the payment to check.

import { afterEach, describe, expect, it, vi } from 'vitest';

const submitWithSignerMock = vi.hoisted(() => vi.fn());
vi.mock('../../../packages/core/src/sdk/submitWithSigner.js', async (importOriginal) => ({
    ...(await importOriginal()),
    submitWithSigner: submitWithSignerMock,
}));

const { mergePendingEntries, pendingDisplayState, pendingTxToEntry } = await import('../../../packages/core/src/shared/utils/pendingHistory.js');
const { BROADCAST_MESSAGE_TYPES } = await import('../../../packages/core/src/shared/utils/broadcastRoutes.js');
const { rbfFailureMessage } = await import('../../../packages/core/src/shared/utils/rbfFailureMessage.js');
const { readFailureMessage } = await import('../../../packages/core/src/shared/utils/readFailureMessage.js');
const { submitFailureMessage } = await import('../../../packages/core/src/shared/utils/submitFailureMessage.js');
const { userFacingMessage } = await import('../../../packages/core/src/shared/utils/userFacingMessage.js');
const { InMemoryBackend } = await import('../../../packages/core/src/storage/backend.js');
const { Vault } = await import('../../../packages/core/src/storage/Vault.js');
const { createBackgroundHost } = await import('../../../packages/extension/src/background/createBackgroundHost.js');
const { BACKGROUND_INTERRUPTED_MESSAGE, sendMessage } = await import('../../../packages/extension/src/shared/chromeMessaging.js');

const CHECK_FIRST = 'Check your activity first: it may already have gone through.';
const CHAIN = 'bitcoin-regtest';
const W = 'w1';
const FROM = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';
const TO = 'bcrt1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qzf4jry';
const TXID = 'ab'.repeat(32);
const descriptor = { id: CHAIN, coin: 'bitcoin', networkKind: 'regtest', nativeTick: 'BTC', addressTypes: ['p2wpkh'] };

// Boot a worker over one stored vault, so a second boot reads what the first one wrote.
async function bootWorker(backend) {
    const vault = new Vault({ backend, masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    const sdk = {
        encoder: { getUTXOs: async () => [] },
        getUnconfirmed: async () => [],
        wallet: {},
    };
    return createBackgroundHost({
        vault: {
            pendingTxs: vault.pendingTxs,
            wallets: { list: async () => [{ id: W }], get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { list: async () => [{ id: 'acct', walletId: W }], get: async () => ({ id: 'acct', walletId: W }), findBy: async () => [{ id: 'acct', walletId: W }] },
            addresses: { list: async () => [{
                id: 'addr', accountId: 'acct', chain: 'bitcoin', network: 'regtest', address: FROM,
                publicKey: `02${'aa'.repeat(32)}`, derivationPath: "m/84'/1'/0'/0/0",
            }] },
            settings: { get: async () => ({ activeNetwork: 'regtest' }), put: async () => {} },
        },
        chainRegistry: { get: () => descriptor, list: () => [descriptor], chainIdFor: () => CHAIN },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => ({ kind: 'software', lock() {} }), has: () => true },
        approvals: { request: async () => ({ approved: true }), fetch: () => null, resolve: async () => true },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

// Close every port without an answer, as Chrome does when the worker stops.
function stopWorkerAfter(handle = async () => {}) {
    const runtime = { lastError: undefined };
    runtime.sendMessage = vi.fn((message, callback) => {
        void Promise.resolve(handle(message)).then(() => {
            runtime.lastError = { message: 'The message port closed before a response was received.' };
            callback(undefined);
            runtime.lastError = undefined;
        });
    });
    vi.stubGlobal('chrome', { runtime });
}

async function lostReply(type) {
    stopWorkerAfter();
    return sendMessage(type, {}, { retryDelays: [] }).catch((err) => err);
}

afterEach(() => { vi.unstubAllGlobals(); submitWithSignerMock.mockReset(); });

describe('a worker that stops after the network took the send, popup open', () => {
    it('asks for a check first, and History lists that payment', async () => {
        const backend = new InMemoryBackend();
        const first = await bootWorker(backend);
        let accepted;
        const networkTookIt = new Promise((resolve) => { accepted = resolve; });
        submitWithSignerMock.mockImplementation(async ({ onProgress }) => {
            await onProgress('broadcasting', { txid: TXID, txHex: 'beef' });
            accepted();
            return new Promise(() => {});
        });
        stopWorkerAfter((message) => Promise.race([
            networkTookIt,
            first.handle(message).then((res) => { throw new Error(JSON.stringify(res)); }),
        ]));

        const err = await sendMessage('action.send', {
            walletId: W, chainId: CHAIN, from: { address: FROM, publicKey: `02${'aa'.repeat(32)}`, derivationPath: "m/84'/1'/0'/0/0" },
            to: TO, asset: 'BTC', amount: '0.001', tick: 'BTC',
        }).catch((caught) => caught);

        const restarted = await bootWorker(backend);
        const { result } = await restarted.handle({ type: 'pendingTxs.forAddress', request: { chainId: CHAIN, address: FROM } });
        const now = Date.now();
        const rows = mergePendingEntries({ confirmed: [], pending: result.map((pendingTx) => pendingTxToEntry({
            chainId: CHAIN, address: FROM, pendingTx, ownAddresses: new Set([FROM]), observedAtMs: now,
        })) }).pending;
        expect(rows).toHaveLength(1);
        expect(JSON.stringify(rows[0])).toContain(TXID);
        expect(pendingDisplayState(rows[0], now)).not.toBe('failed');

        expect(submitFailureMessage(err, { verb: 'send', fallback: "Couldn't send." })).toBe(CHECK_FIRST);
    });
});

describe('the sentence for a request whose reply was lost', () => {
    it.each([
        ...BROADCAST_MESSAGE_TYPES, 'largeMultiSend.start', 'largeMultiSend.resume', 'approval.resolve',
        'action.notKnownYet', 'auth.notKnownYet', 'wallet.notKnownYet', 'future.request',
    ])('asks for a check first after %s', async (type) => {
        expect((await lostReply(type)).message).toBe(CHECK_FIRST);
    });

    it.each([
        'wallet.list', 'balances.address', 'history.walletBatch', 'token.info', 'settings.update', 'contacts.save',
        'action.composeForConfirm', 'action.bet.composeForConfirm', 'action.send.psbt', 'action.psbt', 'action.preflight',
        'auth.signMessage', 'auth.signPsbt', 'auth.signPsbt.hw', 'auth.signWatcherBundle', 'largeMultiSend.estimate', 'wallet.unlock',
    ])('keeps the old sentence after %s, which sends nothing', async (type) => {
        expect((await lostReply(type)).message).toBe(BACKGROUND_INTERRUPTED_MESSAGE);
    });

    it('classes no worker route that names a send as sending nothing', async () => {
        const types = (await bootWorker(new InMemoryBackend())).types();
        const safe = [];
        for (const type of types) {
            if ((await lostReply(type)).message === BACKGROUND_INTERRUPTED_MESSAGE) safe.push(type);
        }
        expect(safe.length).toBeGreaterThan(100);
        expect(safe.filter((type) => BROADCAST_MESSAGE_TYPES.has(type))).toEqual([]);
        expect(safe.filter((type) => /broadcast\.|send|sign|pay|publish|place|cpfp|finalize|resume|start/i.test(type))).toEqual([
            'action.coinpay.psbt', 'action.gatedPublish.composeForConfirm', 'action.gatedPublish.psbt',
            'action.quoteMaxSendable', 'action.send.psbt', 'auth.signMessage', 'auth.signPsbt', 'auth.signPsbt.hw',
            'auth.signWatcherBundle', 'bet.projectPayout', 'broadcast.queue.list', 'coinpays.forAddress',
            'coinpays.matchSides', 'coinpays.obligationsForAddress', 'gatedContent.sendReadiness',
            'largeMultiSend.estimate', 'largeMultiSend.list', 'multisig.cosignerInfo', 'send.lockedOutcomes.list',
        ]);
    });

    it.each([
        ['speed up and cancel', (err) => rbfFailureMessage(err, 'Speed up failed. Try again.')],
        ['multisig broadcast and Large Send', (err) => userFacingMessage(err, "Couldn't broadcast the signed transaction.")],
        ['PSBT broadcast', (err) => readFailureMessage(err, 'broadcast this transaction')],
    ])('reaches the screen for %s', async (_name, render) => {
        const text = render(await lostReply('tx.replace'));
        expect(text).toContain(CHECK_FIRST);
        expect(text).not.toMatch(/try again|safe/i);
    });
});
