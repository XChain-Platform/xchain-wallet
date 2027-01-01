// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// The approval window of a website request shows the network fee of the
// transaction it is about, and an approval signs that transaction.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';

// jsdom brings its own typed arrays, which the SDK's byte checks refuse.
vi.hoisted(() => { globalThis.Uint8Array = Object.getPrototypeOf(Buffer); });

import { createInAppApprovals } from '../../../packages/core/src/site_request/inAppApprovals.js';
import { ApprovalBroker } from '../../../packages/extension/src/background/approvalBroker.js';
import { SITE_BUILD_TIMEOUT_MS } from '../../../packages/extension/src/bridge/siteBuild.js';
import { isMessageAllowedFromSender } from '../../../packages/extension/src/bridge/publicSurface.js';
import { advance, bitcoin, CHAIN, offline, ONE, payee, siteSendWorld, TWO } from '../../helpers/siteSendWorld.jsx';

const ABOVE = "This network fee is more than 5 times the wallet's own rate for a fast transaction. Check it before you approve.";
const CHANGED = 'Transaction details changed. Review the updated details, then approve again.';
const UNKNOWN = "The wallet couldn't verify this transaction's network fee.";
const SLOW = 'The transaction service did not answer in time, but nothing was signed or sent, and nothing was spent. Try again in a moment.';
const PAID_BEFORE = 'The same payment already went out or is about to. To pay it a second time, approve twice.';
const FIRST = { txid: 'aa'.repeat(32), vout: 0, value: 100_000_000 };
const SECOND = { ...FIRST, txid: 'bb'.repeat(32) };

