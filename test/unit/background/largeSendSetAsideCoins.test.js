// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The coins an unfinished large send set aside stay out of every other send.

import { describe, expect, it, vi } from 'vitest';
import { prebuiltPsbtFromComposed } from '../../../packages/core/src/flows/prebuiltPsbtFromComposed.js';
import {
    CHAIN, chainRegistry, jobRecords, people, rowsFor, sendList, startAndPause, statusOf, storedJob, tally, world,
} from '../../helpers/largeSendWorld.js';

const point = (coin) => `${String(coin.txid).toLowerCase()}:${coin.vout}`;
const TICK = chainRegistry.get(CHAIN).nativeTicker ?? 'DOGE';

const setAsideOf = async (w, jobId) => (await storedJob(w.vault, jobId)).batches
    .filter((batch) => batch.state === 'planned')
    .map((batch) => point(batch.fundingOutpoint));

const freeCoins = async (w) => (await w.encoder.getUTXOs()).utxos;
const sum = (coins) => coins.reduce((total, coin) => total + coin.value, 0);

function payment(w, sats, extra = {}) {
    const [to] = people(w.network, 1, 9_000);
    return { chainId: CHAIN, from: w.from, to, tick: TICK, amount: (sats / 1e8).toFixed(8), ...extra };
}

async function send(w, sats, extra) {
    const request = payment(w, sats, extra);
    const composed = await w.call('action.composeForConfirm', request);
    if (!composed.ok) return composed;
    return w.call('action.send', { ...request, prebuiltPsbt: prebuiltPsbtFromComposed(composed.result) });
}

async function pausedWorld({ sourceValue = 60_000_000, count = 500 } = {}) {
    const w = await world({ sourceValue });
    const everyone = people(w.network, count);
    const jobId = await startAndPause(w, rowsFor(everyone));
    const setAside = await setAsideOf(w, jobId);
    expect(setAside.length).toBeGreaterThan(0);
    return { w, everyone, jobId, setAside };
}

// Everything at the address is set aside: the free coins are spent first.
async function withNothingFree(w, setAside) {
    const free = (await freeCoins(w)).filter((coin) => !setAside.includes(point(coin)));
    const elsewhere = (await freeCoins(w)).filter((coin) => setAside.includes(point(coin)));
    w.encoder.getUTXOs = async () => ({ utxos: elsewhere });
    return free;
}

