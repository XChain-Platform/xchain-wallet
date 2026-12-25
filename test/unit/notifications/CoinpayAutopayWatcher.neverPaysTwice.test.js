// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// An automatic payment that was mined but got no answer, with the match still
// open because the indexer is behind. The watcher, the payment flow and the
// queue are the real ones over one shared vault; only the network is faked.
// Every built transaction is a new payment, so the build count is the verdict.

import { describe, it, expect, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { CoinpayAutopayWatcher } from '../../../packages/core/src/notifications/CoinpayAutopayWatcher.js';
import { coinpayAction } from '../../../packages/core/src/flows/coinpayAction.js';
import { dismissFailedPendingTx, livePendingTxs } from '../../../packages/core/src/flows/pendingTxFeed.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const CHAIN = 'bitcoin-testnet';
const PAYER = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';
const PAYEE = 'n2eMqTT929pb1RDNuqEnxdaLau1rxy3efi';
const ACTION_STRING = 'COINPAY|0|900';
const DEADLINE = Math.floor(Date.now() / 1000) + 7000;

const OBLIGATION = {
    action_index: '900', payer_address: PAYER, payee_address: PAYEE, coin: 'BTC',
    coin_amount: '0.005', expiration: DEADLINE, block_index: 100, coinpay_status: 'pending_coinpay',
};
const MATCH = {
    action_index: '900', give_action_index: '600', get_action_index: '500',
    give_amount: '0.005', get_amount: '100', settlement_type: 'coinpay', status: 'pending_coinpay',
};
const CONSENT = {
    schemaVersion: 1, id: `${CHAIN}::aa`, walletId: 'w1', chainId: CHAIN, sourceAddress: PAYER,
    txid: 'aa', orderActionIndex: '500', giveCoinAmount: '0.05', getTick: 'PEPE', getAmount: '1000',
    autopay: true, payments: [], createdAt: new Date(0).toISOString(),
};
// Each payment spends its own coin, as a build over the coins still free does.
const PAYMENTS = [1, 2, 3].map((n) => signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: `000${n}`.repeat(16) }],
}));
const TXIDS = PAYMENTS.map((tx) => rawTxid(tx.txHex));

const descriptor = { id: CHAIN, coin: 'bitcoin', networkKind: 'testnet' };
const chainRegistry = { get: () => descriptor, list: () => [descriptor], chainIdFor: () => CHAIN };

const timedOut = () => Object.assign(new Error('Encoder request timed out'), {
    name: 'SDKEncoderError', code: 'ENCODER_TIMEOUT', details: { method: 'broadcast_tx', timeout: 10_000 },
});
const missingInputs = () => {
    const context = { reason: 'NODE_REJECTED', node_code: -25 };
    return Object.assign(new Error('Encoder RPC error: bad-txns-inputs-missingorspent'), {
        name: 'SDKEncoderError',
        code: 'ENCODER_RPC_ERROR',
        details: { method: 'broadcast_tx', rpcError: { code: -32010, message: 'bad-txns-inputs-missingorspent', data: context }, context },
    });
};

function collection(rows = []) {
    const copy = (v) => JSON.parse(JSON.stringify(v));
    const m = new Map(rows.map((r) => [r.id, copy(r)]));
    return {
        get: async (id) => (m.has(id) ? copy(m.get(id)) : null),
        put: async (r) => { m.set(r.id, copy(r)); },
        update: async (id, decide) => {
            const next = decide(m.has(id) ? copy(m.get(id)) : null);
            if (next == null) return false;
            m.set(id, copy(next));
            return true;
        },
        list: async () => [...m.values()].map(copy),
        delete: async (id) => m.delete(id),
        findBy: async (k, v) => [...m.values()].filter((r) => r[k] === v).map(copy),
    };
}

