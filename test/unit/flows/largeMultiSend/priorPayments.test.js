// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    findPriorPayments, priorPaymentsCache, withoutPriorPayments,
} from '../../../../packages/core/src/flows/largeMultiSend/priorPayments.js';
import { endedJob, setAsideCoins } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { buildSendParams } from '../../../../packages/core/src/flows/sendLegs.js';
import { variadicActionString } from '../../../../packages/core/src/flows/variadicActionSize.js';

const ALICE = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';
const BOB = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';
const CAROL = 'n2eMqTT929pb1RDNuqEnxdaLau1rxy3efi';
const FROM = 'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r';
const START = '2026-12-01T00:00:00.000Z';
const LATER = '2026-12-02T00:00:00.000Z';

const row = (to, amount, tick = 'XCHAIN') => ({ to, tick, amount: String(amount) });
const action = (rows) => variadicActionString('SEND', buildSendParams(rows));

const SENT = {
    signedHex: 'aa', txHex: 'aa', txid: 'a1', txids: ['a1'], state: 'confirmed',
    indexerCarrierBlock: 100, creditedLegs: 1,
};

function record(id, batches, {
    createdAt = START, chain = 'bitcoin', network = 'regtest', from = FROM, walletId = 'wallet', ...extra
} = {}) {
    const planned = batches.map(({ rows }, index) => ({ index, rowCount: rows.length, actionString: action(rows) }));
    return {
        id, chain, network, fromAddress: from, createdAt,
        params: {
            largeMultiSendJob: {
                walletId, jobId: id,
                approvedPlan: { jobId: id, chain: `${chain}-${network}`, from, batches: planned },
                batches: batches.map(({ rows, ...batch }, index) => ({
                    ...planned[index], state: 'planned', signedHex: null, txids: [], fundingOutpoint: null, ...batch,
                })),
                ...extra,
            },
        },
    };
}

const mine = (rows, batch = {}) => record('mine', [{ rows, ...batch }]);
const later = (rows, batch = SENT, extra = {}) => record('other', [{ rows, ...batch }], { createdAt: LATER, ...extra });
const find = (self, others, options) => findPriorPayments([self, ...others], 'mine', options);
const counts = (found) => found && [found.paid, found.unclear, found.rest];

