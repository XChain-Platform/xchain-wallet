// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Resume pays only the people no other large send from the address has paid since.

import { describe, expect, it } from 'vitest';
import {
    jobRecords, people, rowsFor, sendList, startAndPause, statusOf, storedJob, tally, world,
} from '../../helpers/largeSendWorld.js';

const COUNT = 400;

async function pausedWorld(rowsOf = rowsFor, count = COUNT) {
    const w = await world({ sourceValue: 400_000_000 });
    const everyone = people(w.network, count);
    const rows = rowsOf(everyone);
    const jobId = await startAndPause(w, rows);
    const unpaid = rows.filter((row) => !w.paid.has(row.address));
    expect(unpaid.length).toBeGreaterThan(20);
    expect(unpaid.length).toBeLessThan(rows.length);
    return { w, everyone, rows, jobId, unpaid };
}

async function resume(w, jobId, answer) {
    const reply = await w.call('largeMultiSend.resume', { jobId, feeRate: 2, ...(answer ? { answer } : {}) });
    expect(reply.error).toBeUndefined();
    return statusOf(w, jobId);
}

async function continueWithOthers(w, jobId) {
    const { paidElsewhere } = await statusOf(w, jobId);
    return resume(w, jobId, { id: paidElsewhere.id, choice: 'leaveOut' });
}

/** Start a list over people another one may have paid, and answer its question. */
async function sendAnyway(w, rows, choice) {
    const jobId = await sendList(w, rows);
    const { paidElsewhere } = await statusOf(w, jobId);
    expect(paidElsewhere).toBeDefined();
    expect(await resume(w, jobId, { id: paidElsewhere.id, choice })).toMatchObject({ state: 'complete' });
    return jobId;
}

// Drop the note that a list pays people again on purpose, as if an older version made it.
async function forgetRepeats(w) {
    for (const record of await jobRecords(w.vault)) {
        const { repeats, ...job } = record.params.largeMultiSendJob;
        await w.vault.pendingTxs.put({ ...record, params: { ...record.params, largeMultiSendJob: job } });
    }
}

const SPLITS = [
    ['one new list with the unpaid rows', (unpaid) => [unpaid]],
    ['the unpaid rows in another order', (unpaid) => [[...unpaid].reverse()]],
    ['the unpaid rows in three new lists', (unpaid) => [
        unpaid.slice(0, 5), unpaid.slice(5, 30), unpaid.slice(30),
    ]],
];