/** One wallet on disk and one network. `start` and `openQueue` are what a restart rebuilds. */
function world({ answers = [timedOut], found = () => false, signs = () => true } = {}) {
    const vault = {
        pendingTxs: collection(),
        autopayOrders: collection([CONSENT]),
        autopayLeases: collection(),
        addresses: collection([{
            id: 'addr-1', chain: 'bitcoin', network: 'testnet', address: PAYER, source: 'hd',
            accountId: 'acct-w1', publicKey: '02'.padEnd(66, 'a'), derivationPath: "m/44'/1'/0'/0/0",
        }]),
        accounts: collection([{ id: 'acct-w1', walletId: 'w1' }]),
        wallets: collection([{ id: 'w1', importedKeys: [] }]),
        settings: { get: async () => ({}), put: async () => {} },
    };
    const built = [];
    const sent = [];
    const tracker = trackerFor(PAYMENTS.flatMap((tx) => tx.prevouts), networks.testnet);
    const out = (address, value) => ({ address, scriptPubKeyHex: '0014bb', scriptType: 'p2wpkh', value });
    const sdk = {
        config: { network: 'testnet' },
        explorer: { coin: 'TBTC' },
        getStatus: async () => ({ last_block: { TBTC: 101 } }),
        getCoinpayObligations: async () => ({ data: [OBLIGATION] }),
        getOrderMatches: async () => ({ data: [MATCH] }),
        getTransaction: async () => null,
        getUnconfirmed: async () => [],
        onCoinpayRequired: () => () => {},
        actions: { createAction: () => ({ actionString: ACTION_STRING, action: 'COINPAY', version: 0 }) },
        encoder: {
            createTx: async () => { built.push(built.length); return { psbt: `PSBT${built.length - 1}`, encoding: 'OP_RETURN' }; },
            broadcastTx: async (txHex) => {
                sent.push(TXIDS[PAYMENTS.findIndex((tx) => tx.txHex === txHex)]);
                const answer = answers[sent.length - 1];
                if (answer) throw answer();
                return { txid: sent.at(-1) };
            },
            getUTXOs: tracker.getUTXOs,
            getTxBlock: async (txid) => (found(txid) ? { block_height: 102 } : null),
        },
        wallet: {
            getBitcoinNetwork: () => networks.testnet,
            decomposePsbt: () => ({
                inputs: [{}],
                outputs: [
                    out(PAYEE, '500000'),
                    { address: null, scriptPubKeyHex: '6a0e434f494e504159', scriptType: 'unknown', value: 0 },
                    out(PAYER, 90_000),
                ],
            }),
        },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString: ACTION_STRING, pushes: ['action'] }),
            rawDataMatches: () => true,
        },
    };
    const sdkRegistry = { get: () => sdk, for: () => sdk };
    const signer = {
        kind: 'software',
        signPsbt: async ({ psbtHex }) => {
            const n = Number(psbtHex.slice(4));
            if (!signs(n + 1)) throw new Error('signer unavailable');
            return { txHex: PAYMENTS[n].txHex, txid: TXIDS[n], signedPsbtHex: '' };
        },
    };
    let blob = {};
    return {
        vault,
        built,
        sent,
        notices: [],
        alerts: [],
        start(now) {
            const watcher = new CoinpayAutopayWatcher({
                vault,
                sdkRegistry,
                chainRegistry,
                getSigner: () => signer,
                getSettings: async () => ({ notifications: { incomingReceipts: true } }),
                notify: async (n) => { this.notices.push(n); },
                recordAlert: async (alert) => { this.alerts.push(alert); },
                shellKind: 'web',
                instanceId: 'shell-1',
                now,
                logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
            });
            return watcher;
        },
        payByHand() {
            return coinpayAction({
                vault, walletId: 'w1', signer, chainRegistry, sdkRegistry, chainId: CHAIN,
                from: { address: PAYER, publicKey: '02'.padEnd(66, 'a'), derivationPath: "m/44'/1'/0'/0/0" },
                orderMatchActionIndex: '900', payeeAddress: PAYEE, coinAmount: '500000',
            });
        },
        async openQueue() {
            const host = createBackgroundHost({
                vault,
                chainRegistry,
                sdkRegistry,
                signerPool: { get: () => null, has: () => false },
                approvals: { request: async () => ({ approved: true }) },
                bridgeEvents: { emit() {} },
                getDiagnosticContext: () => ({}),
                broadcastQueueStorage: {
                    load: async () => structuredClone(blob),
                    save: async (next) => { blob = structuredClone(next); },
                    clear: async () => {},
                },
                signThrottleStorage: null,
                logConsoleStorage: null,
            });
            const call = (type, request) => host.handle({ type, request: { walletId: 'w1', ...request } });
            return { call, list: async () => (await call('broadcast.queue.list')).result };
        },
        async sendNow() {
            const queue = await this.openQueue();
            const [entry] = await queue.list();
            expect(entry, 'the unanswered payment is offered in the queue').toBeTruthy();
            return queue.call('broadcast.queue.broadcast', { id: entry.id });
        },
        record: async () => (await vault.pendingTxs.list())[0],
    };
}