describe('findPriorPayments', () => {
    it('counts what a later list paid the same person', () => {
        expect(counts(find(mine([row(ALICE, 1), row(BOB, 2)]), [later([row(BOB, 2)])]))).toEqual([1, 0, 1]);
        expect(find(mine([row(ALICE, 1)]), [later([row(BOB, 1)])])).toBeNull();
        expect(find(mine([row(ALICE, 1)]), [later([row(ALICE, 1, 'OTHER')])])).toBeNull();
    });

    it('reads two spellings of one address and one amount as the same payment', () => {
        expect(counts(find(mine([row(ALICE, '1.50')]), [later([row(ALICE.toUpperCase(), '1.5')])]))).toEqual([1, 0, 0]);
    });

    it.each([
        ['another address', { from: BOB }],
        ['another chain', { chain: 'litecoin' }],
        ['another network', { network: 'testnet' }],
    ])('leaves out payments from %s', (_name, extra) => {
        expect(find(mine([row(CAROL, 1)]), [later([row(CAROL, 1)], SENT, extra)])).toBeNull();
    });

    it.each([
        ['chain', (entry) => { entry.chain = ''; entry.params.largeMultiSendJob.approvedPlan.chain = ''; }],
        ['source', (entry) => { entry.fromAddress = null; entry.params.largeMultiSendJob.approvedPlan.from = undefined; }],
    ])('asks when either record does not name its %s', (_name, forget) => {
        const other = later([row(CAROL, 1)]);
        forget(other);
        expect(counts(find(mine([row(CAROL, 1)]), [other]))).toEqual([0, 1, 0]);
        const self = mine([row(CAROL, 1)]);
        forget(self);
        expect(counts(find(self, [later([row(CAROL, 1)])]))).toEqual([0, 1, 0]);
    });

    it('counts a list another wallet sent from the same address', () => {
        expect(counts(find(mine([row(ALICE, 1)]), [later([row(ALICE, 1)], SENT, { walletId: 'second' })]))).toEqual([1, 0, 0]);
    });

    it('matches a person listed twice one payment at a time', () => {
        const self = mine([row(ALICE, 1), row(ALICE, 1)]);
        expect(counts(find(self, [later([row(ALICE, 1)])]))).toEqual([1, 0, 1]);
        expect(counts(find(self, [later([row(ALICE, 1), row(ALICE, 1)])]))).toEqual([2, 0, 0]);
    });

    it('takes a merged amount for the rows it adds up to, and asks about any other amount', () => {
        const self = mine([row(ALICE, 1), row(ALICE, 2)]);
        expect(counts(find(self, [later([row(ALICE, 3)])]))).toEqual([2, 0, 0]);
        expect(counts(find(self, [later([row(ALICE, 5)])]))).toEqual([0, 2, 0]);
    });

    it.each([
        ['planned', {}, null],
        ['signed', { ...SENT, state: 'signed' }, [0, 1, 0]],
        ['broadcast', { ...SENT, state: 'broadcast' }, [0, 1, 0]],
        ['broadcast and dropped', { ...SENT, state: 'broadcast', absentTxid: 'a1' }, [0, 1, 0]],
        ['stopped before signing', { state: 'stopped' }, null],
        ['stopped after signing', { ...SENT, state: 'stopped' }, [0, 1, 0]],
        ['refused in full', { ...SENT, state: 'failed', creditedLegs: 0 }, null],
        ['refused in part', { ...SENT, state: 'failed', creditedLegs: 1 }, [0, 1, 0]],
        ['held without an answer', { ...SENT, state: 'needs-attention' }, [0, 1, 0]],
        ['out with its commit only', { ...SENT, state: 'broadcast', encoding: 'P2SH' }, null],
        ['left out itself', { ...SENT, state: 'skipped' }, null],
    ])('reads a group of a list that is not running: %s', (_name, batch, expected) => {
        expect(counts(find(mine([row(ALICE, 1)]), [later([row(ALICE, 1)], batch)]))).toEqual(expected);
    });

    it('counts what a running list has yet to send', () => {
        const isLive = (job) => job.jobId === 'other';
        expect(counts(find(mine([row(ALICE, 1)]), [later([row(ALICE, 1)], {})], { isLive }))).toEqual([1, 0, 0]);
    });

    it('tells a payment made before this list started from one made since', () => {
        const before = Date.parse(START) - 1_000;
        const since = Date.parse(START) + 1_000;
        const earlier = (batch) => later([row(ALICE, 1)], { ...SENT, ...batch }, { createdAt: '2026-11-01T00:00:00.000Z' });
        const self = mine([row(ALICE, 1)]);
        expect(find(self, [earlier({ sentAt: before })])).toBeNull();
        expect(find(self, [earlier({ indexerWaitSince: before })])).toBeNull();
        expect(counts(find(self, [earlier({ sentAt: since })]))).toEqual([1, 0, 0]);
        expect(counts(find(self, [earlier({ indexerWaitSince: since })]))).toEqual([0, 1, 0]);
        expect(counts(find(self, [earlier({})]))).toEqual([0, 1, 0]);
    });

    it('asks about every payment when a record cannot be read, its own included', () => {
        const broken = later([row(BOB, 1)]);
        broken.params.largeMultiSendJob.batches[0].actionString = 'SEND|?';
        expect(counts(find(mine([row(ALICE, 1)]), [broken]))).toEqual([0, 1, 0]);
        const self = mine([row(ALICE, 1)]);
        self.params.largeMultiSendJob.batches[0].actionString = 'SEND|?';
        expect(find(self, [later([row(ALICE, 1)])])).toMatchObject({ paid: 0, unclear: 1, canSplit: false });
    });

    it('has no question for a send that is over', () => {
        const self = mine([row(ALICE, 1)], { ...SENT, state: 'stopped' });
        expect(find(self, [later([row(ALICE, 1)])])).toBeNull();
    });
});