describe('coins an unfinished large send set aside', () => {
    it('stay out of an ordinary send, which takes the other coins', async () => {
        const { w, everyone, jobId, setAside } = await pausedWorld();

        expect(await send(w, 1_000_000)).toMatchObject({ ok: true });
        expect(w.selections.at(-1).picked.some((coin) => setAside.includes(coin))).toBe(false);

        await w.call('largeMultiSend.resume', { jobId });
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone)).toEqual({ never: 0, once: everyone.length, twice: 0 });
    });

    it('are marked in the coin list of the send page until the large send is over', async () => {
        const { w, jobId, setAside } = await pausedWorld();
        w.sdk.getUTXOs = w.encoder.getUTXOs;
        const marked = async () => (await w.call('utxos.address', { chainId: CHAIN, address: w.from.address })).result.utxos
            .filter((coin) => coin.setAside).map(point).sort();

        expect(await marked()).toEqual([...setAside].sort());
        await w.call('largeMultiSend.end', { jobId });
        expect(await marked()).toEqual([]);
    });

    it('stay out of an action that is built only when it is signed', async () => {
        const { w, setAside } = await pausedWorld();

        expect(await w.call('action.send', payment(w, 1_000_000))).toMatchObject({ ok: true });
        expect(w.selections.at(-1).picked.some((coin) => setAside.includes(coin))).toBe(false);

        await withNothingFree(w, setAside);
        const builds = w.selections.length;
        const refused = await w.call('action.send', payment(w, 100_000));
        expect(refused.error).toMatchObject({ name: 'CoinsHeldError' });
        expect(refused.error.message).toMatch(/^Every coin at this address is set aside for an unfinished large send\./);
        expect(w.selections).toHaveLength(builds);
    });

    it('stay out while the large send is running', async () => {
        const w = await world({ sourceValue: 60_000_000 });
        const everyone = people(w.network, 500);
        let builds = 0;
        let answer;
        let held;
        w.hooks.beforeCarrier = async () => {
            builds += 1;
            if (builds !== 2) return;
            const [record] = await jobRecords(w.vault);
            held = record.params.largeMultiSendJob.batches.filter((batch) => batch.state === 'planned')
                .map((batch) => point(batch.fundingOutpoint));
            answer = await send(w, 1_000_000);
        };
        const jobId = await sendList(w, rowsFor(everyone));

        expect(answer).toMatchObject({ ok: true });
        expect(held.length).toBeGreaterThan(0);
        expect(w.selections.at(-1).picked.some((coin) => held.includes(coin))).toBe(false);
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, everyone).once).toBe(500);
    });

    it('are not taken by a second large send', async () => {
        const { w, everyone, jobId, setAside } = await pausedWorld();
        const others = people(w.network, 40, 5_000);
        await sendList(w, rowsFor(others));

        expect(w.selections.at(-1).picked.some((coin) => setAside.includes(coin))).toBe(false);
        await w.call('largeMultiSend.resume', { jobId });
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'complete' });
        expect(tally(w.paid, [...everyone, ...others])).toEqual({ never: 0, once: 540, twice: 0 });
    });

    it('say why and what to do when no other coin is left', async () => {
        const { w, setAside } = await pausedWorld();
        await withNothingFree(w, setAside);

        const refused = await w.call('action.composeForConfirm', payment(w, 100_000));
        expect(refused).toMatchObject({ ok: false, error: { name: 'CoinsHeldError' } });
        expect(refused.error.message).toBe('Every coin at this address is set aside for an unfinished large send. '
            + 'Open Large Send to finish or end it, then try again.');
        expect((await w.call('action.quoteMaxSendable', payment(w, 100_000))).result)
            .toMatchObject({ coinsHeld: true, heldForLargeSend: true });
    });

    it('refuse coins the person picked themselves, before anything is built', async () => {
        const { w, setAside } = await pausedWorld();
        const picked = (await freeCoins(w)).filter((coin) => setAside.includes(point(coin)));
        const builds = w.selections.length;

        const refused = await w.call('action.composeForConfirm', payment(w, 100_000, { utxos: picked }));
        expect(refused.error).toMatchObject({ name: 'CoinsHeldError' });
        expect(refused.error.message).toMatch(/^A coin this transaction needs is set aside for an unfinished large send\./);
        expect(w.selections).toHaveLength(builds);
    });

    it('explain a send that the other coins do not cover', async () => {
        const { w, setAside } = await pausedWorld();
        const free = (await freeCoins(w)).filter((coin) => !setAside.includes(point(coin)));
        const build = w.encoder.createTx;
        w.encoder.createTx = async (params) => {
            if (params.customOutputs && sum(params.utxos) < params.customOutputs.reduce((s, o) => s + Number(o.value), 0)) {
                throw Object.assign(new Error('Encoder RPC error: insufficient funds'), {
                    code: 'ENCODER_RPC_ERROR',
                    details: { context: {
                        reason: 'INSUFFICIENT_FUNDS', available: sum(params.utxos), fee: 1_000,
                        outputs: params.customOutputs.reduce((s, o) => s + Number(o.value), 0),
                    } },
                });
            }
            return build(params);
        };

        const short = await w.call('action.composeForConfirm', payment(w, sum(free) + 100_000));
        expect(short.error).toMatchObject({ name: 'CoinsHeldError' });
        expect(short.error.message).toMatch(/^This is more than the free coins at this address\./);
        const chosen = await w.call('action.composeForConfirm', payment(w, sum(free) + 100_000, { utxos: free }));
        expect(chosen.ok).toBe(false);
        expect(chosen.error.name).not.toBe('CoinsHeldError');
        const beyond = await w.call('action.composeForConfirm', payment(w, 900_000_000));
        expect(beyond.error.name).not.toBe('CoinsHeldError');
    });

    it('leave the balance a form offers, and the balance says so', async () => {
        const { w, setAside } = await pausedWorld();
        const all = await freeCoins(w);
        const free = all.filter((coin) => !setAside.includes(point(coin)));
        w.sdk.getBalances = async () => ({ total: 0, data: [] });
        w.sdk.getAddress = async () => ({ address: w.own, balances: { confirmed: String(sum(all) / 1e8) } });
        const { result } = await w.call('balances.address', { chainId: CHAIN, address: w.own });
        expect(result.native).toMatchObject({ quantity: String(sum(free)), heldForLargeSend: true });
    });
});

