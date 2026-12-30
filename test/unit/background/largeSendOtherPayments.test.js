// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// A large send asks before it pays someone another send has paid: a new list as
// much as a resumed one, and an ordinary send as much as another list.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CHAIN, jobRecords, people, rowsFor, sendList, startAndPause, statusOf, storedJob, tally, world,
} from '../../helpers/largeSendWorld.js';

const COUNT = 400;

async function lists(count = COUNT) {
    const w = await world({ sourceValue: 400_000_000 });
    const everyone = people(w.network, count);
    return { w, everyone, rows: rowsFor(everyone) };
}

async function paused() {
    const { w, everyone, rows } = await lists();
    const jobId = await startAndPause(w, rows);
    return { w, everyone, rows, jobId, unpaid: rows.filter((row) => !w.paid.has(row.address)) };
}

async function answer(w, jobId, choice) {
    const { paidElsewhere } = await statusOf(w, jobId);
    const reply = await w.call('largeMultiSend.resume', { jobId, answer: { id: paidElsewhere.id, choice } });
    expect(reply.error).toBeUndefined();
    return statusOf(w, jobId);
}

const reversed = (rows) => [...rows].reverse();
const pay = (w, row, more = {}) => w.call('action.send', {
    chainId: CHAIN, from: w.from, to: row.address, tick: row.tick, amount: row.amount, feePerKb: 1000, ...more,
});
const patchRecords = async (w, change) => {
    for (const record of await w.vault.pendingTxs.list()) {
        const next = change(record);
        if (next) await w.vault.pendingTxs.put(next);
    }
};