describe('what the network says about a payment', () => {
    const proven = (proof) => ({ proofOf: (txid) => (txid === 'a1' ? proof : null) });
    const out = { ...SENT, state: 'broadcast', indexerCarrierBlock: undefined };

    it.each([
        ['paid', [1, 0, 0]], ['sending', [1, 0, 0]], ['mined', [0, 1, 0]], ['absent', [0, 1, 0]], ['refused', null], [null, [0, 1, 0]],
    ])('reads a sent group without a verdict that is %s', (proof, expected) => {
        expect(counts(find(mine([row(ALICE, 1)]), [later([row(ALICE, 1)], out)], proven(proof)))).toEqual(expected);
    });

    it.each([
        ['its owner ended it', { endedAt: LATER }],
        ['another of its groups failed', {}],
    ])('never counts one in the mempool as paid once %s', (_name, extra) => {
        const over = record('other', [{ rows: [row(ALICE, 1)], ...out }, { rows: [row(CAROL, 1)], state: extra.endedAt ? 'stopped' : 'failed' }],
            { createdAt: LATER, ...extra });
        expect(counts(find(mine([row(ALICE, 1)]), [over], proven('sending')))).toEqual([0, 1, 0]);
        expect(counts(find(mine([row(ALICE, 1)]), [over], proven('paid')))).toEqual([1, 0, 0]);
    });

    it('reads a sent group of this list as unpaid when it is lost', () => {
        const self = mine([row(ALICE, 1)], out);
        expect(find(self, [later([row(ALICE, 1)])])).toBeNull();
        expect(counts(find(self, [later([row(ALICE, 1)])], { lost: () => true }))).toEqual([1, 0, 0]);
    });
});