let w;
beforeEach(async () => {
    offline();
    w = await siteSendWorld();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
const feeRow = (view) => view.screen.getByTestId('confirm-fee-network').textContent;
const feeOf = (index) => FIRST.value - w.sent[index].change.value - 1_000_000;
const again = (view) => view.screen.queryByTestId('approval-review-again')?.textContent;
const paidBefore = (view) => view.screen.queryByTestId('approval-paid-before')?.textContent;
/** A world on another chain than the one every test starts with. */
async function worldOn(chain) {
    vi.useRealTimers();
    w = await siteSendWorld(chain);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
}
/**
 * An encoder that puts the action into a script of its first transaction and has the
 * second one open it. `back` returns to the wallet; `extra` coins join the second.
 */
function twoSteps(back, extra = []) {
    const { script, opcodes, payments, address, crypto, Psbt, Transaction } = bitcoin;
    const { network } = w;
    const own = address.toOutputScript(w.own, network);
    const sent = [];
    const carrier = (action) => {
        const { publicKey } = w.ownRecord;
        return script.compile([
            script.compile([Buffer.from(action)]), opcodes.OP_DROP, opcodes.OP_DUP, opcodes.OP_HASH160,
            crypto.hash160(Buffer.from(publicKey, 'hex')), opcodes.OP_EQUALVERIFY, opcodes.OP_CHECKSIG,
        ]);
    };
    w.sdk.encoder.createTx = async ({ data }) => {
        const redeem = carrier(data);
        const psbt = new Psbt({ network });
        psbt.addInput({ hash: FIRST.txid, index: 0, witnessUtxo: { script: own, value: BigInt(FIRST.value) } });
        psbt.addOutput({ script: payments.p2sh({ redeem: { output: redeem, network }, network }).output, value: 9_000n });
        psbt.addOutput({ script: own, value: BigInt(FIRST.value) - 9_000n - w.fee });
        return { psbt: psbt.toHex(), encoding: 'P2SH', carrierScripts: [Buffer.from(redeem).toString('hex')] };
    };
    w.sdk.encoder.spendP2sh = async ({ data, p2shHash, p2shHex, customOutputs = [] }) => {
        const psbt = new Psbt({ network });
        psbt.addInput({ hash: p2shHash, index: 0, nonWitnessUtxo: Buffer.from(p2shHex, 'hex'), redeemScript: carrier(data) });
        for (const coin of extra) psbt.addInput({ ...coin, witnessUtxo: { script: own, value: 50_000n } });
        psbt.addOutput({ script: script.compile([opcodes.OP_RETURN, Buffer.from('XCHNP2SH')]), value: 0n });
        for (const out of customOutputs) psbt.addOutput({ address: out.address, value: BigInt(out.value) });
        if (back) psbt.addOutput({ script: own, value: BigInt(back) });
        return { psbt: psbt.toHex() };
    };
    w.sdk.encoder.broadcastTx = async (txHex) => {
        sent.push(Transaction.fromHex(txHex));
        return { txid: sent.at(-1).getId() };
    };
    return sent;
}
/** The fee of everything that went out is the one its window showed when Approve was pressed. */
async function approveShown(view) {
    const shown = feeRow(view);
    const before = w.sent.length;
    await view.approve();
    for (let i = before; i < w.sent.length; i += 1) {
        expect(shown).toContain(`${(feeOf(i) / 1e8).toFixed(8).replace(/0+$/, '')} BTC`);
    }
}

describe('the network fee of a website request', () => {
    it('is shown in coin, and the transaction it belongs to is the one that goes out', async () => {
        w.fee = 2_345n;
        const reply = await w.request();
        const view = await w.show();
        expect(feeRow(view)).toContain('0.00002345 BTC');
        expect(view.text()).not.toContain(ABOVE);
        // What the next build would cost does not matter any more.
        w.fee = 90_000n;
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(feeOf(0)).toBe(2_345);
        expect(w.builds).toHaveLength(1);
    });

    it.each([
        ['bitcoin', 'BTC', 2_345n], ['litecoin', 'LTC', 2_345n], ['dogecoin', 'DOGE', 2_345_000n],
    ])('is the one a plain %s payment pays, whatever the protocol fee service answers', async (coin, ticker, fee) => {
        for (const quote of [
            { supported: true, valid: false, error: 'invalid: TICK (unknown)' },
            { supported: true, valid: true, feeDestination: 'x', requiredFeeSats: 50_000, requiredFeeSatsExact: '50000' },
            { supported: true, valid: true, requiredFeeSats: 0, requiredFeeSatsExact: '0' },
        ]) {
            cleanup();
            await worldOn(`${coin}-regtest`);
            w.sdk.quoteNativeFee = async () => quote;
            w.fee = fee;
            const reply = await w.request();
            const view = await w.show();
            expect(feeRow(view)).toContain(`${(Number(fee) / 1e8).toFixed(8).replace(/0+$/, '')} ${ticker}`);
            await view.approve();
            expect(reply.answer).toMatchObject({ ok: true });
            expect(feeOf(0)).toBe(Number(fee));
            expect(w.builds).toHaveLength(1);
        }
    });

    it('does not wait for a balance list that never comes', async () => {
        w.sdk.getBalances = w.sdk.getAddress = () => new Promise(() => {});
        await w.request();
        const view = await w.show();
        expect(view.text()).toContain('Network fee0.00001 BTC');
        expect(view.text()).not.toContain('Not known yet');
    });

    it('stands beside a warning when it is far above the wallet\'s rate, and can still be approved', async () => {
        w.fee = 200_000n;
        const reply = await w.request();
        const view = await w.show();
        expect(feeRow(view)).toContain('0.002 BTC');
        expect(view.text()).toContain(ABOVE);
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(feeOf(0)).toBe(200_000);
    });

    it('is not known while the encoder is silent, then says so, and nothing is signed until it is shown', async () => {
        const { createTx } = w.sdk.encoder;
        w.sdk.encoder.createTx = () => new Promise(() => {});
        const reply = await w.request();
        const view = await w.show();
        expect(feeRow(view)).toContain('Not known yet');
        await advance(SITE_BUILD_TIMEOUT_MS);
        expect(feeRow(view)).toContain("Couldn't be worked out");
        expect(again(view)).toBe(SLOW);
        await view.approve();
        await advance(SITE_BUILD_TIMEOUT_MS);
        expect(again(view)).toBe(SLOW);
        expect(w.sent).toHaveLength(0);
        expect(reply.answer).toBeUndefined();
        expect(view.password()).toBe('');
        w.sdk.encoder.createTx = createTx;
        await view.approve();
        expect(w.sent).toHaveLength(0);
        expect(again(view)).toBe(CHANGED);
        await approveShown(view);
        expect(reply.answer).toMatchObject({ ok: true });
    });

    it('is asked for again by an approval that had none, and that approval signs nothing', async () => {
        const { createTx } = w.sdk.encoder;
        w.sdk.encoder.createTx = async () => { throw new Error('offline'); };
        const reply = await w.request();
        const view = await w.show();
        w.sdk.encoder.createTx = createTx;
        await view.approve();
        expect(w.sent).toHaveLength(0);
        expect(reply.answer).toBeUndefined();
        expect(again(view)).toBe(CHANGED);
        expect(feeRow(view)).toContain('0.00001 BTC');
        expect(view.password()).toBe('');
        await approveShown(view);
        expect(reply.answer).toMatchObject({ ok: true });
        expect(w.sent).toHaveLength(1);
    });

    it('needs an approval of its own when Approve is pressed while it loads', async () => {
        const { createTx } = w.sdk.encoder;
        let go;
        const held = new Promise((resolve) => { go = resolve; });
        w.sdk.encoder.createTx = async (options) => { await held; return createTx(options); };
        const reply = await w.request();
        const view = await w.show();
        await view.approve();
        expect(view.screen.getByTestId('confirm-blocked')).toHaveTextContent('Wait for the network check to finish, then approve.');
        expect(view.password()).toBe('');
        w.fee = 3_000n;
        go();
        await advance(2_000);
        expect(feeRow(view)).toContain('0.00003 BTC');
        view.press();
        await advance(2_000);
        expect(w.sent).toHaveLength(0);
        expect(reply.answer).toBeUndefined();
        await approveShown(view);
        expect(reply.answer).toMatchObject({ ok: true });
        expect(feeOf(0)).toBe(3_000);
    });

    it('says so at once when the encoder refuses', async () => {
        w.sdk.encoder.createTx = async () => { throw new Error('offline'); };
        await w.request();
        expect(feeRow(await w.show())).toContain("Couldn't be worked out");
    });

    it('keeps no coin from other sends while the window is open', async () => {
        await w.request();
        await w.show();
        expect(w.released).toEqual(['r1']);
        const other = await w.request(payee(4), TWO);
        const view = await w.show();
        expect(feeRow(view)).toContain('0.00001 BTC');
        await view.approve();
        expect(other.answer).toMatchObject({ ok: true });
    });
});

describe('a website payment that cannot be built', () => {
    const fails = (message, fields = {}) => {
        w.sdk.encoder.createTx = async () => {
            throw Object.assign(new Error(message), { name: 'SDKEncoderError', code: 'ENCODER_RPC_ERROR', ...fields });
        };
    };

    it.each([
        ['too few coins', 'Encoder RPC error: insufficient funds: selected inputs total 2000 but 1001000 is required (outputs 1000000 + fee 1000)',
            'Not enough BTC: this payment needs 0.01001 BTC including a 0.00001 BTC network fee, and the address holds 0.00002 BTC; it is short by 0.00999 BTC;'],
        ['an address without coins', 'Encoder RPC error: no UTXOs were provided and no UTXOs found on the blockchain', 'add BTC to this address and try again.'],
        ['a fee below the minimum', 'Encoder RPC error: fee 83 is below the node relay minimum 165 base units for a ~165-byte transaction',
            'This fee is below the network minimum of 0.00000165 BTC; raise the fee and try again.'],
        ['a plain error about funds', 'Insufficient funds', "You don't have enough funds for this transaction.", { name: 'Error', code: undefined }],
        ['a sentence of the wallet itself', 'Queued transactions could not be checked. Try again.',
            'Queued transactions could not be checked. Try again.', { name: 'QueuedSendCheckFailedError', code: undefined }],
        ['an error with no words for a person', "Cannot read properties of undefined (reading 'x')", UNKNOWN, { name: 'TypeError', code: undefined }],
        ['a service that is away', 'Encoder request failed: connect ECONNREFUSED', 'The wallet could not reach the transaction service', { code: 'ENCODER_NETWORK' }],
    ])('%s: the window says why, on every try', async (_label, message, said, fields) => {
        fails(message, fields);
        const reply = await w.request();
        const view = await w.show();
        expect(feeRow(view)).toContain("Couldn't be worked out");
        expect(again(view)).toContain(said);
        await view.approve();
        expect(again(view)).toContain(said);
        expect(reply.answer).toBeUndefined();
        expect(w.sent).toHaveLength(0);
    });

    it('goes on with the next build once the reason is gone', async () => {
        const { createTx } = w.sdk.encoder;
        fails('Encoder RPC error: insufficient funds: selected inputs total 2000 but 1001000 is required (outputs 1000000 + fee 1000)');
        const reply = await w.request();
        const view = await w.show();
        w.sdk.encoder.createTx = createTx;
        await view.approve();
        expect(again(view)).toBe(CHANGED);
        await approveShown(view);
        expect(reply.answer).toMatchObject({ ok: true });
    });

    it('shows what a server wrote as short plain text', async () => {
        fails(`Encoder RPC error: <img src=x onerror=alert(1)><b>sent</b>\n\u202Eplease\u200B ${'very '.repeat(1_000)}long`);
        await w.request();
        const view = await w.show();
        const notice = view.screen.getByTestId('approval-review-again');
        expect(notice.textContent).toContain('<img src=x onerror=alert(1)><b>sent</b> \u2426please very');
        expect(notice.querySelector('img, b')).toBeNull();
        expect(notice.textContent.length).toBeLessThanOrEqual(300);
    });

    it.each([
        ['presses Reject', async (view) => { fireEvent.click(view.screen.getByTestId('confirm-reject')); }],
        ['closes the window', async (view) => { w.closedByPerson(view.entry.windowId); }],
    ])('answers the website at once when the person %s', async (_label, leave) => {
        for (const silent of [false, true]) {
            if (silent) w.sdk.encoder.createTx = () => new Promise(() => {});
            else fails('Encoder RPC error: insufficient funds: selected inputs total 2000 but 1001000 is required (outputs 1000000 + fee 1000)');
            const reply = await w.request();
            const view = await w.show();
            expect(reply.answer).toBeUndefined();
            await leave(view);
            await advance();
            expect(reply.answer).toMatchObject({ ok: false, error: { name: 'UserRejectedError', code: 'USER_REJECTED' } });
            cleanup();
        }
    });
});

describe('the transaction behind a website action', () => {
    it.each([
        ['SEND', { TICK: 'JDOG', AMOUNT: '2', DESTINATION: payee(3), MEMO: 'hi' }],
        ['SWEEP', { toAddress: payee(3) }],
        ['MINT', { TICK: 'JDOG', AMOUNT: '1' }],
    ])('%s: carries the approved action, and is not offered when the encoder wrote another', async (action, params) => {
        const asked = vi.spyOn(w.sdk.encoder, 'createTx');
        const asks = await w.ask(action, { ...(action === 'SWEEP' ? { fromAddress: w.own } : {}), ...params });
        expect(asks.answer).toBeUndefined();
        const entry = w.windows.at(-1);
        const view = await w.show();
        expect(asked.mock.calls[0][0]).toMatchObject({
            data: w.broker.fetch(entry.id).payload.payload.actionString, sourceAddress: w.own, change: w.own,
        });
        expect(feeRow(view)).toContain("Couldn't be worked out");
        expect(w.released).toEqual(['r1']);
    });
});

describe('two windows over the same coin', () => {
    it('sends one and makes the other wait for the change', async () => {
        const first = await w.request(payee(3), ONE);
        const one = await w.show();
        const second = await w.request(payee(4), TWO);
        const two = await w.show();
        await one.approve();
        expect(first.answer).toMatchObject({ ok: true });
        await two.approve();
        expect(w.sent).toHaveLength(1);
        expect(two.waiting()).toBe(true);
        w.listChange();
        await advance(10_000);
        expect(feeRow(two)).toContain('0.00001 BTC');
        await two.approve();
        expect(second.answer).toMatchObject({ ok: true });
        expect(w.sent[1].spends).toBe(w.sent[0].txid);
    });

    it('shows the second one again on a free coin, and sends it after another approval', async () => {
        w.listed = [FIRST, SECOND];
        await w.request(payee(3), ONE);
        const one = await w.show();
        const second = await w.request(payee(4), TWO);
        const two = await w.show();
        await one.approve();
        w.listed = [SECOND];
        w.fee = 7_000n;
        await two.approve();
        expect(w.sent).toHaveLength(1);
        expect(second.answer).toBeUndefined();
        expect(again(two)).toBe(CHANGED);
        expect(feeRow(two)).toContain('0.00007 BTC');
        expect(two.password()).toBe('');
        expect(two.screen.getByTestId('confirm-reject')).toHaveFocus();
        two.press();
        await advance(2_000);
        expect(w.sent).toHaveLength(1);
        await approveShown(two);
        expect(second.answer).toMatchObject({ ok: true });
        expect(feeOf(1)).toBe(7_000);
        expect(w.sent.map((sent) => sent.spends)).toEqual([FIRST.txid, SECOND.txid]);
    });

    it('sends once when Approve is pressed twice', async () => {
        await w.request();
        const view = await w.show();
        view.type();
        view.press();
        view.press();
        await advance(2_000);
        expect(w.sent).toHaveLength(1);
    });
});

describe('a website that asks for the same payment again', () => {
    /** The first payment reaches the network, but its answer never comes back. */
    async function answerLost() {
        w.listed = [FIRST, { ...SECOND, value: 50_000_000 }];
        const { broadcastTx } = w.sdk.encoder;
        w.sdk.encoder.broadcastTx = async (txHex) => {
            await broadcastTx(txHex);
            w.sdk.encoder.broadcastTx = broadcastTx;
            throw new Error('socket hang up');
        };
        const reply = await w.request();
        await (await w.show()).approve();
        await advance(4_000);
        expect(w.sent).toHaveLength(1);
        return reply;
    }

    it('after a lost answer: the window says it went out, and one approval sends nothing', async () => {
        expect((await answerLost()).answer).toBeDefined();
        const reply = await w.request();
        const view = await w.show();
        expect(paidBefore(view)).toBe(PAID_BEFORE);
        await view.approve();
        await advance(3_000);
        expect(new Set(w.sent.map((sent) => sent.txid)).size).toBe(1);
        expect(reply.answer).toBeUndefined();
        expect(paidBefore(view)).toBe(PAID_BEFORE);
        expect(again(view)).toBeUndefined();
        expect(view.password()).toBe('');
        expect(view.screen.getByTestId('confirm-reject')).toHaveFocus();
        view.press();
        await advance(2_000);
        expect(new Set(w.sent.map((sent) => sent.txid)).size).toBe(1);
        // The second approval was given under that line.
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(new Set(w.sent.map((sent) => sent.spends))).toEqual(new Set([FIRST.txid, SECOND.txid]));
    });

    it('still says so after a restart, and from another website', async () => {
        await answerLost();
        w.startBackground();
        await w.request(payee(3), TWO);
        const view = await w.show();
        await view.approve();
        await advance(3_000);
        expect(paidBefore(view)).toBe(PAID_BEFORE);
        expect(new Set(w.sent.map((sent) => sent.spends))).toEqual(new Set([FIRST.txid]));
    });

    it('with both windows open: the one approved later sends nothing at first', async () => {
        w.listed = [FIRST, SECOND];
        await w.request();
        const one = await w.show();
        const second = await w.request();
        const two = await w.show();
        expect(paidBefore(two)).toBeUndefined();
        await one.approve();
        w.listed = [SECOND];
        await two.approve();
        expect(w.sent).toHaveLength(1);
        expect(second.answer).toBeUndefined();
        expect(paidBefore(two)).toBe(PAID_BEFORE);
        await approveShown(two);
        expect(second.answer).toMatchObject({ ok: true });
        expect(w.sent.map((sent) => sent.spends)).toEqual([FIRST.txid, SECOND.txid]);
    });

    it.each([
        ['MINT', { TICK: 'JDOG', AMOUNT: '1' }],
        ['SEND', { TICK: 'JDOG', AMOUNT: '2', DESTINATION: payee(3), MEMO: 'invoice 7' }],
        ['SWEEP', { toAddress: payee(3) }],
    ])('%s: the stored one is known again, in both forms of the request', async (action, params) => {
        const sent = twoSteps(0);
        w.listed = [FIRST, SECOND];
        const asked = { ...(action === 'SWEEP' ? { fromAddress: w.own } : {}), ...params };
        const first = await w.ask(action, asked);
        await (await w.show()).approve();
        expect(first.answer).toMatchObject({ ok: true });
        await w.ask(action, asked);
        const view = await w.show();
        await view.approve();
        expect(paidBefore(view)).toBe(PAID_BEFORE);
        expect(sent).toHaveLength(2);
    });

    it('a payment to somebody else, or one that was never signed, takes one approval', async () => {
        const first = await w.request();
        const wrong = await w.show();
        fireEvent.change(document.querySelector('input[type=password]'), { target: { value: 'not the password' } });
        wrong.press();
        await advance(2_000);
        expect(first.answer).toMatchObject({ ok: false });
        expect(await w.vault.pendingTxs.list()).toHaveLength(1);
        for (const [to, coin] of [[payee(3), FIRST], [payee(4), SECOND]]) {
            w.listed = [coin];
            const reply = await w.request(to);
            const view = await w.show();
            expect(paidBefore(view)).toBeUndefined();
            await view.approve();
            expect(reply.answer).toMatchObject({ ok: true });
        }
        expect(w.sent).toHaveLength(2);
    });
});

describe('every way a website asks for an action', () => {
    it('a list of actions shows each fee in a window of its own, and signs each as shown', async () => {
        w.listed = [FIRST, SECOND];
        const action = (to) => ({
            chainId: CHAIN, from: w.own, action: 'SEND', params: { TICK: 'BTC', AMOUNT: '0.01', DESTINATION: to },
        });
        const reply = await w.page('bridge.parallel', { actions: [action(payee(3)), action(payee(4))] });
        const one = await w.show();
        w.fee = 4_000n;
        await approveShown(one);
        expect(feeOf(0)).toBe(1_000);
        w.listed = [SECOND];
        const two = await w.show();
        expect(two.entry).not.toBe(one.entry);
        expect(feeRow(two)).toContain('0.00004 BTC');
        w.fee = 9_000n;
        await approveShown(two);
        expect(feeOf(1)).toBe(4_000);
        expect(reply.answer.result.map((entry) => entry.ok)).toEqual([true, true]);
    });

    it.each([[0, 'all of it'], [2_000, 'what the second gives back']])('an action in two transactions shows the fee of both (%i sats back)', async (back) => {
        const sent = twoSteps(back);
        const reply = await w.ask('MINT', { TICK: 'JDOG', AMOUNT: '1' });
        const view = await w.show();
        // 1,000 for the first and the 9,000 it hands to the second.
        expect(feeRow(view)).toContain('0.0001 BTC');
        w.fee = 50_000n;
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(sent).toHaveLength(2);
        const paid = (tx, value) => value - tx.outs.reduce((sum, out) => sum + Number(out.value), 0);
        const first = paid(sent[0], FIRST.value);
        expect(first).toBe(1_000);
        expect(first + paid(sent[1], 9_000)).toBe(10_000 - back);
    });

    it('an action in two transactions sends neither when the second takes more than was shown', async () => {
        const sent = twoSteps(0, [{ hash: 'cc'.repeat(32), index: 0 }]);
        const reply = await w.ask('MINT', { TICK: 'JDOG', AMOUNT: '1' });
        await (await w.show()).approve();
        expect(reply.answer).toMatchObject({ ok: false });
        expect(reply.answer.error.message).toContain('spends coin from outside the commit');
        expect(sent).toHaveLength(0);
    });

    it('a protocol fee paid in coin is the one shown, and another one is shown before it is approved', async () => {
        await worldOn('litecoin-regtest');
        const sent = twoSteps(0);
        const prices = [6_000, 7_000];
        const asked = vi.fn(() => prices.shift() ?? 7_000);
        w.sdk.quoteNativeFee = async () => {
            const sats = asked();
            return { supported: true, valid: true, feeDestination: 'mfeesJdVLx23zhtsCveA8EEfmHX7qSV2Ls', requiredFeeSats: sats, requiredFeeSatsExact: String(sats) };
        };
        const reply = await w.ask('MINT', { TICK: 'JDOG', AMOUNT: '1' });
        const view = await w.show();
        await view.approve();
        expect(sent).toHaveLength(0);
        expect(reply.answer).toBeUndefined();
        expect(again(view)).toBe(CHANGED);
        expect(view.text()).toContain('0.00007 LTC');
        // 1,000 for the first and 2,000 left for the second once it has paid the protocol fee.
        expect(feeRow(view)).toContain('0.00003 LTC');
        await view.approve();
        expect(reply.answer).toMatchObject({ ok: true });
        expect(sent).toHaveLength(2);
        expect(sent[1].outs.map((out) => Number(out.value))).toEqual([0, 7_000]);
    });

    it('no shell has a window for a whole list, and every one can show a fee', () => {
        for (const approvals of [createInAppApprovals(), new ApprovalBroker({ windows: {}, tabs: {}, action: {} })]) {
            expect(approvals.parallel).toBeUndefined();
            expect([typeof approvals.fetch, typeof approvals.resolve]).toEqual(['function', 'function']);
        }
    });

    it('an approval that names no shown fee, or another one, is not taken', async () => {
        const reply = await w.request();
        await w.show();
        const { id } = w.windows.at(-1);
        const result = { approved: true, walletId: w.walletId, password: 'site-change-password' };
        for (const fee of [{}, { shownNetworkFeeSats: '999' }, { shownNetworkFeeSats: '1000', approvedNativeFeeSats: '5' }]) {
            expect(await w.call('approval.resolve', { id, result: { ...result, ...fee } }))
                .toMatchObject({ ok: false, error: { name: 'RequestChangedError' } });
        }
        expect(reply.answer).toBeUndefined();
        await w.broker.resolve(id, result);
        await advance(1_000);
        expect(reply.answer).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
        expect(w.sent).toHaveLength(0);
    });
});

describe('who may ask for it', () => {
    it('answers the wallet\'s own window only, and nothing for a request that is gone', async () => {
        const page = { origin: ONE, url: `${ONE}/` };
        expect(isMessageAllowedFromSender('approval.networkFee', page, 'wallet-id')).toBe(false);
        await w.request();
        const { id } = w.windows.at(-1);
        w.startBackground();
        for (const request of [{ id }, { id: 7 }, {}]) {
            expect(await w.call('approval.networkFee', request)).toEqual({ ok: true, result: { feeSats: null, farAboveRate: false, paidBefore: null } });
        }
    });

    it('warns about a finished transaction a website wants signed', async () => {
        for (const [fee, farAboveRate] of [[1_000n, false], [5_000_000n, true]]) {
            w.fee = fee;
            const { psbt } = await w.sdk.encoder.createTx({ customOutputs: [{ address: payee(3), value: 1_000_000 }] });
            void w.broker.signPsbt({ origin: ONE, kind: 'signPsbt', chainId: CHAIN, payload: { psbtHex: psbt } });
            await advance();
            expect((await w.call('approval.networkFee', { id: w.windows.at(-1).id })).result.farAboveRate).toBe(farAboveRate);
        }
    });
});
