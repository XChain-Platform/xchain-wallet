// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Two surfaces of one wallet can each hold a review built over the same coins
// once the encoder's reservation lapses. The background refuses the second
// before signing while the first send is signing, broadcasting or recently
// broadcast, so it can neither replace the first payment nor sit doomed in
// the queue.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Transaction, networks } from 'bitcoinjs-lib';
import { secp256k1 } from '@noble/curves/secp256k1';
import { TEST_KEYS, pubkeyOf } from '../../helpers/hwSignedReply.js';
import { prevoutScripts } from '../../helpers/signedTx.js';

const {
    sendTokenMock, orderActionMock, broadcastTxMock, quoteMaxSendableMock, createTxMock, deployChunkedRunMock,
} = vi.hoisted(() => ({
    sendTokenMock: vi.fn(),
    orderActionMock: vi.fn(),
    broadcastTxMock: vi.fn(),
    quoteMaxSendableMock: vi.fn(),
    createTxMock: vi.fn(),
    deployChunkedRunMock: vi.fn(),
}));

// A paired hardware signer for every hardware route.
vi.mock('../../../packages/extension/src/background/signerBridge.js', async (importOriginal) => ({
    ...(await importOriginal()),
    getTransport: () => ({}),
    requireTransport: () => ({}),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        flows: {
            ...actual.flows,
            sendToken: sendTokenMock,
            orderAction: orderActionMock,
            quoteMaxSendable: quoteMaxSendableMock,
            deployChunkedRun: deployChunkedRunMock,
            resolveSigner: async () => ({ kind: 'ledger', signerRecord: { id: 'ledger-one' } }),
            buildRemoteSigner: () => ({ kind: 'ledger' }),
        },
    };
});

import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { OWN_SPEND_HOLD_MS, claimingSdkRegistry, createOwnSpendLedger, createRouteClaims } from '../../../packages/extension/src/background/ownSpends.js';
import { isAlreadyOnNetworkRejection } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { QUIT_DEFERRING_MESSAGE_TYPES } from '../../../packages/desktop/main/quitGuard.js';
import { BROADCAST_MESSAGE_TYPES } from '../../../packages/core/src/shared/utils/broadcastRoutes.js';

// Each fake PSBT names the outpoints it spends.
const PSBT_INPUTS = {
    'psbt-a': [{ prevTxHash: 'aa'.repeat(32), prevTxIndex: 0 }],
    'psbt-b': [{ prevTxHash: 'AA'.repeat(32), prevTxIndex: 0 }],
    'psbt-c': [{ prevTxHash: 'cc'.repeat(32), prevTxIndex: 1 }],
};

// The source address pays the first test key; a raw broadcast is checked
// against the script and amount the tracker reports for each coin it spends.
const SOURCE_KEY = TEST_KEYS[0];
const SOURCE_SCRIPT = prevoutScripts('p2wpkh', SOURCE_KEY).script;

// What the tracker reports at the source address: the coin psbt-a spends and one more.
const SOURCE_UTXOS = [
    { txid: 'aa'.repeat(32), vout: 0, value: 100000, scriptPubKey: SOURCE_SCRIPT },
    { txid: 'cc'.repeat(32), vout: 1, value: 50000 },
];

function makeHost(sourceUtxos = SOURCE_UTXOS) {
    return createBackgroundHost({
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        vault: {
            settings: { get: async () => ({ activeNetwork: 'mainnet' }) },
            wallets: { list: async () => [] },
            addresses: {
                list: async () => [{
                    id: 'addr-one', address: 'source-one', accountId: 'acct-one', chain: 'bitcoin', network: 'mainnet',
                    publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0",
                }],
            },
            accounts: { get: async (id) => (id === 'acct-one' ? { id, walletId: 'wallet-one' } : null) },
            pendingTxs: (() => {
                const records = new Map();
                return {
                    put: async (r) => { records.set(r.id, r); },
                    get: async (id) => records.get(id) ?? null,
                    list: async () => [...records.values()],
                    findBy: async () => [],
                };
            })(),
        },
        chainRegistry: {
            chainIdFor: (coin, network) => (coin === 'bitcoin' && network === 'mainnet' ? 'bitcoin-mainnet' : null),
            get: (id) => (id === 'bitcoin-mainnet' ? { id, coin: 'bitcoin', networkKind: 'mainnet' } : null),
            descriptorFor: (id) => (id === 'bitcoin-mainnet' ? { id, coin: 'bitcoin', networkKind: 'mainnet' } : null),
            list: () => [],
        },
        sdkRegistry: {
            for: () => ({}),
            get: () => ({
                wallet: {
                    decomposePsbt: (hex) => ({ inputs: PSBT_INPUTS[hex] ?? [] }),
                    getBitcoinNetwork: () => networks.bitcoin,
                },
                // The explorer's coin balance: both tracker coins, confirmed.
                getAddress: async () => ({ balances: { confirmed: '0.0015' } }),
                getBalances: async () => ({ data: [] }),
                encoder: {
                    broadcastTx: broadcastTxMock,
                    createTx: createTxMock,
                    getUTXOs: async () => ({ utxos: sourceUtxos.map((row) => ({ ...row })) }),
                },
            }),
        },
    });
}