describe('ordinary sends', () => {
    const send = (id, extra = {}) => ({
        id, chain: 'bitcoin', network: 'regtest', fromAddress: FROM, toAddress: BOB, action: 'SEND', status: 'broadcast',
        createdAt: LATER, txid: id, params: { TICK: 'XCHAIN', AMOUNT: '2', DESTINATION: BOB }, ...extra,
    });
    const bump = (id, replaced, extra = {}) => ({ ...send(id, extra), params: undefined, rbfReplacesPendingTxId: replaced });
    const seen = (proofs) => ({ proofOf: (txid) => proofs[txid] ?? null });
    const self = () => mine([row(ALICE, 1), row(BOB, 2), row(BOB, 2)]);

    it.each([
        ['in the mempool', send('s1'), { s1: 'sending' }, [1, 0, 2]],
        ['credited', send('s1', { status: 'indexed' }), { s1: 'paid' }, [1, 0, 2]],
        ['in a block without a verdict', send('s1', { status: 'indexed' }), { s1: 'mined' }, [0, 1, 2]],
        ['refused by the network', send('s1', { status: 'indexed' }), { s1: 'refused' }, null],
        ['dropped', send('s1'), { s1: 'absent' }, [0, 1, 2]],
        ['not answered for', send('s1'), {}, [0, 1, 2]],
        ['failed after it was signed', send('s1', { status: 'failed' }), {}, [0, 1, 2]],
        ['failed before it was signed', send('s1', { status: 'failed', txid: undefined }), {}, null],
        ['waiting to go out', send('s1', { status: 'queued', txid: undefined }), {}, [0, 1, 2]],
        ['given up in review', send('s1', { status: 'awaiting-signature', txid: undefined }), {}, null],
        ['in review now', send('s1', { status: 'awaiting-signature', txid: undefined, createdAt: '2999-01-01T00:00:00.000Z' }), {}, [0, 1, 2]],
        ['made before the list', send('s1', { createdAt: '2026-11-01T00:00:00.000Z' }), { s1: 'sending' }, null],
        ['from another address', send('s1', { fromAddress: CAROL }), { s1: 'sending' }, null],
        ['on another network', send('s1', { network: 'mainnet' }), { s1: 'sending' }, null],
        ['of another token', send('s1', { params: { TICK: 'OTHER', AMOUNT: '2', DESTINATION: BOB } }), { s1: 'sending' }, null],
        ['naming its token in lower case', send('s1', { params: { TICK: 'xchain', AMOUNT: '2', DESTINATION: BOB } }), { s1: 'sending' }, [0, 1, 2]],
        ['from an address the record does not name', send('s1', { fromAddress: 'unknown' }), { s1: 'sending' }, [0, 1, 2]],
        ['naming only the person', send('s1', { params: undefined }), { s1: 'sending' }, [0, 2, 1]],
        ['a commit whose reveal is out', send('s1', { revealTxid: 'r1' }), { s1: 'mined', r1: 'sending' }, [1, 0, 2]],
        ['a child that speeds a payment up', send('s1', { params: undefined, toAddress: FROM, parentTxid: 'p1' }), { s1: 'sending' }, null],
        ['with a message in one batch', send('s1', {
            action: 'BATCH', params: { VERSION: '0', COMMAND: `${action([row(BOB, 2)])};MESSAGE|0|${BOB}|abc` },
        }), { s1: 'sending' }, [1, 0, 2]],
    ])('counts one %s', (_name, sent, proofs, expected) => {
        expect(counts(find(self(), [sent], seen(proofs)))).toEqual(expected);
    });

    it('counts every recipient of one send', () => {
        const several = send('s1', { params: buildSendParams([row(ALICE, 1), row(BOB, 2)]) });
        expect(counts(find(self(), [several], seen({ s1: 'sending' })))).toEqual([2, 0, 1]);
    });

    it('counts a send and its fee bumps once', () => {
        const family = [send('s1', { status: 'rbf-replaced' }), bump('s2', 's1', { status: 'rbf-replaced' }), bump('s3', 's2')];
        expect(counts(find(self(), family, seen({ s1: 'absent', s2: 'absent', s3: 'sending' })))).toEqual([1, 0, 2]);
        expect(counts(find(self(), family, seen({ s1: 'paid', s2: 'absent', s3: 'absent' })))).toEqual([1, 0, 2]);
        expect(counts(find(self(), family, seen({ s1: 'absent', s2: 'absent', s3: 'absent' })))).toEqual([0, 1, 2]);
    });

    it('takes a cancelled send as unpaid only once the cancel is in a block', () => {
        const family = [send('s1', { status: 'rbf-replaced' }), bump('s2', 's1', { toAddress: FROM })];
        expect(counts(find(self(), family, seen({ s1: 'absent', s2: 'sending' })))).toEqual([0, 1, 2]);
        expect(find(self(), family, seen({ s1: 'absent', s2: 'mined' }))).toBeNull();
    });
});

