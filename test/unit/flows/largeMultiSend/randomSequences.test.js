// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Random sequences of everything that decides who a Large Send pays, against a node
// that counts what each person got. Two things must hold in every one of them:
// nobody is paid by two sends unless a question named that person and that other
// send, and nobody is counted as paid while no payment to them is out or being made.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));
// Two people in a group, so a short list still has several of them.
vi.mock('../../../../packages/core/src/flows/sendBatchCapacity.js', async (original) => ({
    ...await original(), sendBatchCapacity: () => ({ carrier: 'data', maxBytes: 52 }),
}));

import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createPendingTx } from '../../../../packages/core/src/schemas/pendingTx.js';
import {
    handleLargeMultiSendEnd, handleLargeMultiSendResume, handleLargeMultiSendStart, handleLargeMultiSendStatus,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { sendLegsOf } from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { createFakeUtxoChain } from './fakeUtxoChain.js';

const SEQUENCES = 600;
const STEPS = 14;
const SOURCE = Object.freeze({
    id: 'address-1', accountId: 'account-1', address: 'nZrandomSource', publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/44'/1'/0'/0/0", source: 'hd', signerId: null,
});
const PEOPLE = Array.from({ length: 10 }, (_unused, i) => `nZperson${String(i).padStart(2, '0')}`);
const NEVER = new Promise(() => {});
const chainRegistry = defaultRegistry();

function randomFrom(seed) {
    let state = seed;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

class Sequence {
    constructor(seed) {
        this.random = randomFrom(seed);
        this.records = new Map();
        this.wrong = [];
        this.seen = { questions: 0, paidAgain: 0, dropped: 0, reloads: 0, single: 0 };
        this.mining = true;
        this.calm = false;
        this.holds = [];
        this.lists = [];
        this.chain = createFakeUtxoChain({
            source: SOURCE, sourceValue: 1_000_000_000, autoMine: false,
            laneOf: () => (seed % 3 === 0 ? 'P2SH' : 'OP_RETURN'),
        });
        this.open();
    }

    chance(share) { return this.random() < share; }

    pick(list) { return list[Math.floor(this.random() * list.length)]; }

    /** Open the wallet anew. Whatever the last one was doing never comes back. */
    open() {
        if (this.wallet) this.wallet.alive = false;
        const wallet = { alive: true };
        const { records } = this;
        const pendingTxs = {
            get: async (id) => structuredClone(records.get(id) ?? null),
            list: async () => [...records.values()].map((record) => structuredClone(record)),
            put: async (record) => { if (wallet.alive) records.set(record.id, structuredClone(record)); },
            delete: async (id) => { if (wallet.alive) records.delete(id); },
        };
        const whileOpen = (run) => async (...args) => (wallet.alive ? run(...args) : NEVER);
        const { chain } = this;
        const encoder = Object.fromEntries(Object.entries(chain.encoder).map(([name, run]) => [name, whileOpen(run)]));
        encoder.createTx = whileOpen(async (params) => {
            if (!params.customOutputs) await this.mishap(wallet);
            return chain.encoder.createTx(params);
        });
        encoder.spendP2sh = whileOpen(async (params) => {
            await this.mishap(wallet);
            return chain.encoder.spendP2sh(params);
        });
        encoder.getTxBlock = whileOpen(async (txid) => {
            if (this.mining) chain.mineAll();
            return chain.encoder.getTxBlock(txid);
        });
        encoder.broadcastTx = whileOpen(async (hex) => {
            const lost = this.calm ? 1 : this.random();
            if (lost < 0.05) throw new Error('fetch failed');
            const answer = await chain.encoder.broadcastTx(hex);
            this.accepted(answer.txid);
            if (lost < 0.1) throw new Error('fetch failed');
            return answer;
        });
        const sdk = Object.create(chain.sdk, { encoder: { value: encoder } });
        const vault = {
            pendingTxs,
            addresses: { findBy: async (field, value) => (field === 'address' && value === SOURCE.address ? [SOURCE] : []) },
            accounts: { get: async () => ({ id: 'account-1', walletId: 'wallet-1' }) },
            settings: { get: async () => ({}) },
        };
        wallet.deps = {
            vault, chainRegistry, sdkRegistry: { get: () => sdk }, signer: { ...chain.signer, kind: 'ledger' },
        };
        this.wallet = wallet;
    }

    // Let a build fail, or keep it waiting so its list stays in the middle of a run.
    async mishap(wallet) {
        if (this.calm) return;
        const what = this.random();
        if (what < 0.18) throw new Error('fetch failed');
        if (what < 0.36) await new Promise((resolve) => { this.holds.push(resolve); });
        if (!wallet.alive) await NEVER;
    }

    jobs() {
        return [...this.records.values()].filter((record) => record.params?.largeMultiSendJob);
    }

    /** Every payment on the network now, with the send that made it. */
    payments() {
        const senders = new Map();
        for (const record of this.jobs()) {
            for (const batch of record.params.largeMultiSendJob.batches) for (const txid of batch.txids ?? []) senders.set(txid, record.id);
        }
        return [...this.chain.txs.values()]
            .filter((tx) => tx.role === 'carrier' || tx.role === 'reveal')
            .flatMap((tx) => sendLegsOf(tx.action).map(({ address }) => ({
                person: address, txid: tx.txid, sender: tx.sender ?? senders.get(tx.txid),
            })));
    }

    // Whether one send's owner answered a question about what another paid a person.
    named(asked, other, person) {
        const settled = this.records.get(asked)?.params?.largeMultiSendJob?.settledPayments?.[other] ?? {};
        return Object.keys(settled).some((key) => key.includes(`"${person}"`));
    }

    accepted(txid) {
        const all = this.payments();
        for (const mine of all.filter((payment) => payment.txid === txid)) {
            for (const other of all.filter((payment) => payment.person === mine.person && payment.txid !== txid)) {
                const known = mine.sender !== other.sender && (this.named(mine.sender, other.sender, mine.person)
                    || this.named(other.sender, mine.sender, mine.person));
                if (known) this.seen.paidAgain += 1;
                else this.wrong.push(`${mine.person} was paid twice and no question named it`);
            }
        }
    }

    async done(promise) {
        let answer;
        const settled = Promise.resolve(promise).then((value) => { answer = { value }; }, (error) => { answer = { error }; });
        for (let i = 0; i < 40 && !answer; i += 1) await vi.advanceTimersByTimeAsync(5_000);
        if (answer) await settled;
        return answer;
    }

    call(handler, request) {
        return this.done(handler({ walletId: 'wallet-1', ...request }, this.wallet.deps));
    }

    async status(jobId) {
        return (await this.call(handleLargeMultiSendStatus, { jobId, check: true }))?.value ?? null;
    }

    async paused() {
        const found = [];
        for (const record of this.jobs()) {
            const { jobId } = record.params.largeMultiSendJob;
            const status = await this.status(jobId);
            if (status?.state === 'running' && !status.running) found.push({ jobId, record: this.records.get(record.id), status });
        }
        return found;
    }

    // Count the people left on one list whom another send really paid or is paying.
    async covered(record) {
        const covered = new Set(this.payments().filter(({ sender }) => sender !== record.id).map(({ person }) => person));
        for (const other of this.jobs()) {
            const job = other.params.largeMultiSendJob;
            if (other.id === record.id || !(await this.status(job.jobId))?.running) continue;
            for (const batch of job.batches) {
                if (batch.state !== 'skipped') sendLegsOf(batch.actionString).forEach(({ address }) => covered.add(address));
            }
        }
        const left = record.params.largeMultiSendJob.batches.filter(({ state }) => state !== 'skipped' && state !== 'confirmed');
        return left.flatMap((batch) => sendLegsOf(batch.actionString)).filter(({ address }) => covered.has(address)).length;
    }

    async newList() {
        const repeat = this.lists.length > 0 && this.chance(0.25);
        const order = PEOPLE.map((person, i) => [this.random(), person, i]).sort(([a], [b]) => a - b);
        const rows = repeat ? this.pick(this.lists) : order.slice(0, 3 + Math.floor(this.random() * 4))
            .map(([, address, i]) => ({ address, tick: 'DANK', amount: String(i + 1) }));
        this.lists.push(rows);
        await this.call(handleLargeMultiSendStart, { chainId: 'dogecoin-regtest', from: SOURCE.address, rows, feeRate: 2 });
    }

    async goOn() {
        const jobs = await this.paused();
        if (jobs.length === 0) return;
        const { jobId, record } = this.pick(jobs);
        // Count on both sides of the question: another list can stop in between.
        const before = await this.covered(record);
        const { paidElsewhere } = await this.status(jobId) ?? {};
        let answer;
        if (paidElsewhere) {
            this.seen.questions += 1;
            const really = Math.max(before, await this.covered(record));
            if (paidElsewhere.paid > really) this.wrong.push(`${paidElsewhere.paid} counted as paid, ${really} really are`);
            const choices = ['leaveOut', ...(paidElsewhere.unclear > 0 ? ['sendUnclear'] : []), ...(paidElsewhere.canPayAgain ? ['sendAll'] : [])];
            if (this.chance(0.9)) answer = { id: paidElsewhere.id, choice: this.pick(choices) };
        }
        await this.call(handleLargeMultiSendResume, { jobId, feeRate: 2, ...(answer ? { answer } : {}) });
    }

    /** Pay one person who has nothing yet from the ordinary Send page. */
    async singleSend() {
        const busy = new Set(this.payments().map(({ person }) => person));
        for (const record of this.jobs()) {
            const job = record.params.largeMultiSendJob;
            if (!(await this.status(job.jobId))?.running) continue;
            // A group already being built cannot see a send made after it was checked.
            const now = job.batches.find(({ state }) => state !== 'confirmed' && state !== 'skipped');
            if (now) sendLegsOf(now.actionString).forEach(({ address }) => busy.add(address));
        }
        const free = PEOPLE.filter((person) => !busy.has(person));
        if (free.length === 0) return;
        const person = this.pick(free);
        const amount = String(PEOPLE.indexOf(person) + 1);
        const params = { TICK: 'DANK', AMOUNT: amount, DESTINATION: person };
        this.seen.single += 1;
        const send = (more) => {
            const record = {
                ...createPendingTx({
                    chain: 'dogecoin', network: 'regtest', fromAddress: SOURCE.address, toAddress: person,
                    action: 'SEND', actionSummary: '', psbtHex: '', ...(more.params ? { params: more.params } : {}),
                }),
                txid: `single-${this.seen.single}-${this.records.size}`,
                createdAt: new Date().toISOString(),
                ...more,
            };
            this.records.set(record.id, record);
            return record;
        };
        const relay = (record, sender) => {
            this.chain.txs.set(record.txid, {
                txid: record.txid, role: 'carrier', action: `SEND|0|DANK|${amount}|${person}`, sender, inputs: [], outputs: [], block: null,
            });
            this.accepted(record.txid);
        };
        const how = this.random();
        const first = send({ params, status: how < 0.2 ? 'failed' : 'broadcast' });
        if (how < 0.2) return;
        if (how < 0.4) {
            // A fee bump stores a second record and pushes the first out.
            relay(send({ status: 'broadcast', rbfReplacesPendingTxId: first.id }), first.id);
            this.records.set(first.id, { ...first, status: 'rbf-replaced' });
        } else relay(first, first.id);
    }

    drop() {
        const open = [...this.chain.txs.values()].filter((tx) => tx.block === null && (tx.role === 'carrier' || tx.role === 'reveal'));
        if (open.length === 0) return;
        this.chain.evict(this.pick(open).txid);
        this.seen.dropped += 1;
    }

    async step() {
        const what = this.random();
        if (what < 0.24) await this.newList();
        else if (what < 0.52) await this.goOn();
        else if (what < 0.66) await this.singleSend();
        else if (what < 0.76) this.drop();
        else if (what < 0.84) { this.open(); this.seen.reloads += 1; }
        else if (what < 0.88) {
            const jobs = await this.paused();
            if (jobs.length > 0) await this.call(handleLargeMultiSendEnd, { jobId: this.pick(jobs).jobId });
        } else if (what < 0.94) this.holds.shift()?.();
        else this.mining = !this.mining;
        await vi.advanceTimersByTimeAsync(this.chance(0.1) ? 30 * 60_000 : 20_000);
    }

    async play() {
        for (let i = 0; i < STEPS; i += 1) await this.step();
        // Then nothing goes wrong any more and every list goes on until it is over.
        this.calm = true;
        this.mining = true;
        this.holds.splice(0).forEach((release) => release());
        for (let i = 0; i < 12; i += 1) {
            await vi.advanceTimersByTimeAsync(60_000);
            await this.goOn();
        }
        this.open();
        return this;
    }
}

describe('random sequences of large sends', () => {
    beforeAll(() => { vi.useFakeTimers({ now: Date.parse('2026-12-01T00:00:00.000Z') }); });
    afterAll(() => { vi.useRealTimers(); });

    it(`pays and counts the right people in ${SEQUENCES} of them`, async () => {
        const wrong = [];
        const total = {};
        for (let seed = 1; seed <= SEQUENCES; seed += 1) {
            const sequence = await new Sequence(seed).play();
            if (sequence.wrong.length > 0) wrong.push(`${seed}: ${sequence.wrong[0]}`);
            for (const [name, count] of Object.entries(sequence.seen)) total[name] = (total[name] ?? 0) + count;
        }
        expect({ count: wrong.length, first: wrong.slice(0, 10) }).toEqual({ count: 0, first: [] });
        // Each kind of step happened often enough for the result to mean something.
        for (const count of Object.values(total)) expect(count).toBeGreaterThan(SEQUENCES / 4);
        expect(total.questions).toBeGreaterThan(SEQUENCES);
    }, 120_000);
});
