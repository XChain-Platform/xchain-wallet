// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Several transactions in a row from one address with a single coin. The coin
// list names the spent coin until the tracker reads the change, up to a minute.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendTokenMock } = vi.hoisted(() => ({ sendTokenMock: vi.fn() }));
vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, sendToken: sendTokenMock } };
});

import { createOwnSpendLedger } from '../../../packages/extension/src/background/ownSpends.js';
import {
    CHANGE, chainedSends as setup, OLD, OTHER, queuedSpendOf,
} from '../../helpers/chainedSends.js';

const NOT_READY = "Your last transaction was sent, but its change isn't ready to spend yet. Wait a minute and try again. Nothing was signed or sent.";
const HELD = 'Every coin at this address is held by another send. Wait for it to broadcast or discard it, then try again. Nothing was signed.';

// One build per form, each through the route its form uses.
const ACTIONS = {
    'send a token': { to: 'recipient', tick: 'JDOG', amount: '1' },
    'create a token': { action: 'ISSUE', params: { TICK: 'JDOG', MAX_SUPPLY: '1000' } },
    mint: { action: 'MINT', params: { TICK: 'JDOG', AMOUNT: '1' } },
    order: { action: 'ORDER', params: { GIVE_TICK: 'JDOG', GIVE_AMOUNT: '1', GET_TICK: 'PEPE', GET_AMOUNT: '1' } },
    dispenser: { action: 'DISPENSER', params: { GIVE_TICK: 'JDOG', GIVE_AMOUNT: '1', ESCROW_AMOUNT: '1', TRIGGER: '1' } },
    batch: { action: 'BATCH', params: { COMMANDS: ['MINT|0|JDOG|1', 'MINT|0|PEPE|1'] } },
};

beforeEach(() => {
    sendTokenMock.mockReset();
    sendTokenMock.mockResolvedValue({ txid: CHANGE.txid });
});

describe.each(['bitcoin', 'litecoin', 'dogecoin'])('the next transaction from a one-coin address on %s', (coin) => {
    it.each(Object.entries(ACTIONS))('%s: asks to wait for the change, builds nothing, then builds on it', async (_name, actionData) => {
        const w = setup(coin);
        expect(await w.first()).toMatchObject({ ok: true });

        const refused = await w.compose(actionData);
        expect(refused).toMatchObject({ ok: false, error: { name: 'CoinsHeldError', code: 'CHANGE_NOT_READY' } });
        expect(w.said(refused)).toBe(NOT_READY);
        expect(w.createTx).not.toHaveBeenCalled();

        w.tracker.rows = [CHANGE];
        expect(await w.compose(actionData)).toMatchObject({ ok: true });
        expect(w.createTx).toHaveBeenCalledTimes(1);
    });

    it('a ballot asks the same way', async () => {
        const w = setup(coin);
        await w.first();
        expect(await w.vote()).toMatchObject({ ok: false, error: { code: 'CHANGE_NOT_READY' } });
        expect(w.createTx).not.toHaveBeenCalled();
    });

    it('offers the balance behind the spent coin, and Max asks to wait', async () => {
        const w = setup(coin);
        await w.first();
        expect(await w.available()).toBe('120000000');
        expect(await w.max()).toMatchObject({ ok: true, result: { coinsHeld: true, changePending: true } });
    });
});

describe('two windows that both waited', () => {
    it('sends the change once: the second approval is refused before it signs', async () => {
        const w = setup('bitcoin');
        await w.first();
        w.tracker.rows = [CHANGE];
        const [one, two] = [await w.compose(ACTIONS.mint), await w.compose(ACTIONS.order)];
        sendTokenMock.mockClear();
        sendTokenMock.mockResolvedValueOnce({ txid: 'dd'.repeat(32) });
        const approve = (reply, to) => w.ask('action.send', { to, prebuiltPsbt: { psbtHex: reply.result.psbt } });
        const answers = await Promise.all([approve(one, 'one'), approve(two, 'two')]);
        expect(answers.map((answer) => answer.ok).sort()).toEqual([false, true]);
        expect(answers.find((answer) => !answer.ok).error.name).toBe('InputsAlreadySpentError');
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });
});