const onlyOnePayment = (w) => {
    expect(w.built, 'transactions built').toHaveLength(1);
    expect(new Set(w.sent)).toEqual(new Set([TXIDS[0]]));
};

describe('an automatic payment that was mined but got no answer', () => {
    it('is not paid again on the next turns of the same watcher', async () => {
        const w = world();
        const watcher = w.start();
        await watcher.pollOnce();
        expect(await w.record()).toMatchObject({ status: 'queued', txid: TXIDS[0] });

        await watcher.pollOnce();
        await watcher.pollOnce();

        onlyOnePayment(w);
        expect(w.sent).toHaveLength(1);
    });

    it('is not paid again after a restart', async () => {
        const w = world();
        await w.start().pollOnce();

        await w.start().pollOnce();

        onlyOnePayment(w);
        expect(w.sent).toHaveLength(1);
    });

    it('is not paid again after a retry that finds it, a restart and a match still open', async () => {
        const w = world({ answers: [timedOut, missingInputs], found: (txid) => txid === TXIDS[0] && w.sent.length > 1 });
        await w.start().pollOnce();
        await w.sendNow();

        await w.start().pollOnce();

        onlyOnePayment(w);
        expect((await w.record()).status).toBe('broadcast');
    });

    it('is not paid again after a retry that finds nothing, a restart and a match still open', async () => {
        const w = world({ answers: [timedOut, missingInputs] });
        await w.start().pollOnce();
        expect((await w.sendNow()).ok).toBe(false);

        await w.start().pollOnce();

        onlyOnePayment(w);
    });
});

describe('a payment whose record says failed', () => {
    it('is not paid again after a restart when its first send was refused for used-up coins', async () => {
        const w = world({ answers: [missingInputs] });
        await w.start().pollOnce();
        expect(await w.record()).toMatchObject({ status: 'failed', txid: TXIDS[0] });

        await w.start().pollOnce();

        onlyOnePayment(w);
    });

    it('is not paid by the running watcher when it was made by hand', async () => {
        const w = world({ answers: [missingInputs] });
        const watcher = w.start();
        await expect(w.payByHand()).rejects.toThrow();

        await watcher.pollOnce();

        onlyOnePayment(w);
    });

    it('is still paid when it failed before anything was signed', async () => {
        const w = world({ answers: [], signs: (attempt) => attempt > 1 });
        await w.start().pollOnce();
        expect(await w.record()).toMatchObject({ status: 'failed', txHex: null });

        await w.start().pollOnce();

        expect(w.built).toHaveLength(2);
        expect(w.sent).toEqual([TXIDS[1]]);
    });
});

describe('a list of saved payments that cannot be read', () => {
    it('is not taken as "nothing was paid" after a restart', async () => {
        const w = world();
        await w.start().pollOnce();
        const { list } = w.vault.pendingTxs;
        w.vault.pendingTxs.list = async () => { throw new Error('storage unavailable'); };

        const watcher = w.start();
        await watcher.pollOnce();
        onlyOnePayment(w);

        w.vault.pendingTxs.list = list;
        await watcher.pollOnce();
        onlyOnePayment(w);
    });

    it('delays a first payment only until it reads again', async () => {
        const w = world({ answers: [] });
        const { list } = w.vault.pendingTxs;
        w.vault.pendingTxs.list = async () => { throw new Error('storage unavailable'); };
        const watcher = w.start();
        await watcher.pollOnce();
        expect(w.built).toHaveLength(0);

        w.vault.pendingTxs.list = list;
        await watcher.pollOnce();
        onlyOnePayment(w);
    });
});

