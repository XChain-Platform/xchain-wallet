// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The page of a large send names who is paid, who is unclear and who is not paid
// yet, and the list it saves pays the rest without paying anyone twice.

import { describe, expect, it } from 'vitest';
import { parseSendCsv, paymentsCsv } from '../../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';
import {
    CHAIN, chainRegistry, people, rowsFor, sendList, startAndPause, statusOf, storedJob, tally, world,
} from '../../helpers/largeSendWorld.js';

const key = ({ address, tick, amount }) => `${address} ${tick} ${amount}`;
const keys = (rows) => rows.map(key).sort();

async function pausedWorld(rowsOf = rowsFor) {
    const w = await world({ sourceValue: 400_000_000 });
    const everyone = people(w.network, 400);
    const rows = rowsOf(everyone);
    const jobId = await startAndPause(w, rows);
    const unpaid = rows.filter((row) => !w.paid.has(row.address));
    expect(unpaid.length).toBeGreaterThan(20);
    return { w, everyone, rows, jobId, unpaid };
}

// Hold the next send of `rows` open before its first group is built.
async function sendingNow(w, rows) {
    let go;
    let fail;
    const reached = new Promise((seen) => {
        w.hooks.beforeCarrier = () => new Promise((resolve, reject) => { go = resolve; fail = reject; seen(); });
    });
    const done = w.call('largeMultiSend.start', { chainId: CHAIN, from: w.own, feeRate: 2, rows });
    await reached;
    w.hooks.beforeCarrier = null;
    return {
        finish: async () => { go(); expect((await done).ok).toBe(true); },
        stop: async () => { fail(new Error('the encoder is away')); await done; },
    };
}

function read(csv) {
    const parsed = parseSendCsv(csv, { chain: chainRegistry.get(CHAIN), defaultTick: 'DOGE', divisibilityByTick: { XCHAIN: 8, DOGE: 8 } });
    expect(parsed.invalid).toEqual([]);
    return parsed.rows.map(({ address, tick, amount }) => ({ address, tick, amount }));
}