describe('a send that has not gone out', () => {
    // The next send signs, the node does not answer, and the signed bytes wait in the queue.
    const queueNext = (coin) => sendTokenMock.mockImplementationOnce(async (opts) => {
        await opts.onBroadcastFailure({ signedTxHex: queuedSpendOf(coin), txid: 'tx-q', chainId: 'bitcoin-regtest', signedAt: 1 });
        throw Object.assign(new Error('broadcast failed (phase1): ECONNREFUSED'), { name: 'BroadcastFailedTransientError' });
    });

    it('keeps the old sentence while it is still signing', async () => {
        const w = setup('bitcoin');
        let finish;
        sendTokenMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
        const first = w.first();
        await vi.waitFor(() => expect(sendTokenMock).toHaveBeenCalled());

        const refused = await w.compose(ACTIONS['create a token']);
        expect(refused.error.code).toBeUndefined();
        expect(w.said(refused)).toBe(HELD);
        finish({ txid: CHANGE.txid });
        await first;
        expect((await w.compose(ACTIONS['create a token'])).error.code).toBe('CHANGE_NOT_READY');
    });

    it('keeps the old sentence, a zero balance and no wait for Max while it is queued', async () => {
        const w = setup('bitcoin');
        queueNext(OLD);
        expect(await w.first()).toMatchObject({ ok: false });

        const refused = await w.compose(ACTIONS['create a token']);
        expect(refused.error.code).toBeUndefined();
        expect(w.said(refused)).toBe(HELD);
        expect(await w.available()).toBe('0');
        expect((await w.max()).result.changePending).toBeUndefined();
    });

    it('keeps the old sentence when one coin went out and another is queued', async () => {
        const w = setup('bitcoin');
        w.tracker.rows = [OLD, OTHER];
        await w.first();
        queueNext(OTHER);
        expect(await w.second()).toMatchObject({ ok: false });

        const refused = await w.compose(ACTIONS.mint);
        expect(refused).toMatchObject({ ok: false, error: { name: 'CoinsHeldError' } });
        expect(refused.error.code).toBeUndefined();
    });
});

describe('the mark of a send that went out', () => {
    const coins = [{ txid: OLD.txid, vout: 0 }];
    const memoryStore = () => {
        let saved = [];
        return { load: async () => structuredClone(saved), save: async (rows) => { saved = structuredClone(rows); } };
    };

    it('is set by a broadcast only, and a restart keeps it', async () => {
        const store = memoryStore();
        const ledger = createOwnSpendLedger({ store });
        const claim = await ledger.claim('bitcoin-mainnet', coins, { txid: 'signed-not-sent' });
        expect(await ledger.heldOutpoints('bitcoin-mainnet')).toEqual(coins);
        expect(await createOwnSpendLedger({ store }).heldOutpoints('bitcoin-mainnet')).toEqual(coins);

        await ledger.keep(claim);
        expect(await ledger.heldOutpoints('bitcoin-mainnet')).toEqual([{ ...coins[0], sent: true, sentBy: 'signed-not-sent' }]);
        expect(await createOwnSpendLedger({ store }).heldOutpoints('bitcoin-mainnet')).toEqual([{ ...coins[0], sent: true, sentBy: 'signed-not-sent' }]);
    });

    it('is set when a queued send goes out later', async () => {
        const ledger = createOwnSpendLedger();
        await ledger.hold('bitcoin-mainnet', coins, 'tx-q');
        expect(await ledger.heldOutpoints('bitcoin-mainnet')).toEqual([{ ...coins[0], sent: true, sentBy: 'tx-q' }]);
    });
});