describe('a payment the person removed', () => {
    it('is not paid again after a restart when it was removed from the queue', async () => {
        const w = world();
        await w.start().pollOnce();
        const queue = await w.openQueue();
        const [entry] = await queue.list();
        expect((await queue.call('broadcast.queue.discard', { id: entry.id })).ok).toBe(true);
        expect(await queue.list()).toEqual([]);

        await w.start().pollOnce();

        onlyOnePayment(w);
        expect(await livePendingTxs({ vault: w.vault, chainRegistry, chainId: CHAIN })).toEqual([]);
        expect(await (await w.openQueue()).list()).toEqual([]);
    });

    it('is not paid again after a restart when its failed record was removed from history', async () => {
        const w = world({ answers: [missingInputs] });
        await w.start().pollOnce();
        const { id } = await w.record();
        expect(await dismissFailedPendingTx({ vault: w.vault, pendingTxId: id })).toBe(true);

        await w.start().pollOnce();

        onlyOnePayment(w);
        expect(await livePendingTxs({ vault: w.vault, chainRegistry, chainId: CHAIN })).toEqual([]);
    });
});

describe('what the notice says about an automatic payment that may have gone through', () => {
    const CHECK_FIRST = 'The network refused this transaction for good, so it was removed from the queue. '
        + 'Check your activity first: it may already have gone through.';

    it.each([
        ['was refused for used-up coins', missingInputs],
        ['was refused as a replacement with too low a fee', () => new Error('insufficient fee, rejecting replacement')],
        ['got no answer', timedOut],
    ])('says to check activity first when it %s', async (_name, answer) => {
        const w = world({ answers: [answer] });
        await w.start().pollOnce();

        expect(w.notices).toEqual([expect.objectContaining({ title: 'Auto pay failed', body: CHECK_FIRST })]);
        expect(w.alerts).toEqual([expect.objectContaining({
            title: 'Auto pay failed', message: expect.stringMatching(/^Check your activity first/),
        })]);
    });

    it('still says to pay before the deadline when nothing was signed', async () => {
        const w = world({ answers: [], signs: () => false });
        await w.start().pollOnce();

        expect(w.notices).toEqual([expect.objectContaining({
            body: expect.stringMatching(/^Could not pay 0\.005 BTC .*Open Payments due before the deadline\.$/),
        })]);
    });
});

describe('what the notice says when the deadline is near and the match is still open', () => {
    const nearDeadline = () => (DEADLINE - 29 * 60) * 1000;

    it.each([
        ['got no answer', timedOut],
        ['was refused for used-up coins', missingInputs],
        ['was accepted', null],
    ])('says to check activity first when a payment by hand was signed and %s', async (_name, answer) => {
        const w = world({ answers: [answer] });
        await w.payByHand().catch(() => {});

        await w.start(nearDeadline).pollOnce();

        onlyOnePayment(w);
        expect(w.notices).toEqual([expect.objectContaining({
            title: 'Payment needs attention',
            body: 'Check your activity first: it may already have gone through.',
        })]);
        expect(w.alerts).toEqual([expect.objectContaining({
            title: 'Payment needs attention', message: expect.stringMatching(/^Check your activity first/),
        })]);
    });

    it('still says to pay by hand when nothing was signed', async () => {
        const w = world();
        await w.start(nearDeadline).pollOnce();

        expect(w.built).toHaveLength(0);
        expect(w.notices).toEqual([expect.objectContaining({ body: expect.stringMatching(/^Pay 0\.005 BTC .*Auto pay is off/) })]);
        expect(w.alerts).toEqual([expect.objectContaining({ message: 'Auto pay is off, pay by hand' })]);
    });
});