function sendRequest(psbtHex, to, amount) {
    return {
        type: 'action.send',
        request: {
            walletId: 'wallet-one',
            chainId: 'bitcoin-mainnet',
            from: { address: 'source-one' },
            to,
            tick: 'BTC',
            amount,
            prebuiltPsbt: { psbtHex },
        },
    };
}

const SPENT = {
    ok: false,
    error: {
        name: 'InputsAlreadySpentError',
        message: 'One of the coins this transaction spends has already been used. Start over to build a new one.',
    },
};

let clock;
beforeEach(() => {
    clock = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    sendTokenMock.mockReset();
    orderActionMock.mockReset();
    broadcastTxMock.mockReset();
    quoteMaxSendableMock.mockReset();
    createTxMock.mockReset();
    deployChunkedRunMock.mockReset();
    quoteMaxSendableMock.mockResolvedValue(null);
});
afterEach(() => {
    vi.restoreAllMocks();
});

describe('sends over the same coins from two surfaces', () => {
    it('refuses a different send over coins another send just broadcast', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();

        await expect(host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-a' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual(SPENT);
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });

    it('refuses the second while the first is still signing', async () => {
        let finish;
        sendTokenMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
        const host = makeHost();

        const first = host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await vi.waitFor(() => expect(sendTokenMock).toHaveBeenCalledTimes(1));
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual(SPENT);
        finish({ txid: 'tx-a' });
        await expect(first).resolves.toEqual({ ok: true, result: { txid: 'tx-a' } });
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });

    it('still names a matching send started in the same turn as already in progress', async () => {
        let finish;
        sendTokenMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
        const host = makeHost();

        const first = host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        const second = host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(second).resolves.toMatchObject({ ok: false, error: { name: 'SendAlreadyInProgressError' } });
        finish({ txid: 'tx-a' });
        await expect(first).resolves.toEqual({ ok: true, result: { txid: 'tx-a' } });
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });

    it('frees the coins when the first send ends without a broadcast', async () => {
        sendTokenMock
            .mockRejectedValueOnce(Object.assign(new Error('Wrong password'), { name: 'InvalidPasswordError' }))
            .mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await expect(host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003')))
            .resolves.toMatchObject({ ok: false, error: { name: 'InvalidPasswordError' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('lets sends over other coins through, and the held coins go after the hold', async () => {
        sendTokenMock
            .mockResolvedValueOnce({ txid: 'tx-a' })
            .mockResolvedValueOnce({ txid: 'tx-c' })
            .mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(sendRequest('psbt-c', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-c' } });
        clock += OWN_SPEND_HOLD_MS - 1;
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual(SPENT);
        clock += 1;
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });
});

// A transaction spending outpoint aa..aa:0, signed by the source key, as the
// queue holds it. The host verifies its signature before it queues or sends it.
function signedSpendOfSourceCoin() {
    const tx = new Transaction();
    tx.version = 2;
    tx.addInput(Buffer.from('aa'.repeat(32), 'hex'), 0, 0xfffffffd);
    tx.addOutput(Buffer.from(`0014${'11'.repeat(20)}`, 'hex'), 10000);
    const pub = pubkeyOf(SOURCE_KEY);
    const code = Buffer.from(`76a914${SOURCE_SCRIPT.slice(4)}88ac`, 'hex');
    const digest = tx.hashForWitnessV0(0, code, 100000, Transaction.SIGHASH_ALL);
    const sig = secp256k1.sign(Uint8Array.from(digest), Uint8Array.from(Buffer.from(SOURCE_KEY, 'hex')), { prehash: false, lowS: true }).toHex('der');
    tx.setWitness(0, [Buffer.from(`${sig}01`, 'hex'), Buffer.from(pub, 'hex')]);
    return tx.toHex();
}
const RAW_A = signedSpendOfSourceCoin();

// The send signs, the node cannot be reached, and the signed bytes go to the queue.
function queueTheSend(extra = {}) {
    sendTokenMock.mockImplementationOnce(async (opts) => {
        await opts.onBroadcastFailure({ signedTxHex: RAW_A, txid: 'tx-q', chainId: 'bitcoin-mainnet', signedAt: 1, ...extra });
        throw Object.assign(new Error('broadcast failed (phase1): ECONNREFUSED'), { name: 'BroadcastFailedTransientError' });
    });
}
async function queuedIds(host) {
    const listed = await host.handle({ type: 'broadcast.queue.list', request: { walletId: 'wallet-one' } });
    return (listed.result ?? []).map((entry) => entry.id);
}

describe('a send waiting in the broadcast queue', () => {
    it('keeps its coins until the user discards it', async () => {
        queueTheSend();
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await expect(host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003')))
            .resolves.toMatchObject({ ok: false, error: { name: 'BroadcastFailedTransientError' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        clock += OWN_SPEND_HOLD_MS * 4;
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);

        const [id] = await queuedIds(host);
        await host.handle({ type: 'broadcast.queue.discard', request: { walletId: 'wallet-one', id } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('still goes out from the queue, and holds its coins once it has', async () => {
        queueTheSend();
        broadcastTxMock.mockResolvedValueOnce({ txid: 'tx-q' });
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        const [id] = await queuedIds(host);
        await expect(host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: 'wallet-one', id } }))
            .resolves.toMatchObject({ ok: true, result: { txid: 'tx-q' } });
        expect(await queuedIds(host)).toEqual([]);
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        clock += OWN_SPEND_HOLD_MS;
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('frees its coins when the node refuses it for good', async () => {
        queueTheSend({ broadcastUnanswered: false });
        broadcastTxMock.mockRejectedValueOnce(new Error('bad-txns-inputs-missingorspent'));
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        const [id] = await queuedIds(host);
        await expect(host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: 'wallet-one', id } }))
            .resolves.toMatchObject({ ok: false, error: { name: 'BroadcastFailedPermanentError' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('holds coins named by queued bytes in the ledger itself', async () => {
        const ledger = createOwnSpendLedger();
        const coin = [{ txid: 'aa'.repeat(32), vout: 0 }];
        await expect(ledger.claim('bitcoin-mainnet', coin, { queued: coin }))
            .rejects.toMatchObject({ name: 'InputsAlreadySpentError' });
        await expect(ledger.claim('bitcoin-testnet', coin, { queued: [] })).resolves.toBeTruthy();
    });

    it('refuses queued names and keeps them held after the queued send lands', async () => {
        const ledger = createOwnSpendLedger();
        await expect(ledger.claim('bitcoin-mainnet', [], {
            names: ['alpha'], queuedNames: ['ALPHA'],
        })).rejects.toMatchObject({ name: 'NameSaleInFlightError' });

        await ledger.hold('bitcoin-mainnet', [], 'sale-txid', { names: ['alpha'] });
        await expect(ledger.claim('bitcoin-mainnet', [], { names: ['ALPHA'] }))
            .rejects.toMatchObject({ name: 'NameSaleInFlightError' });
        await expect(ledger.claim('bitcoin-mainnet', [], { names: ['BETA'] }))
            .resolves.toBeTruthy();
    });
});

function actionRequest(type, psbtHex) {
    return {
        type,
        request: {
            walletId: 'wallet-one',
            chainId: 'bitcoin-mainnet',
            from: { address: 'source-one' },
            prebuiltPsbt: { psbtHex },
        },
    };
}

describe('every action the background signs over the same coins', () => {
    it('refuses an order over coins a send just spent, before the order signs', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(actionRequest('action.order', 'psbt-b'))).resolves.toEqual(SPENT);
        expect(orderActionMock).not.toHaveBeenCalled();
    });

    it('refuses a send over coins an order is spending, and frees them when the order fails', async () => {
        let finish;
        orderActionMock
            .mockReturnValueOnce(new Promise((resolve, reject) => { finish = reject; }));
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        const order = host.handle(actionRequest('action.order', 'psbt-a'));
        await vi.waitFor(() => expect(orderActionMock).toHaveBeenCalledTimes(1));
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        finish(Object.assign(new Error('Wrong password'), { name: 'InvalidPasswordError' }));
        await expect(order).resolves.toMatchObject({ ok: false, error: { name: 'InvalidPasswordError' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('claims the coins on every signing route the desktop shell waits for at quit', async () => {
        const routes = [...QUIT_DEFERRING_MESSAGE_TYPES]
            .filter((type) => /^action\.[A-Za-z]+$/.test(type) && type !== 'action.send');
        expect(routes.length).toBeGreaterThan(40);
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();
        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));

        const unclaimed = [];
        for (const type of routes) {
            const reply = await host.handle(actionRequest(type, 'psbt-b'));
            if (reply?.error?.name !== 'InputsAlreadySpentError') unclaimed.push(type);
        }
        expect(unclaimed).toEqual([]);
    });

    it('claims the coins of the handshake and label publish routes before they sign', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();
        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));

        await expect(host.handle(actionRequest('messaging.handshake', 'psbt-b'))).resolves.toEqual(SPENT);
        await expect(host.handle(actionRequest('wallet.publishLabels', 'psbt-b'))).resolves.toEqual(SPENT);
        const prepared = actionRequest('wallet.publishLabels', 'psbt-b');
        const { chainId, ...rest } = prepared.request;
        await expect(host.handle({ type: prepared.type, request: { ...rest, preparation: { chainId } } }))
            .resolves.toEqual(SPENT);
    });

    it('leaves no software broadcast route unclaimed without a stated reason', async () => {
        const exempt = new Map([
            ['action.send', 'claims inside sendWithHold'],
            ['broadcast.signedTx', 'claims the raw transaction in its own wrapper'],
            ['broadcast.queue.broadcast', 'its coins are held through the queue entry'],
            ['tx.replace', 'replaces a transaction this wallet already holds the coins of'],
            ['multisigSign.finalize', 'claims the session transaction in its own wrapper'],
        ]);
        const routes = [...BROADCAST_MESSAGE_TYPES].filter((type) => !type.endsWith('.hw') && !exempt.has(type));
        expect(routes).toEqual(expect.arrayContaining(['messaging.handshake', 'wallet.publishLabels', 'action.order']));
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();
        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));

        const unclaimed = [];
        for (const type of routes) {
            const reply = await host.handle(actionRequest(type, 'psbt-b'));
            if (reply?.error?.name !== 'InputsAlreadySpentError') unclaimed.push(type);
        }
        expect(unclaimed).toEqual([]);
    });
});

// The route's flow asks the encoder for its PSBT, as a dApp send and a send or
// action with no reviewed PSBT do, and then signs what came back.
function buildsAtSubmit(flowMock, psbtHex, txid, signs = () => {}) {
    createTxMock.mockResolvedValueOnce({ psbt: psbtHex });
    flowMock.mockImplementationOnce(async (opts) => {
        await opts.sdkRegistry.get(opts.chainId).encoder.createTx({});
        signs();
        return { txid };
    });
}
const withoutReview = ({ type, request }) => {
    const { prebuiltPsbt: _reviewed, ...rest } = request;
    return { type, request: rest };
};

describe('a PSBT the route builds itself', () => {
    it('claims the coins of a send built at submit time', async () => {
        buildsAtSubmit(sendTokenMock, 'psbt-a', 'tx-a');
        const host = makeHost();

        await expect(host.handle(withoutReview(sendRequest('psbt-a', 'recipient-one', '0.0003'))))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-a' } });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
    });

    it('refuses an action built at submit time over held coins before it signs', async () => {
        const signs = vi.fn();
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        buildsAtSubmit(orderActionMock, 'psbt-b', 'tx-b', signs);
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(withoutReview(actionRequest('action.order', 'psbt-b')))).resolves.toEqual(SPENT);
        expect(signs).not.toHaveBeenCalled();
    });

    it('frees the coins of a build that never went out', async () => {
        createTxMock.mockResolvedValueOnce({ psbt: 'psbt-a' });
        orderActionMock.mockImplementationOnce(async (opts) => {
            await opts.sdkRegistry.get(opts.chainId).encoder.createTx({});
            throw Object.assign(new Error('Wrong password'), { name: 'InvalidPasswordError' });
        });
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await host.handle(withoutReview(actionRequest('action.order', 'psbt-a')));
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('claims every leg of a chunked deploy and keeps the legs that went out', async () => {
        let legTwoBuilt;
        let failLegTwo;
        createTxMock.mockResolvedValueOnce({ psbt: 'psbt-a' }).mockResolvedValueOnce({ psbt: 'psbt-c' });
        broadcastTxMock.mockResolvedValueOnce({ txid: 'tx-leg-one' });
        deployChunkedRunMock.mockImplementationOnce(async (opts) => {
            const encoder = opts.sdkRegistry.get(opts.chainId).encoder;
            await encoder.createTx({});
            await encoder.broadcastTx(RAW_A);
            await encoder.createTx({});
            legTwoBuilt();
            await new Promise((resolve, reject) => { failLegTwo = reject; });
        });
        sendTokenMock.mockResolvedValue({ txid: 'tx-b' });
        const host = makeHost();

        const built = new Promise((resolve) => { legTwoBuilt = resolve; });
        const deploy = host.handle(actionRequest('action.deployChunked', undefined));
        await built;
        const legTwoCoins = { type: 'action.send', request: { ...sendRequest('psbt-c', 'recipient-two', '0.0001').request } };
        await expect(host.handle(legTwoCoins)).resolves.toEqual(SPENT);

        failLegTwo(new Error('leg two could not be signed'));
        await expect(deploy).resolves.toMatchObject({ ok: false });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        await expect(host.handle(legTwoCoins)).resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('keeps a leg the node reports as already known when a later leg fails', async () => {
        let legTwoBuilt;
        let failLegTwo;
        const alreadyKnown = new Error('txn-already-known');
        expect(isAlreadyOnNetworkRejection(alreadyKnown)).toBe(true);
        createTxMock.mockResolvedValueOnce({ psbt: 'psbt-a' }).mockResolvedValueOnce({ psbt: 'psbt-c' });
        broadcastTxMock.mockRejectedValueOnce(alreadyKnown);
        deployChunkedRunMock.mockImplementationOnce(async (opts) => {
            const encoder = opts.sdkRegistry.get(opts.chainId).encoder;
            await encoder.createTx({});
            try {
                await encoder.broadcastTx(RAW_A);
            } catch (err) {
                if (!isAlreadyOnNetworkRejection(err)) throw err;
            }
            await encoder.createTx({});
            legTwoBuilt();
            await new Promise((resolve, reject) => { failLegTwo = reject; });
        });
        sendTokenMock.mockResolvedValue({ txid: 'tx-b' });
        const host = makeHost();

        const built = new Promise((resolve) => { legTwoBuilt = resolve; });
        const deploy = host.handle(actionRequest('action.deployChunked', undefined));
        await built;
        const legTwoCoins = {
            type: 'action.send', request: { ...sendRequest('psbt-c', 'recipient-two', '0.0001').request },
        };
        failLegTwo(new Error('leg two could not be signed'));
        await expect(deploy).resolves.toMatchObject({ ok: false });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        await expect(host.handle(legTwoCoins)).resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });

    it('claims the coins of an action on a hardware route', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(actionRequest('action.order.hw', 'psbt-b'))).resolves.toEqual(SPENT);
        expect(orderActionMock).not.toHaveBeenCalled();
    });

    it('frees the coins of a hardware action that ends unsigned', async () => {
        orderActionMock.mockRejectedValueOnce(new Error('The device refused the request'));
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await expect(host.handle(actionRequest('action.order.hw', 'psbt-a'))).resolves.toMatchObject({ ok: false });
        expect(orderActionMock).toHaveBeenCalledTimes(1);
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });
});

function rawBroadcast(txHex) {
    return {
        type: 'broadcast.signedTx',
        request: { walletId: 'wallet-one', chainId: 'bitcoin-mainnet', txHex },
    };
}

describe('a raw signed transaction', () => {
    it('is refused over coins a send from the wallet holds, before it goes out', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(rawBroadcast(RAW_A))).resolves.toEqual(SPENT);
        expect(broadcastTxMock).not.toHaveBeenCalled();
    });

    it('holds its coins once it goes out, and the same bytes may go out again', async () => {
        broadcastTxMock.mockResolvedValue({ txid: 'tx-raw' });
        const host = makeHost();

        await expect(host.handle(rawBroadcast(RAW_A))).resolves.toMatchObject({ ok: true });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004'))).resolves.toEqual(SPENT);
        expect(sendTokenMock).not.toHaveBeenCalled();
        await expect(host.handle(rawBroadcast(RAW_A))).resolves.toMatchObject({ ok: true });
        expect(broadcastTxMock).toHaveBeenCalledTimes(2);
    });

    it('may carry the bytes of a send waiting in the queue', async () => {
        queueTheSend();
        broadcastTxMock.mockResolvedValueOnce({ txid: 'tx-q' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await expect(host.handle(rawBroadcast(RAW_A))).resolves.toMatchObject({ ok: true });
        expect(broadcastTxMock).toHaveBeenCalledTimes(1);
    });

    it('frees its coins when the node refuses it', async () => {
        broadcastTxMock.mockRejectedValueOnce(new Error('bad-txns-inputs-missingorspent'));
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-b' });
        const host = makeHost();

        await expect(host.handle(rawBroadcast(RAW_A))).resolves.toMatchObject({ ok: false });
        await expect(host.handle(sendRequest('psbt-b', 'recipient-two', '0.0004')))
            .resolves.toEqual({ ok: true, result: { txid: 'tx-b' } });
    });
});

describe('Max on the Send form', () => {
    const quote = (host) => host.handle({
        type: 'action.quoteMaxSendable',
        request: {
            walletId: 'wallet-one',
            chainId: 'bitcoin-mainnet',
            from: { address: 'source-one', publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0" },
            to: 'recipient-two',
        },
    });
    const pricedCoins = () => quoteMaxSendableMock.mock.calls.at(-1)[0].encoderOpts.utxos;

    it('prices only the coins no other send holds', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' });
        const host = makeHost();

        await quote(host);
        expect(pricedCoins()).toBeUndefined();
        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await quote(host);
        expect(pricedCoins()).toEqual([SOURCE_UTXOS[1]]);
    });

    it('leaves out the coins of a send waiting in the broadcast queue', async () => {
        queueTheSend();
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await quote(host);
        expect(pricedCoins()).toEqual([SOURCE_UTXOS[1]]);
    });

    it('offers nothing when other sends hold every coin at the address', async () => {
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-a' }).mockResolvedValueOnce({ txid: 'tx-c' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await host.handle(sendRequest('psbt-c', 'recipient-one', '0.0001'));
        quoteMaxSendableMock.mockClear();
        const res = await quote(host);

        expect(res.result).toMatchObject({ maxSats: '0', coinsHeld: true });
        expect(quoteMaxSendableMock).not.toHaveBeenCalled();
    });
});

describe('the available line on the Send form', () => {
    const available = async (host) => {
        const res = await host.handle({
            type: 'balances.address',
            request: { walletId: 'wallet-one', chainId: 'bitcoin-mainnet', address: 'source-one' },
        });
        return res.result?.native?.quantity;
    };

    it('offers the whole balance when no send holds a coin', async () => {
        expect(await available(makeHost())).toBe('150000');
    });

    it('leaves out the coins a queued send holds, as Max does', async () => {
        queueTheSend();
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        expect(await available(host)).toBe('50000');
    });

    it.each([
        ['a missing', undefined],
        ['a fractional number', 0.001],
        ['a fractional string', '0.001'],
        ['a negative', -5],
    ])('keeps the whole balance when a free coin has %s value', async (_label, value) => {
        queueTheSend();
        const free = { ...SOURCE_UTXOS[1] };
        if (value === undefined) delete free.value;
        else free.value = value;
        const host = makeHost([SOURCE_UTXOS[0], free]);

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        expect(await available(host)).toBe('150000');
    });

    it('offers nothing while other sends hold every coin', async () => {
        queueTheSend();
        sendTokenMock.mockResolvedValueOnce({ txid: 'tx-c' });
        const host = makeHost();

        await host.handle(sendRequest('psbt-a', 'recipient-one', '0.0003'));
        await host.handle(sendRequest('psbt-c', 'recipient-one', '0.0001'));
        expect(await available(host)).toBe('0');
    });
});

describe('the refusal on the Send screen', () => {
    it('says the coins are spent and nothing was signed', () => {
        expect(submitFailureMessage(SPENT.error, { verb: 'send' })).toBe(
            'One of the coins this transaction spends has already been used. Start over to build a new one. Nothing was signed.',
        );
    });
});

describe('a build a route hands back unsigned', () => {
    const at = (name) => ({ txid: name.repeat(64), vout: 0 });

    it('frees its coins at once, for the route and for every other send', async () => {
        const ledger = createOwnSpendLedger();
        const route = createRouteClaims(ledger, async () => []);
        const encoder = {
            createTx: async ({ utxos }) => ({ psbt: utxos, reservation: { id: utxos[0].txid } }),
            releaseInputs: vi.fn(async () => { throw new Error('encoder away'); }),
        };
        const view = claimingSdkRegistry({ get: () => ({ encoder }) }, {
            onBuilt: (chainId, _sdk, coins, reservation) => route.claim(chainId, coins, reservation),
            onHandedBack: (reservation) => route.handedBack(reservation),
            onSent: (chainId, coins) => route.sent(chainId, coins, 'ee'.repeat(32)),
        }).get('bitcoin-mainnet');

        await view.encoder.createTx({ utxos: [at('a')] });
        await view.encoder.createTx({ utxos: [at('b')] });
        await expect(view.encoder.releaseInputs(at('a').txid)).rejects.toThrow('encoder away');
        expect(await ledger.heldOutpoints('bitcoin-mainnet')).toEqual([at('b')]);

        await route.sent('bitcoin-mainnet', [at('b')], 'ee'.repeat(32));
        await route.handedBack(at('b').txid);
        await route.settle(true);
        expect(await ledger.heldOutpoints('bitcoin-mainnet')).toEqual([{ ...at('b'), sent: true, sentBy: 'ee'.repeat(32) }]);
    });
});

describe('claims kept in a store', () => {
    function memoryStore() {
        let saved = [];
        return {
            load: async () => saved.map((e) => ({ ...e })),
            save: async (entries) => { saved = entries.map((e) => ({ ...e })); },
        };
    }
    const coin = [{ txid: 'aa'.repeat(32), vout: 0 }];

    it('still refuses the coins after the worker restarts', async () => {
        const store = memoryStore();
        const before = createOwnSpendLedger({ store });
        await before.keep(await before.claim('bitcoin-mainnet', coin));

        const after = createOwnSpendLedger({ store });
        await expect(after.claim('bitcoin-mainnet', coin)).rejects.toMatchObject({ name: 'InputsAlreadySpentError' });
    });

    it('permits identical signed bytes after a worker restart strands their claim', async () => {
        const store = memoryStore();
        const before = createOwnSpendLedger({ store });
        await before.claim('bitcoin-mainnet', coin, { txid: 'signed-a' });

        const after = createOwnSpendLedger({ store });
        await expect(after.claim('bitcoin-mainnet', coin, { txid: 'signed-a' })).resolves.toBeTruthy();
        await expect(after.claim('bitcoin-mainnet', coin, { txid: 'signed-b' }))
            .rejects.toMatchObject({ name: 'InputsAlreadySpentError' });
    });

    it('keeps a claim made while the stored claims are still loading', async () => {
        let finishLoad;
        const store = {
            load: () => new Promise((resolve) => { finishLoad = resolve; }),
            save: async () => {},
        };
        const ledger = createOwnSpendLedger({ store });
        const first = ledger.claim('bitcoin-mainnet', coin);
        const second = ledger.claim('bitcoin-mainnet', coin);
        await vi.waitFor(() => expect(finishLoad).toBeTypeOf('function'));
        finishLoad([]);

        await expect(first).resolves.toBeTruthy();
        await expect(second).rejects.toMatchObject({ name: 'InputsAlreadySpentError' });
    });
});