describe('resuming a large send after other lists paid its people', () => {
    it.each(SPLITS)('pays nobody again: %s', async (_name, split) => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        for (const rows of split(unpaid)) await sendList(w, rows);
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });

        const asked = await resume(w, jobId);
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
        expect(asked).toMatchObject({
            state: 'running', running: false,
            paidElsewhere: { paid: unpaid.length, unclear: 0, rest: 0, canSplit: true },
        });

        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
        expect((await w.call('largeMultiSend.list', {})).result.jobs).toEqual([]);
    });

    it('says how many are left and sends only those', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        const elsewhere = unpaid.filter((_row, index) => index % 2 === 0);
        await sendList(w, elsewhere);

        const asked = await resume(w, jobId);
        expect(asked.paidElsewhere).toMatchObject({
            paid: elsewhere.length, unclear: 0, rest: unpaid.length - elsewhere.length, canSplit: true,
        });
        expect(tally(w.paid, everyone).never).toBe(unpaid.length - elsewhere.length);

        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('matches each token on its own in a list with several tokens', async () => {
        const twoTokens = (addresses) => addresses.flatMap((address, index) => [
            { address, tick: 'XCHAIN', amount: String(index + 1) },
            { address, tick: 'OTHER', amount: String(index + 1) },
        ]);
        const w = await world({ sourceValue: 90_000_000 });
        const everyone = people(w.network, COUNT / 2);
        const rows = twoTokens(everyone);
        const jobId = await startAndPause(w, rows);
        const open = rows.filter((row) => !w.paid.get(row.address)?.includes(`${row.amount} ${row.tick}`));
        const elsewhere = open.filter((row) => row.tick === 'OTHER');
        await sendList(w, elsewhere);

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({
            paid: elsewhere.length, unclear: 0, rest: open.length - elsewhere.length,
        });
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        for (const [index, address] of everyone.entries()) {
            expect([...w.paid.get(address)].sort()).toEqual([`${index + 1} OTHER`, `${index + 1} XCHAIN`]);
        }
    });

    it('pays a person listed twice the second time when another list paid once', async () => {
        const doubled = (addresses) => {
            const rows = rowsFor(addresses);
            return [...rows, rows.at(-1), rows.at(-2)];
        };
        const { w, everyone, jobId } = await pausedWorld(doubled);
        const last = rowsFor(everyone).slice(-30);
        expect(w.paid.has(last[0].address)).toBe(false);
        await sendList(w, last);

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({ paid: 30, unclear: 0 });
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(w.paid.get(everyone.at(-1))).toHaveLength(2);
        expect(w.paid.get(everyone.at(-2))).toHaveLength(2);
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT - 2, twice: 2 });
    });

    it('counts the payments a paused list made, and that list counts these', async () => {
        const count = 800;
        const { w, everyone, jobId, unpaid } = await pausedWorld(rowsFor, count);
        const secondId = await startAndPause(w, unpaid);
        const paidBySecond = unpaid.filter((row) => w.paid.has(row.address)).length;
        expect(paidBySecond).toBeGreaterThan(0);
        expect(paidBySecond).toBeLessThan(unpaid.length);

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({
            paid: paidBySecond, unclear: 0, rest: unpaid.length - paidBySecond,
        });
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: count, twice: 0 });

        expect((await resume(w, secondId)).paidElsewhere).toMatchObject({ unclear: 0, rest: 0 });
        expect(await continueWithOthers(w, secondId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: count, twice: 0 });
    });

    it('counts everyone a running list has yet to pay as waiting there', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        let release;
        const reached = new Promise((seen) => {
            w.hooks.beforeCarrier = () => new Promise((go) => { release = go; seen(); });
        });
        const running = sendList(w, unpaid);
        await reached;
        w.hooks.beforeCarrier = null;

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({ paid: 0, coming: unpaid.length, unclear: 0, rest: 0 });
        release();
        await running;
        expect((await statusOf(w, jobId)).paidElsewhere).toMatchObject({ paid: unpaid.length, coming: 0, unclear: 0, rest: 0 });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('lets only one of two lists with the same people go on when both resume at once', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        const secondId = await startAndPause(w, unpaid, { atGroup: 1 });

        await Promise.all([
            w.call('largeMultiSend.resume', { jobId }),
            w.call('largeMultiSend.resume', { jobId: secondId }),
        ]);
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('does not ask again about what an earlier list paid once its owner answered', async () => {
        const w = await world({ sourceValue: 90_000_000 });
        const everyone = people(w.network, COUNT);
        const rows = rowsFor(everyone);
        await sendList(w, rows);
        const jobId = await sendList(w, [...rows].reverse());
        const { paidElsewhere } = await statusOf(w, jobId);
        expect(paidElsewhere).toMatchObject({ paid: COUNT, unclear: 0, rest: 0, canPayAgain: true });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });

        let builds = 0;
        w.hooks.beforeCarrier = async () => { builds += 1; if (builds === 2) throw new Error('fetch failed'); };
        await w.call('largeMultiSend.resume', { jobId, answer: { id: paidElsewhere.id, choice: 'sendAll' } });
        w.hooks.beforeCarrier = null;
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'running', running: false });
        expect(await statusOf(w, jobId)).not.toHaveProperty('paidElsewhere');
        expect(await resume(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: 0, twice: COUNT });
    });

    it('asks the same when the same list is started again instead', async () => {
        const { w, everyone, rows, jobId, unpaid } = await pausedWorld();
        await sendList(w, unpaid.slice(0, 10));

        expect(await sendList(w, rows)).toBe(jobId);
        expect(await statusOf(w, jobId)).toMatchObject({ running: false, paidElsewhere: { paid: 10 } });
        expect(tally(w.paid, everyone)).toEqual({ never: unpaid.length - 10, once: COUNT - unpaid.length + 10, twice: 0 });
    });

    it('asks again when the payments changed since the question was shown', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        await sendList(w, unpaid.slice(0, 10));
        const { paidElsewhere } = await statusOf(w, jobId);
        await sendList(w, unpaid.slice(10, 20));

        const asked = await resume(w, jobId, { id: paidElsewhere.id, choice: 'leaveOut' });
        expect(asked.paidElsewhere).toMatchObject({ paid: 20, rest: unpaid.length - 20 });
        expect(tally(w.paid, everyone).never).toBe(unpaid.length - 20);
    });
});