describe('a new list', () => {
    const fresh = (rows) => record('mine', [{ rows }], { createdAt: LATER, asksAboutEarlier: true });
    const before = (rows) => record('other', [{ rows, ...SENT }]);

    it('asks about payments of any age, and names the ones it may repeat', () => {
        const found = find(fresh([row(ALICE, 1), row(BOB, 2)]), [before([row(BOB, 2)])]);
        expect(counts(found)).toEqual([1, 0, 1]);
        expect(found.canPayAgain).toBe(true);
    });

    it('pays everyone only while nothing of it is signed', () => {
        const self = fresh([row(ALICE, 1)]);
        const others = [before([row(ALICE, 1)])];
        const job = withoutPriorPayments(self.params.largeMultiSendJob, find(self, others), 'sendAll');
        expect(job.batches).toEqual(self.params.largeMultiSendJob.batches);
        const paid = { ...self, params: { largeMultiSendJob: job } };
        expect(find(paid, others)).toBeNull();

        const signed = fresh([row(ALICE, 1)]);
        Object.assign(signed.params.largeMultiSendJob.batches[0], { ...SENT, state: 'signed' });
        expect(() => withoutPriorPayments(signed.params.largeMultiSendJob, find(signed, others), 'sendAll')).toThrow(TypeError);
    });

    it('is not asked about by the list it repeats on purpose', () => {
        const running = record('mine', [{ rows: [row(ALICE, 1)] }]);
        const second = { ...fresh([row(ALICE, 1)]), id: 'second' };
        const found = findPriorPayments([running, second], 'second', { isLive: (job) => job.jobId === 'mine' });
        const answered = (choice) => {
            const job = withoutPriorPayments(second.params.largeMultiSendJob, found, choice);
            Object.assign(job.batches[0], SENT);
            return { ...second, params: { largeMultiSendJob: job } };
        };
        expect(findPriorPayments([running, answered('sendAll')], 'mine')).toBeNull();
        const unasked = answered('sendAll');
        delete unasked.params.largeMultiSendJob.repeats;
        expect(counts(findPriorPayments([running, unasked], 'mine'))).toEqual([1, 0, 0]);
    });

    it('asks about an ordinary send before it only when it is the same payment', () => {
        const sent = (amount) => ({
            id: 's1', chain: 'bitcoin', network: 'regtest', fromAddress: FROM, toAddress: BOB, action: 'SEND', status: 'broadcast',
            createdAt: START, txid: 's1', params: { TICK: 'XCHAIN', AMOUNT: amount, DESTINATION: BOB },
        });
        const options = { proofOf: () => 'sending' };
        expect(counts(find(fresh([row(BOB, 2)]), [sent('2')], options))).toEqual([1, 0, 0]);
        expect(find(fresh([row(BOB, 2)]), [sent('5')], options)).toBeNull();
        expect(counts(find(fresh([row(BOB, 2)]), [sent('5'), record('other', [{ rows: [row(BOB, 2)] }], { createdAt: START })], options)))
            .toEqual([0, 1, 0]);
    });
});

describe('60,000 people', () => {
    it('are compared, and left out, in about a second', () => {
        const rowsOf = (group) => Array.from({ length: 200 }, (_unused, i) => row(`person-${group}-${i}`, i + 1));
        const groups = Array.from({ length: 300 }, (_unused, group) => rowsOf(group));
        const self = record('mine', groups.map((rows) => ({ rows })));
        const other = record('other', groups.map((rows) => ({ rows, ...SENT })), { createdAt: LATER });
        const cache = priorPaymentsCache();
        const timed = (run) => { const start = performance.now(); return [run(), performance.now() - start]; };
        const [found, first] = timed(() => find(self, [other], { cache }));
        const [again, second] = timed(() => find(self, structuredClone([other]), { cache }));
        const [job, leaving] = timed(() => withoutPriorPayments(self.params.largeMultiSendJob, found, 'leaveOut'));
        expect(counts(found)).toEqual([60_000, 0, 0]);
        expect(again).toBe(found);
        expect(job.batches.every((batch) => batch.state === 'skipped')).toBe(true);
        // Generous limits: a busy test machine is slow, a quadratic step takes minutes.
        expect(first).toBeLessThan(5_000);
        expect(leaving).toBeLessThan(5_000);
        expect(second).toBeLessThan(1_000);
    });
});