describe('releasing the coins', () => {
    const heldBack = async (w) => {
        const before = (await freeCoins(w)).length;
        const captured = [];
        const build = w.encoder.createTx;
        w.encoder.createTx = async (params) => { captured.push(params.utxos ?? null); return build(params); };
        await w.call('action.composeForConfirm', payment(w, 100_000));
        w.encoder.createTx = build;
        return captured[0] === null ? 0 : before - captured[0].length;
    };

    it('happens when the send completes', async () => {
        const { w, jobId } = await pausedWorld();
        expect(await heldBack(w)).toBeGreaterThan(0);
        await w.call('largeMultiSend.resume', { jobId });
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'complete' });
        expect(await heldBack(w)).toBe(0);
    });

    it('happens when its owner ends it', async () => {
        const { w, jobId } = await pausedWorld();
        await w.call('largeMultiSend.end', { jobId });
        expect(await heldBack(w)).toBe(0);
    });

    it.each(['stopped', 'failed', 'needs-attention'])('happens when a group reads %s', async (state) => {
        const { w } = await pausedWorld();
        const [record] = await jobRecords(w.vault);
        const job = record.params.largeMultiSendJob;
        job.batches[1] = { ...job.batches[1], state };
        await w.vault.pendingTxs.put(record);
        expect(await heldBack(w)).toBe(0);
    });

    it('happens for the groups another list paid', async () => {
        const { w, everyone, jobId } = await pausedWorld({ count: 800, sourceValue: 400_000_000 });
        const before = (await setAsideOf(w, jobId)).length;
        expect(before).toBeGreaterThan(1);
        const open = rowsFor(everyone).filter((row) => !w.paid.has(row.address));
        await sendList(w, open);
        const { paidElsewhere } = await statusOf(w, jobId);
        await w.call('largeMultiSend.resume', { jobId, answer: { id: paidElsewhere.id, choice: 'leaveOut' } });
        expect(await heldBack(w)).toBe(0);
    });

    it('happens when the wallet of the send is gone', async () => {
        const { w } = await pausedWorld();
        const [record] = await jobRecords(w.vault);
        record.params.largeMultiSendJob.walletId = 'removed-wallet';
        await w.vault.pendingTxs.put(record);
        expect(await heldBack(w)).toBe(0);
    });
});

describe('a large send whose set-aside coin was spent elsewhere', () => {
    // Another device with the same key spends the coin, so this wallet never saw it.
    async function spendElsewhere(w, jobId) {
        const [coin] = await setAsideOf(w, jobId);
        const list = w.encoder.getUTXOs;
        w.encoder.getUTXOs = async () => ({
            utxos: (await list()).utxos.filter((entry) => point(entry) !== coin),
        });
        const build = w.encoder.createTx;
        w.encoder.createTx = async (params) => {
            if ((params.utxos ?? []).some((entry) => point(entry) === coin)) {
                throw new Error('Encoder RPC error: options.exactInputs names 1 outpoint(s) that are spent or unknown');
            }
            return build(params);
        };
        return coin;
    }

    it('says when it is opened that it cannot go on', async () => {
        const { w, everyone, jobId } = await pausedWorld();
        expect(await statusOf(w, jobId, { check: true })).not.toHaveProperty('coinTaken');
        await spendElsewhere(w, jobId);
        expect(await statusOf(w, jobId, { check: true })).toMatchObject({ state: 'running', coinTaken: true });
        expect(await statusOf(w, jobId)).toMatchObject({ coinTaken: true, left: { paid: 0, unclear: 0, unpaid: everyone.filter((to) => !w.paid.has(to)).length } });
    });

    it('stops for good when it is resumed anyway', async () => {
        const { w, everyone, jobId } = await pausedWorld();
        const paidBefore = tally(w.paid, everyone);
        await spendElsewhere(w, jobId);
        vi.useFakeTimers({ toFake: ['setTimeout', 'Date'], shouldAdvanceTime: true, advanceTimeDelta: 5_000 });
        try {
            expect(await w.call('largeMultiSend.resume', { jobId })).toMatchObject({ ok: true });
        } finally { vi.useRealTimers(); }
        const { people: named, ...stopped } = await statusOf(w, jobId, { people: true });
        const unpaid = everyone.filter((to) => !w.paid.has(to));
        expect(stopped).toMatchObject({ state: 'stopped', stoppedReason: 'set-aside-coin-taken', left: { paid: 0, unclear: 0, unpaid: unpaid.length } });
        expect(named.unpaid.map((row) => row.address)).toEqual(unpaid);
        expect(tally(w.paid, everyone)).toEqual(paidBefore);
    });

    it('stays paused when the coin list cannot be read', async () => {
        const { w, jobId } = await pausedWorld();
        await spendElsewhere(w, jobId);
        w.encoder.getUTXOs = async () => { throw new Error('fetch failed'); };
        expect(await statusOf(w, jobId, { check: true })).not.toHaveProperty('coinTaken');
        expect((await w.call('largeMultiSend.resume', { jobId })).ok).toBe(false);
        expect(await statusOf(w, jobId)).toMatchObject({ state: 'running' });
    });
});