describe('a large send interrupted inside a group', () => {
    async function interrupted(change) {
        const w = await world({ sourceValue: 400_000_000 });
        const everyone = people(w.network, COUNT);
        const rows = rowsFor(everyone);
        const restore = change(w);
        await w.call('largeMultiSend.start', { chainId: 'dogecoin-regtest', from: w.own, feeRate: 2, rows });
        restore();
        const [record] = await jobRecords(w.vault);
        const { jobId, batches } = record.params.largeMultiSendJob;
        return { w, everyone, rows, jobId, first: rows.slice(0, batches[0].rowCount), state: batches[0].state };
    }
    const failing = (name, { after = false, when = () => true } = {}) => (w) => {
        const original = w.encoder[name];
        w.encoder[name] = async (...args) => {
            if (!when(...args)) return original(...args);
            if (after) await original(...args);
            throw new Error('fetch failed');
        };
        return () => { w.encoder[name] = original; };
    };
    const isReveal = (w) => { let sends = 0; return { when: () => { sends += 1; return sends === 3; }, w }; };

    it('sends only the others when the group had not paid anyone yet', async () => {
        const { w, everyone, jobId, first } = await interrupted(failing('spendP2sh'));
        expect(tally(w.paid, everyone)).toEqual({ never: COUNT, once: 0, twice: 0 });
        await sendList(w, first.slice(0, 50));

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({ paid: 50, rest: COUNT - 50, canSplit: true });
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('cannot split a group whose payment is signed, and leaves it out when all of it is paid', async () => {
        const { w, everyone, jobId, first, state } = await interrupted((world_) => (
            failing('broadcastTx', isReveal(world_))(world_)));
        expect(state).toBe('signed');
        await sendAnyway(w, first.slice(0, 50), 'sendUnclear');

        const asked = await resume(w, jobId);
        expect(asked.paidElsewhere).toMatchObject({ paid: 50, canSplit: false });
        await resume(w, jobId, { id: asked.paidElsewhere.id, choice: 'leaveOut' });
        expect(tally(w.paid, everyone)).toEqual({ never: COUNT - 50, once: 50, twice: 0 });

        await sendAnyway(w, first.slice(50), 'sendUnclear');
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('counts a signed payment that did go out instead of sending it again', async () => {
        const { w, everyone, jobId, first, state } = await interrupted((world_) => (
            failing('broadcastTx', { ...isReveal(world_), after: true })(world_)));
        expect(state).toBe('signed');
        expect(tally(w.paid, everyone).once).toBe(first.length);
        await sendAnyway(w, first, 'sendAll');
        await forgetRepeats(w);

        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT - first.length, twice: first.length });
        expect((await storedJob(w.vault, jobId)).batches[0].state).toBe('confirmed');
    });

    it('does not ask about a signed payment once it is found on the network', async () => {
        const { w, everyone, jobId, first } = await interrupted((world_) => (
            failing('broadcastTx', { ...isReveal(world_), after: true })(world_)));
        await sendAnyway(w, first.slice(0, 50), 'sendAll');
        await forgetRepeats(w);
        expect(await statusOf(w, jobId)).toMatchObject({ paidElsewhere: { paid: 50, canSplit: false } });

        expect(await statusOf(w, jobId, { check: true })).not.toHaveProperty('paidElsewhere');
        expect(await resume(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT - 50, twice: 50 });
    });

    it('counts a signed payment that went out when another send paid only people after it', async () => {
        const { w, everyone, rows, jobId, first } = await interrupted((world_) => (
            failing('broadcastTx', { ...isReveal(world_), after: true })(world_)));
        await sendList(w, rows.slice(first.length, first.length + 5));
        w.hooks.txStatus = () => ({ status: 'error' });
        await statusOf(w, jobId, { check: true });
        expect((await storedJob(w.vault, jobId)).batches[0].state).toBe('signed');

        w.hooks.txStatus = null;
        await statusOf(w, jobId, { check: true });
        const { left, people: groups } = await statusOf(w, jobId, { people: true });
        expect(left).toMatchObject({ own: first.length, paid: 5, unclear: 0, unpaid: COUNT - first.length - 5 });
        expect(groups.unpaid.some((row) => w.paid.has(row.address))).toBe(false);
        expect(await continueWithOthers(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('sends nothing when the network does not say whether a signed payment is out', async () => {
        const { w, everyone, jobId, first } = await interrupted((world_) => (
            failing('broadcastTx', isReveal(world_))(world_)));
        await sendAnyway(w, first, 'sendUnclear');
        const { paidElsewhere } = await statusOf(w, jobId);
        w.hooks.txStatus = () => ({ status: 'error' });

        const reply = await w.call('largeMultiSend.resume', { jobId, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });
        expect(reply.ok).toBe(false);
        expect(tally(w.paid, everyone).twice).toBe(0);
        expect(tally(w.paid, everyone).never).toBe(COUNT - first.length);
    });
});

// Rewrite a stored job the way the first version saved it: without the time a payment
// went out, the fee rate, or the full source record.
async function asSavedBefore(w, jobId, change = (batch) => batch) {
    for (const record of await jobRecords(w.vault)) {
        const job = record.params.largeMultiSendJob;
        if (job.jobId !== jobId) continue;
        const batches = job.batches.map(({ sentAt, commitHeld, ...batch }) => change(batch));
        await w.vault.pendingTxs.put({
            ...record,
            params: { ...record.params, largeMultiSendJob: { ...job, batches, feeRate: undefined, executionSource: undefined } },
        });
    }
}

describe('jobs saved by earlier versions', () => {
    it('finds the payments of a later list saved without send times', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        const secondId = await sendList(w, unpaid);
        await asSavedBefore(w, jobId);
        await asSavedBefore(w, secondId);

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({ paid: unpaid.length, unclear: 0, rest: 0 });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('resumes to its end when no other list paid anyone', async () => {
        const { w, everyone, jobId } = await pausedWorld();
        await asSavedBefore(w, jobId);

        expect(await resume(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('asks when an earlier list has no time that tells which payment came first', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        const earlierId = await sendList(w, unpaid);
        await asSavedBefore(w, earlierId, ({ indexerWaitSince, ...batch }) => batch);
        const [earlier] = (await jobRecords(w.vault)).filter((record) => record.params.largeMultiSendJob.jobId === earlierId);
        await w.vault.pendingTxs.put({ ...earlier, createdAt: '2020-01-01T00:00:00.000Z' });
        await asSavedBefore(w, jobId);
        const own = (await jobRecords(w.vault)).find((record) => record.params.largeMultiSendJob.jobId === jobId);
        delete own.params.largeMultiSendJob.asksAboutEarlier;
        await w.vault.pendingTxs.put(own);

        const asked = await resume(w, jobId);
        expect(asked.paidElsewhere).toMatchObject({ paid: 0, unclear: unpaid.length, rest: 0 });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });

        const sent = await resume(w, jobId, { id: asked.paidElsewhere.id, choice: 'sendUnclear' });
        expect(sent).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT - unpaid.length, twice: unpaid.length });
    });

    it('asks when the other record cannot be read', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        const secondId = await sendList(w, unpaid);
        await asSavedBefore(w, secondId, (batch) => ({ ...batch, actionString: 'SEND|unreadable' }));

        expect((await resume(w, jobId)).paidElsewhere).toMatchObject({ paid: 0, unclear: unpaid.length });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });
});

describe('the same list again after it stopped for good', () => {
    // Store the first group a list has yet to pay the way its run stores a stop.
    async function halt(w, jobId, stop) {
        const record = (await jobRecords(w.vault)).find((entry) => entry.params.largeMultiSendJob.jobId === jobId);
        const { largeMultiSendJob: job } = record.params;
        const at = job.batches.findIndex((batch) => batch.state === 'planned');
        const batches = job.batches.map((batch, i) => (i === at ? { ...batch, ...stop } : batch));
        await w.vault.pendingTxs.put({ ...record, params: { ...record.params, largeMultiSendJob: { ...job, batches } } });
    }
    const taken = { state: 'stopped', stopReason: 'set-aside-coin-taken' };
    const refused = {
        state: 'failed', failedReason: 'invalid: insufficient funds', creditedLegs: 0,
        signedHex: 'aa', txids: ['ab'.repeat(32)], indexerCarrierBlock: 5,
    };

    it.each([['stopped', taken], ['refused', refused]])('pays everybody when a list of one group was %s', async (_name, stop) => {
        const w = await world({ sourceValue: 400_000_000 });
        const everyone = people(w.network, 20);
        const rows = rowsFor(everyone);
        const jobId = await startAndPause(w, rows, { atGroup: 1 });
        await halt(w, jobId, stop);

        const again = await sendList(w, rows);
        expect(again).not.toBe(jobId);
        expect(await statusOf(w, again)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: 20, twice: 0 });
    });

    it.each([['stopped', taken], ['refused', refused]])('asks who was paid first when a longer list was %s', async (_name, stop) => {
        const { w, everyone, rows, jobId, unpaid } = await pausedWorld();
        await halt(w, jobId, stop);

        const again = await sendList(w, rows);
        expect(await statusOf(w, again)).toMatchObject({ running: false, paidElsewhere: { paid: COUNT - unpaid.length, unclear: 0, rest: unpaid.length } });
        // The page offers the list that can go on, not the stopped one.
        expect((await w.call('largeMultiSend.list', {})).result.jobs.map((job) => job.jobId)).toEqual([again, jobId]);
        expect(await sendList(w, rows)).toBe(again);
        expect(await continueWithOthers(w, again)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: COUNT, twice: 0 });
    });

    it('asks about a group that may have been paid', async () => {
        const { w, everyone, rows, jobId, unpaid } = await pausedWorld();
        await halt(w, jobId, { state: 'stopped', stopReason: 'evicted-input-unchecked', signedHex: 'aa', txids: ['ab'.repeat(32)] });
        const again = await sendList(w, rows);
        const { paidElsewhere } = await statusOf(w, again);
        expect(paidElsewhere.unclear).toBeGreaterThan(0);
        expect(paidElsewhere.unclear + paidElsewhere.rest).toBe(unpaid.length);
        expect(tally(w.paid, everyone).never).toBe(unpaid.length);
    });
});

describe('ending a paused large send', () => {
    it('sends nothing more, leaves the list and cannot be resumed', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        expect(await w.call('largeMultiSend.end', { jobId })).toMatchObject({ ok: true });

        expect((await w.call('largeMultiSend.list', {})).result.jobs).toEqual([]);
        await w.call('largeMultiSend.resume', { jobId });
        expect(tally(w.paid, everyone).never).toBe(unpaid.length);
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'stopped', stoppedReason: 'ended-by-owner' });
    });

    it('starts the same list over when nothing was signed before it ended', async () => {
        const w = await world({ sourceValue: 90_000_000 });
        const everyone = people(w.network, 40);
        const jobId = await startAndPause(w, rowsFor(everyone), { atGroup: 1 });
        await w.call('largeMultiSend.end', { jobId });

        await sendList(w, rowsFor(everyone));
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: 40, twice: 0 });
        expect((await storedJob(w.vault, jobId)).endedAt).toBeUndefined();
    });

    it('refuses while the send is running', async () => {
        const { w, jobId } = await pausedWorld();
        let release;
        const reached = new Promise((seen) => {
            w.hooks.beforeCarrier = () => new Promise((go) => { release = go; seen(); });
        });
        const running = w.call('largeMultiSend.resume', { jobId });
        await reached;
        w.hooks.beforeCarrier = null;
        expect(await w.call('largeMultiSend.end', { jobId })).toMatchObject({ ok: false });
        release();
        await running;
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'complete' });
    });
});