describe('a new list with people another large send pays', () => {
    it('asks while the other one runs, and pays only the others when told to', async () => {
        const { w, everyone, rows } = await lists();
        const half = rows.slice(0, 200);
        let second;
        let asked;
        w.hooks.beforeCarrier = async () => {
            w.hooks.beforeCarrier = null;
            second = await sendList(w, reversed(rows));
            asked = await statusOf(w, second);
        };
        await sendList(w, half);
        expect(asked).toMatchObject({ running: false, paidElsewhere: { paid: 0, coming: 200, unclear: 0, rest: 200, canPayAgain: true } });
        expect(tally(w.paid, everyone)).toEqual({ never: 200, once: 200, twice: 0 });

        expect(await answer(w, second, 'leaveOut')).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('lets the running one go on when the owner chose to pay its people twice', async () => {
        const { w, everyone, rows } = await lists();
        w.hooks.beforeCarrier = async () => {
            w.hooks.beforeCarrier = null;
            await answer(w, await sendList(w, reversed(rows)), 'sendAll');
        };
        expect(await statusOf(w, await sendList(w, rows))).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: 0, twice: COUNT });
    });

    it('asks after a paused one, and after one that was ended', async () => {
        const { w, everyone, rows, jobId, unpaid } = await paused();
        const paid = COUNT - unpaid.length;
        const second = await sendList(w, reversed(rows));
        expect(await statusOf(w, second)).toMatchObject({ paidElsewhere: { paid, unclear: 0, rest: unpaid.length } });
        await w.call('largeMultiSend.end', { jobId: second });
        await w.call('largeMultiSend.end', { jobId });

        const third = await sendList(w, rows);
        expect(third).not.toBe(jobId);
        expect(await statusOf(w, third)).toMatchObject({ paidElsewhere: { paid, unclear: 0, rest: unpaid.length } });
        expect(await answer(w, third, 'leaveOut')).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('pays the same list again the next month once its owner says so', async () => {
        const { w, everyone, rows } = await lists(20);
        const first = await sendList(w, rows);
        for (let month = 2; month <= 3; month += 1) {
            const { result } = await w.call('largeMultiSend.estimate', { chainId: CHAIN, from: w.own, feeRate: 2, rows });
            const jobId = await sendList(w, rows);
            expect(jobId).toBe(`${first}-${month}`);
            expect(result.jobId).toBe(jobId);
            expect(await statusOf(w, jobId)).toMatchObject({ paidElsewhere: { paid: 20, unclear: 0, rest: 0, canPayAgain: true } });
            expect(everyone.every((person) => w.paid.get(person).length === month - 1)).toBe(true);
            expect(await answer(w, jobId, 'sendAll')).toMatchObject({ state: 'complete' });
            expect(everyone.every((person) => w.paid.get(person).length === month)).toBe(true);
        }
    });

    it('starts at once when nobody on it was paid', async () => {
        const { w, everyone, rows } = await lists();
        await sendList(w, rows.slice(0, 100));
        expect(await statusOf(w, await sendList(w, rows.slice(100)))).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });
});

describe('people paid by an ordinary send since a list started', () => {
    it('are counted on Resume, one by one and several at once', async () => {
        const { w, everyone, jobId, unpaid } = await paused();
        for (const row of unpaid.slice(0, 3)) expect((await pay(w, row)).error).toBeUndefined();
        const legs = unpaid.slice(3, 5).map(({ address, tick, amount }) => ({ to: address, tick, amount }));
        expect((await pay(w, unpaid[3], { legs })).error).toBeUndefined();

        await w.call('largeMultiSend.resume', { jobId });
        expect(await statusOf(w, jobId)).toMatchObject({
            running: false, paidElsewhere: { paid: 5, unclear: 0, rest: unpaid.length - 5 },
        });
        expect(await answer(w, jobId, 'leaveOut')).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('are unclear when the send failed or dropped out of the network', async () => {
        const { w, everyone, jobId, unpaid } = await paused();
        await pay(w, unpaid[0]);
        await pay(w, unpaid[1]);
        const gone = new Set(w.sent.slice(-2));
        for (const row of unpaid.slice(0, 2)) w.paid.delete(row.address);
        const explorer = w.sdk.getTransaction;
        Object.defineProperty(w.sdk, 'getTransaction', { value: async (txid) => (gone.has(txid) ? null : explorer(txid)) });
        w.hooks.txStatus = (txid) => (gone.has(txid) ? { status: 'unknown' } : null);
        await patchRecords(w, (record) => (record.txid === [...gone][0] ? { ...record, status: 'failed' } : null));

        await w.call('largeMultiSend.resume', { jobId });
        expect(await statusOf(w, jobId)).toMatchObject({ paidElsewhere: { paid: 0, unclear: 2, rest: unpaid.length - 2 } });
        expect(await answer(w, jobId, 'sendUnclear')).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('stop a running list before their group is built', async () => {
        const { w, everyone, rows } = await lists();
        w.hooks.beforeCarrier = async () => {
            w.hooks.beforeCarrier = null;
            await pay(w, rows.at(-1));
        };
        const jobId = await sendList(w, rows);
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'running', running: false, paidElsewhere: { paid: 1 } });
        expect(tally(w.paid, everyone).twice).toBe(0);
        expect(await answer(w, jobId, 'leaveOut')).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });
});

describe('a group the network dropped', () => {
    // Read one sent group back as out, without a block, and unknown to the network.
    async function dropFirstGroup(w, jobId) {
        const [{ txid }] = (await storedJob(w.vault, jobId)).batches;
        await patchRecords(w, (record) => {
            const job = record.params?.largeMultiSendJob;
            if (job?.jobId !== jobId) return null;
            const [{ indexerCarrierBlock, indexerWaitSince, ...first }, ...others] = job.batches;
            return { ...record, params: { ...record.params, largeMultiSendJob: { ...job, batches: [{ ...first, state: 'broadcast' }, ...others] } } };
        });
        const explorer = w.sdk.getTransaction;
        Object.defineProperty(w.sdk, 'getTransaction', { value: async (id) => (id === txid ? null : explorer(id)) });
        w.hooks.txStatus = (id) => (id === txid ? { status: 'unknown' } : null);
    }

    it('is asked about before it is sent again when its people were paid another way', async () => {
        const { w, rows, jobId } = await paused();
        await dropFirstGroup(w, jobId);
        const [group] = (await storedJob(w.vault, jobId)).batches;
        const second = await sendList(w, rows.slice(0, group.rowCount));
        await answer(w, second, 'sendUnclear');
        const relays = w.sent.length;

        const asked = await statusOf(w, jobId, { check: true });
        expect(asked).toMatchObject({ running: false, paidElsewhere: { paid: group.rowCount } });
        await w.call('largeMultiSend.resume', { jobId });
        expect(w.sent).toHaveLength(relays);
        expect((await storedJob(w.vault, jobId)).batches[0].absentTxid).toBe(group.txid);
    });

    it.each([['ended', true], ['paused', false]])(
        'stays unclear after someone was left out of it until it is signed again: a list left %s', async (_name, ends) => {
            const { w, rows, jobId } = await paused();
            await dropFirstGroup(w, jobId);
            const [group] = (await storedJob(w.vault, jobId)).batches;
            // Its commit is gone as well, so a smaller group can take its place.
            await patchRecords(w, (record) => {
                const job = record.params?.largeMultiSendJob;
                if (job?.jobId !== jobId) return null;
                const batches = [{ ...job.batches[0], commitConfirmed: false }, ...job.batches.slice(1)];
                return { ...record, params: { ...record.params, largeMultiSendJob: { ...job, batches } } };
            });
            w.hooks.txStatus = (id) => ([group.txid, group.commitTxid].includes(id) ? { status: 'unknown' } : null);
            expect((await pay(w, rows[0])).error).toBeUndefined();
            const { getUTXOs } = w.encoder;
            w.encoder.getUTXOs = async (...args) => ({ utxos: [...(await getUTXOs(...args)).utxos, group.fundingOutpoint] });
            await statusOf(w, jobId, { check: true });
            const { paidElsewhere } = await statusOf(w, jobId);
            expect(paidElsewhere).toMatchObject({ paid: 1, unclear: 0, canSplit: true });
            w.hooks.beforeCarrier = async () => { throw new Error('fetch failed'); };
            await w.call('largeMultiSend.resume', { jobId, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });
            w.hooks.beforeCarrier = null;
            const [cut] = (await storedJob(w.vault, jobId)).batches;
            expect(cut).toMatchObject({ state: 'planned', rowCount: group.rowCount - 1, replacedTxids: [group.txid] });
            if (ends) {
                await w.call('largeMultiSend.end', { jobId });
                expect(await statusOf(w, jobId)).toMatchObject({ leftOut: 1, left: { unclear: group.rowCount - 1 } });
            }

            const relays = w.sent.length;
            for (const list of [rows.slice(1, group.rowCount), rows.slice(0, group.rowCount), ...(ends ? [rows] : [])]) {
                const second = await sendList(w, list);
                expect(second).not.toBe(jobId);
                expect(await statusOf(w, second)).toMatchObject({ running: false, paidElsewhere: { unclear: group.rowCount - 1 } });
                await w.call('largeMultiSend.end', { jobId: second });
            }
            expect(w.sent).toHaveLength(relays);
        });

    it('is not sent again by Resume once its list was ended', async () => {
        const { w, jobId } = await paused();
        await dropFirstGroup(w, jobId);
        await w.call('largeMultiSend.end', { jobId });
        const relays = w.sent.length;
        const reply = await w.call('largeMultiSend.resume', { jobId });
        expect(reply.result).toEqual({ jobId, held: 'ended' });
        expect(w.sent).toHaveLength(relays);
    });

    it('is unclear, not paid, once its list was ended', async () => {
        const { w, rows, jobId } = await paused();
        await dropFirstGroup(w, jobId);
        const [group] = (await storedJob(w.vault, jobId)).batches;
        await w.call('largeMultiSend.end', { jobId });
        for (const status of ['unknown', 'mempool']) {
            w.hooks.txStatus = (id) => (id === group.txid ? { status } : null);
            const second = await sendList(w, status === 'unknown' ? rows : reversed(rows));
            expect(await statusOf(w, second)).toMatchObject({ paidElsewhere: { paid: 0, unclear: group.rowCount } });
            await w.call('largeMultiSend.end', { jobId: second });
        }
    });
});

describe('one wrong answer from the node', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('holds Resume back only until the coin is seen again', async () => {
        const { w, jobId } = await paused();
        const list = w.encoder.getUTXOs;
        w.encoder.getUTXOs = async () => ({ utxos: [] });
        expect(await statusOf(w, jobId, { check: true })).toMatchObject({ coinTaken: true });
        w.encoder.getUTXOs = list;
        expect(await statusOf(w, jobId)).toMatchObject({ coinTaken: true });

        const now = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => now + 21_000);
        await statusOf(w, jobId);
        await vi.waitFor(async () => expect(await statusOf(w, jobId)).not.toHaveProperty('coinTaken'));
    });
});

describe('an unsigned transaction made for another signer', () => {
    const exports = (w, address) => [
        ['action.send.psbt', { to: address, tick: 'XCHAIN', amount: '1' }],
        ['action.psbt', { actionData: { action: 'SEND', params: { TICK: 'XCHAIN', AMOUNT: '1', DESTINATION: address } }, encoderOpts: {} }],
    ].map(([type, request]) => [type, { chainId: CHAIN, from: w.from, ...request }]);

    it('leaves the coins of an unfinished large send alone', async () => {
        const { w, everyone, jobId } = await paused();
        const { result: { utxos } } = { result: await w.encoder.getUTXOs() };
        const held = new Set((await storedJob(w.vault, jobId)).batches
            .filter((batch) => batch.state === 'planned').map((batch) => `${batch.fundingOutpoint.txid}:${batch.fundingOutpoint.vout}`));
        const build = w.encoder.createTx;
        const named = [];
        w.encoder.createTx = async (params) => { named.push(params.utxos); return build(params); };
        for (const [type, request] of exports(w, everyone[0])) {
            const reply = await w.call(type, request);
            expect(reply.error, type).toBeUndefined();
            expect(named.at(-1).length, type).toBe(utxos.length - held.size);
            expect(named.at(-1).some((coin) => held.has(`${coin.txid}:${coin.vout}`)), type).toBe(false);
        }
    });

    it('is refused when it names one of them', async () => {
        const { w, everyone, jobId } = await paused();
        const [batch] = (await storedJob(w.vault, jobId)).batches.filter((entry) => entry.state === 'planned');
        const utxos = (await w.encoder.getUTXOs()).utxos.filter((coin) => coin.txid === batch.fundingOutpoint.txid);
        const [, [type, request]] = exports(w, everyone[0]);
        const reply = await w.call(type, { ...request, encoderOpts: { utxos } });
        expect(reply.ok).toBe(false);
        expect(reply.error.message).toMatch(/^A coin this transaction needs is set aside for an unfinished large send/);
    });
});