describe('who a large send has not paid yet', () => {
    it('names the same people as its counts, and keeps the names out of the followed status', async () => {
        const { w, rows, jobId, unpaid } = await pausedWorld();
        await sendList(w, unpaid.slice(0, 7));

        const status = await statusOf(w, jobId);
        expect(status.people).toBeUndefined();
        expect(status.left).toEqual({
            own: rows.length - unpaid.length, paid: 7, coming: 0, unclear: 0, unpaid: unpaid.length - 7,
        });
        expect(status.paidElsewhere).toMatchObject({ paid: 7, rest: unpaid.length - 7 });
        const { people: named } = await statusOf(w, jobId, { people: true });
        expect(keys([...named.own, ...named.paid, ...named.unpaid])).toEqual(keys(rows));
        expect(named.own.every((row) => w.paid.has(row.address))).toBe(true);
        expect(keys(named.paid)).toEqual(keys(unpaid.slice(0, 7)));
        expect(keys(named.unpaid)).toEqual(keys(unpaid.slice(7)));
        expect(named.unclear).toEqual([]);
    });

    it('has a list after the end that pays everybody once', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        await sendList(w, unpaid.slice(0, 7));
        expect((await w.call('largeMultiSend.end', { jobId })).ok).toBe(true);

        const ended = await statusOf(w, jobId, { people: true });
        expect(ended).toMatchObject({ state: 'stopped', left: { paid: 7, coming: 0, unpaid: unpaid.length - 7 } });
        expect(Object.values(ended.left).reduce((sum, count) => sum + count, 0)).toBe(everyone.length);
        expect(keys(ended.people.unpaid)).toEqual(keys(unpaid.slice(7)));
        await sendList(w, read(paymentsCsv(ended.people.unpaid)));

        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: everyone.length, twice: 0 });
        expect((await statusOf(w, jobId)).left).toMatchObject({ paid: unpaid.length, coming: 0, unpaid: 0 });
    });

    it('keeps both payments of a person listed twice', async () => {
        const { w, jobId, unpaid } = await pausedWorld((all) => {
            const rows = rowsFor(all);
            return [...rows, { ...rows.at(-1), amount: '9' }];
        });
        await w.call('largeMultiSend.end', { jobId });
        const ended = await statusOf(w, jobId, { people: true });
        expect(keys(read(paymentsCsv(ended.people.unpaid)))).toEqual(keys(unpaid));
        expect(ended.people.unpaid.filter((row) => row.address === unpaid.at(-1).address)).toHaveLength(2);
    });

    it.each([['paused', false], ['ended', true]])(
        'never calls people paid whom a running send still has to pay: a %s send', async (_name, ended) => {
            const { w, everyone, rows, jobId, unpaid } = await pausedWorld();
            if (ended) await w.call('largeMultiSend.end', { jobId });
            const waiting = unpaid.slice(0, 12);
            const other = await sendingNow(w, waiting);

            const during = await statusOf(w, jobId, { people: true });
            expect(during.left).toMatchObject({ paid: 0, coming: 12, unpaid: unpaid.length - 12 });
            expect(keys(during.people.coming)).toEqual(keys(waiting));
            expect(during.people.unpaid.some((row) => waiting.some((one) => key(one) === key(row)))).toBe(false);
            expect(Object.values(during.left).reduce((sum, count) => sum + count, 0)).toBe(rows.length);
            if (!ended) expect(during.paidElsewhere).toMatchObject({ paid: 0, coming: 12, rest: unpaid.length - 12 });

            await other.stop();
            expect(waiting.some((row) => w.paid.has(row.address))).toBe(false);
            const after = await statusOf(w, jobId, { people: true });
            expect(after).not.toHaveProperty('paidElsewhere');
            expect(keys(after.people.unpaid)).toEqual(keys(unpaid));
            if (ended) {
                expect(after.left).toMatchObject({ paid: 0, coming: 0, unclear: 0, unpaid: unpaid.length });
                await sendList(w, read(paymentsCsv(after.people.unpaid)));
            } else await w.call('largeMultiSend.resume', { jobId });
            expect(tally(w.paid, everyone)).toEqual({ never: 0, once: everyone.length, twice: 0 });
        });

    it('asks who was paid when the same file is loaded after the end, and pays only the others', async () => {
        const { w, everyone, rows, jobId, unpaid } = await pausedWorld();
        expect((await w.call('largeMultiSend.end', { jobId })).ok).toBe(true);
        expect((await w.call('largeMultiSend.list', {})).result.jobs).toEqual([]);

        const again = await sendList(w, rows);
        expect(again).not.toBe(jobId);
        const { paidElsewhere } = await statusOf(w, again);
        expect(paidElsewhere).toMatchObject({ paid: rows.length - unpaid.length, coming: 0, unclear: 0, rest: unpaid.length });
        await w.call('largeMultiSend.resume', { jobId: again, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: everyone.length, twice: 0 });
    });

    it('learns from the network what happened to a payment that was out when the send ended', async () => {
        const { w, rows, jobId, unpaid } = await pausedWorld();
        const record = (await w.vault.pendingTxs.list()).find((entry) => entry.params?.largeMultiSendJob?.jobId === jobId);
        const job = await storedJob(w.vault, jobId);
        // Its last group was seen in a block, but the send ended before the indexer named it.
        await w.vault.pendingTxs.put({
            ...record,
            params: {
                ...record.params,
                largeMultiSendJob: {
                    ...job,
                    batches: job.batches.map(({ creditedLegs, indexerCarrierBlock, ...batch }) => (
                        batch.state === 'confirmed' ? { ...batch, state: 'broadcast' } : batch)),
                },
            },
        });
        await w.call('largeMultiSend.end', { jobId });
        const own = rows.length - unpaid.length;
        expect((await statusOf(w, jobId)).left).toMatchObject({ own: 0, unclear: own, unpaid: unpaid.length });
        await statusOf(w, jobId, { check: true });
        expect((await statusOf(w, jobId)).left).toMatchObject({ own, unclear: 0, unpaid: unpaid.length });
    });

    it('counts a payment of a stopped send as paid, not as waiting, once the network shows it', async () => {
        const { w, jobId, unpaid } = await pausedWorld();
        const other = await sendList(w, unpaid.slice(0, 12));
        const record = (await w.vault.pendingTxs.list()).find((entry) => entry.params?.largeMultiSendJob?.jobId === other);
        const job = await storedJob(w.vault, other);
        await w.vault.pendingTxs.put({
            ...record,
            params: {
                ...record.params,
                largeMultiSendJob: { ...job, batches: job.batches.map((batch) => ({ ...batch, state: 'needs-attention' })) },
            },
        });
        expect((await statusOf(w, jobId)).left).toMatchObject({ paid: 0, coming: 0, unclear: 12 });
        await statusOf(w, jobId, { check: true });
        const read = await statusOf(w, jobId);
        expect(read.left).toMatchObject({ paid: 12, coming: 0, unclear: 0 });
        expect(read.paidElsewhere).toMatchObject({ paid: 12, coming: 0, unclear: 0 });
    });

    it('counts the payments of a running send as paid once they are out', async () => {
        const { w, jobId, unpaid } = await pausedWorld();
        const other = await sendingNow(w, unpaid.slice(0, 12));
        expect((await statusOf(w, jobId)).left).toMatchObject({ paid: 0, coming: 12 });
        await other.finish();
        expect((await statusOf(w, jobId)).left).toMatchObject({ paid: 12, coming: 0 });
    });

    it('can end a send whose only groups left are gone from the network', async () => {
        const { w, rows, jobId } = await pausedWorld();
        const record = (await w.vault.pendingTxs.list()).find((entry) => entry.params?.largeMultiSendJob?.jobId === jobId);
        const job = await storedJob(w.vault, jobId);
        const gone = { state: 'broadcast', signedHex: '00', txid: 'c'.repeat(64), txids: ['c'.repeat(64)], absentTxid: 'c'.repeat(64) };
        await w.vault.pendingTxs.put({
            ...record,
            params: {
                ...record.params,
                largeMultiSendJob: { ...job, batches: job.batches.map((batch) => (batch.state === 'planned' ? { ...batch, ...gone } : batch)) },
            },
        });
        const before = await statusOf(w, jobId);
        expect(before.batches.filter((batch) => batch.missing)).not.toHaveLength(0);
        expect((await w.call('largeMultiSend.end', { jobId })).ok).toBe(true);
        const ended = await statusOf(w, jobId, { people: true });
        expect(ended.state).toBe('stopped');
        // Nobody of a payment that was once out is offered as unpaid.
        expect(ended.left.unpaid).toBe(0);
        expect(ended.left.own + ended.left.unclear).toBe(rows.length);
    });

    it('never calls people unpaid whose payment is signed and may be out', async () => {
        const { w, rows, jobId, unpaid } = await pausedWorld();
        const record = (await w.vault.pendingTxs.list()).find((entry) => entry.params?.largeMultiSendJob?.jobId === jobId);
        const job = await storedJob(w.vault, jobId);
        const next = job.batches.find((batch) => batch.state === 'planned');
        await w.vault.pendingTxs.put({
            ...record,
            params: {
                ...record.params,
                largeMultiSendJob: {
                    ...job,
                    batches: job.batches.map((batch) => (batch === next
                        ? { ...batch, state: 'signed', signedHex: '00', txid: 'c'.repeat(64), txids: ['c'.repeat(64)] } : batch)),
                },
            },
        });
        await w.call('largeMultiSend.end', { jobId });
        const ended = await statusOf(w, jobId, { people: true });
        expect(ended.left.unpaid).toBe(unpaid.length - next.rowCount);
        expect(ended.left.own + ended.left.unclear + ended.left.unpaid).toBe(rows.length);
        const unclear = new Set(ended.people.unclear.map(key));
        const signedNow = keys(unpaid).filter((entry) => unclear.has(entry));
        expect(signedNow).toHaveLength(next.rowCount);
        expect(ended.people.unpaid.some((row) => unclear.has(key(row)))).toBe(false);
    });

    it('names a person listed twice as left out once when another list paid them once', async () => {
        const { w, jobId, unpaid } = await pausedWorld((all) => {
            const rows = rowsFor(all);
            return [...rows, { ...rows.at(-1) }];
        });
        const elsewhere = [...unpaid.slice(0, 6), unpaid.at(-1)];
        await sendList(w, elsewhere);
        const { paidElsewhere } = await statusOf(w, jobId);
        await w.call('largeMultiSend.resume', { jobId, feeRate: 2, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });

        const done = await statusOf(w, jobId, { people: true });
        expect(done).toMatchObject({ state: 'complete', leftOut: 7 });
        expect(keys(done.people.leftOut)).toEqual(keys(elsewhere));
        expect(w.paid.get(unpaid.at(-1).address)).toHaveLength(2);
    });

    it('counts and names the people it left out once it is finished', async () => {
        const { w, everyone, jobId, unpaid } = await pausedWorld();
        await sendList(w, unpaid.slice(0, 7));
        const { paidElsewhere } = await statusOf(w, jobId);
        await w.call('largeMultiSend.resume', { jobId, feeRate: 2, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });

        const done = await statusOf(w, jobId, { people: true });
        expect(done).toMatchObject({ state: 'complete', leftOut: 7 });
        expect(keys(done.people.leftOut)).toEqual(keys(unpaid.slice(0, 7)));
        expect(done.batches.reduce((sum, batch) => sum + (batch.state === 'skipped' ? 0 : batch.rowCount), 0)).toBe(everyone.length - 7);
    });
});