describe('withoutPriorPayments', () => {
    const jobOf = (entry) => entry.params.largeMultiSendJob;
    const settle = (self, others, answer) => {
        const job = withoutPriorPayments(jobOf(self), find(self, others), answer);
        return { ...self, params: { largeMultiSendJob: job } };
    };

    it('keeps only the payments still owed, and does not ask about the settled ones again', () => {
        const others = [later([row(BOB, 2)])];
        const settled = settle(mine([row(ALICE, 1), row(BOB, 2)]), others, 'leaveOut');
        expect(jobOf(settled).batches[0]).toMatchObject({ state: 'planned', rowCount: 1, actionString: action([row(ALICE, 1)]) });
        expect(find(settled, others)).toBeNull();
        expect(counts(find(settled, [...others, { ...later([row(ALICE, 1)]), id: 'third' }]))).toEqual([1, 0, 0]);
    });

    it('uses each payment of another list once, also for a person listed twice', () => {
        const others = [later([row(ALICE, 1)])];
        const settled = settle(mine([row(ALICE, 1), row(ALICE, 1)]), others, 'leaveOut');
        expect(jobOf(settled).batches[0].rowCount).toBe(1);
        expect(find(settled, others)).toBeNull();
    });

    it('sends the unclear payments only when asked to', () => {
        const others = [later([row(BOB, 2)], { ...SENT, state: 'signed' })];
        const self = mine([row(ALICE, 1), row(BOB, 2)]);
        expect(jobOf(settle(self, others, 'leaveOut')).batches[0].rowCount).toBe(1);
        const all = settle(self, others, 'sendUnclear');
        expect(jobOf(all).batches[0]).toEqual(jobOf(self).batches[0]);
        expect(find(all, others)).toBeNull();
        expect(() => settle(self, others, 'anything')).toThrow(TypeError);
    });

    it('spends the same coin again when it signs a smaller group', () => {
        const fundingOutpoint = { txid: 'f'.repeat(64), vout: 0 };
        const self = mine([row(ALICE, 1), row(BOB, 2)], { ...SENT, state: 'signed', fundingOutpoint });
        const [batch] = jobOf(settle(self, [later([row(BOB, 2)])], 'leaveOut')).batches;
        expect(batch).toMatchObject({ state: 'planned', signedHex: null, txids: [], fundingOutpoint });
        expect(batch).not.toHaveProperty('txHex');
    });
});

describe('setAsideCoins', () => {
    const coin = (n) => ({ txid: String(n).repeat(64), vout: 0 });
    const job = (states) => record('mine', states.map((batch, index) => ({
        rows: [row(ALICE, 1)], fundingOutpoint: coin(index + 1), ...batch,
    }))).params.largeMultiSendJob;
    const held = (states, ...rest) => setAsideCoins(job(states), ...rest).map(({ txid }) => txid[0]);

    it('names the coins of the groups that still need them', () => {
        expect(held([{ ...SENT }, {}, { signedHex: 'aa', txid: 'a1', state: 'signed' }, { state: 'skipped' }])).toEqual(['2', '3']);
        expect(held([{ ...SENT, state: 'broadcast', commitConfirmed: true }, {}])).toEqual(['2']);
    });

    it.each(['stopped', 'failed', 'needs-attention'])('names none once a group reads %s', (state) => {
        expect(held([{ state }, {}])).toEqual([]);
    });

    it('names none once the owner ended the job', () => {
        expect(setAsideCoins(endedJob(job([{}, {}]), LATER))).toEqual([]);
    });

    it('names the inputs of a funding transaction once, and lets a transaction of the job through', () => {
        const reads = [];
        const inputs = (hex) => { reads.push(hex); return [coin(9)]; };
        const funded = { fundingTxHex: 'beef', fundingTxid: 'f1', fundingState: 'signed' };
        expect(held([funded, funded], inputs)).toEqual(['9', '1', '2']);
        expect(reads).toEqual(['beef']);
        expect(held([funded, funded], inputs, { exceptTxid: 'F1' })).toEqual(['1', '2']);
        expect(held([{ ...SENT, state: 'signed' }], inputs, { exceptTxid: 'A1' })).toEqual([]);
    });
});
