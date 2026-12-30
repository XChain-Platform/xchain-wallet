// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Random sequences with everything the plainer ones leave out: two tokens, people
// listed twice, sends to several people, fee bumps, refused payments, dropped ones that
// come back, failing reads and lost setups. The test counts by itself who was paid.
// Nobody may be paid by two sends without a question that named them, nobody may be
// called paid who is not, and every list must come to an end with its coins free.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));
vi.mock('../../../../packages/core/src/signers/verifySignedTx.js', async (original) => ({
    ...await original(),
    parseRawTx: (hex) => latest.parse(hex),
}));
const latest = vi.hoisted(() => ({ parse: null }));
vi.mock('../../../../packages/core/src/flows/sendBatchCapacity.js', async (original) => ({
    ...await original(), sendBatchCapacity: () => ({ carrier: 'data', maxBytes: 52 }),
}));

import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createPendingTx } from '../../../../packages/core/src/schemas/pendingTx.js';
import { setAsideCoins } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import {
    handleLargeMultiSendEnd, handleLargeMultiSendResume, handleLargeMultiSendStart, handleLargeMultiSendStatus,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';
import { sendLegsOf } from '../../../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { createFakeUtxoChain, parseFakeRawTx } from './fakeUtxoChain.js';

const SEQUENCES = 500;
const STEPS = 16;
const SOURCE = Object.freeze({
    id: 'address-1', accountId: 'account-1', address: 'nZrandomSource', publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/44'/1'/0'/0/0", source: 'hd', signerId: null,
});
const PEOPLE = Array.from({ length: 9 }, (_unused, i) => `nZperson${String(i).padStart(2, '0')}`);
const TICKS = ['DANK', 'DANK', 'DANK', 'GOLD'];
const NEVER = new Promise(() => {});
const chainRegistry = defaultRegistry();
const keyOf = (leg) => `${leg.address}|${leg.tick}`;
const jobIn = (record) => record?.params?.largeMultiSendJob;
const sum = (list) => list.reduce((total, value) => total + Number(value), 0);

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
        this.seed = seed;
        this.random = randomFrom(seed * 7919);
        this.records = new Map();
        this.wrong = [];
        this.seen = {
            lists: 0, questions: 0, answered: 0, notTaken: 0, paidAgain: 0, dropped: 0, cameBack: 0, reloads: 0, single: 0,
            several: 0, bumps: 0, refused: 0, raced: 0, twiceOnList: 0, ended: 0, complete: 0, halted: 0, otherRow: 0, setupLost: 0, reveals: 0, maxAsked: 0,
        };
        this.mining = true;
        this.calm = false;
        this.holds = [];
        this.building = new Set();
        this.raced = new Set();
        this.lists = [];
        this.gone = [];
        this.lostSetups = new Set();
        this.born = new Map();
        this.asked = new Map();
        this.decided = new Map();
        this.leftAsPaid = new Map();
        this.chain = createFakeUtxoChain({
            source: SOURCE, sourceValue: 1_000_000_000, autoMine: false,
            laneOf: () => (seed % 2 === 0 ? 'P2SH' : 'OP_RETURN'),
        });
        this.open();
    }

    bad(kind, text) { this.wrong.push(`${kind}: ${text}`); }
    chance(share) { return this.random() < share; }
    pick(list) { return list[Math.floor(this.random() * list.length)]; }

    open() {
        if (this.wallet) this.wallet.alive = false;
        this.building.clear();
        const wallet = { alive: true };
        const { records, chain } = this;
        const pendingTxs = {
            get: async (id) => structuredClone(records.get(id) ?? null),
            list: async () => [...records.values()].map((record) => structuredClone(record)),
            put: async (record) => { if (wallet.alive) records.set(record.id, structuredClone(record)); },
            delete: async (id) => { if (wallet.alive) records.delete(id); },
        };
        const whileOpen = (run) => async (...args) => (wallet.alive ? run(...args) : NEVER);
        const encoder = Object.fromEntries(Object.entries(chain.encoder).map(([name, run]) => [name, whileOpen(run)]));
        const built = (name) => whileOpen(async (params) => {
            if (!params.customOutputs) await this.mishap(wallet, params.data);
            return chain.encoder[name](params);
        });
        encoder.createTx = built('createTx');
        encoder.spendP2sh = built('spendP2sh');
        encoder.getTxBlock = whileOpen(async (txid) => {
            if (this.mining) this.mine();
            return chain.encoder.getTxBlock(txid);
        });
        encoder.rpc = whileOpen(async (method, params) => {
            const luck = this.calm ? 1 : this.random();
            if (luck < 0.08) throw new Error('fetch failed');
            return chain.encoder.rpc(method, params);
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
        sdk.getTransaction = async (txid, type) => {
            if (!wallet.alive) return NEVER;
            if (!this.calm && this.chance(0.08)) throw new Error('fetch failed');
            const found = await chain.sdk.getTransaction(txid, type);
            return { ...found, actions: [{ action_index: this.indexOf(txid), status: 'valid' }] };
        };
        sdk.getAction = async (index) => {
            const tx = chain.txs.get(this.indexes[Number(index) - 1]);
            return { action_index: index, action: 'SEND', status: tx?.refused ? 'invalid: insufficient funds' : 'valid' };
        };
        const vault = {
            pendingTxs,
            addresses: { findBy: async (field, value) => (field === 'address' && value === SOURCE.address ? [SOURCE] : []) },
            accounts: { get: async () => ({ id: 'account-1', walletId: 'wallet-1' }) },
            settings: { get: async () => ({}) },
        };
        wallet.deps = {
            vault, chainRegistry, sdkRegistry: { get: () => sdk }, signer: { ...chain.signer, kind: 'software' },
        };
        this.wallet = wallet;
    }

    indexOf(txid) {
        this.indexes ??= [];
        if (!this.indexes.includes(txid)) this.indexes.push(txid);
        return this.indexes.indexOf(txid) + 1;
    }

    mine() {
        for (const tx of this.chain.txs.values()) {
            if (tx.block === null && (tx.role === 'carrier' || tx.role === 'reveal') && !this.calm && this.chance(0.03)) {
                tx.refused = true;
                this.seen.refused += 1;
            }
        }
        this.chain.mineAll();
    }

    // A group is being built from here until its build is answered or fails.
    async mishap(wallet, action) {
        if (this.calm) return;
        const what = this.random();
        if (what < 0.15) throw new Error('fetch failed');
        if (what < 0.36) {
            const mark = { action };
            this.building.add(mark);
            await new Promise((resolve) => { this.holds.push(resolve); });
            this.building.delete(mark);
        }
        if (!wallet.alive) await NEVER;
    }

    jobs() { return [...this.records.values()].filter(jobIn); }

    payments() {
        return [...this.chain.txs.values()]
            .filter((tx) => (tx.role === 'carrier' || tx.role === 'reveal') && !tx.refused)
            .flatMap((tx) => sendLegsOf(tx.action).map((leg) => ({
                key: keyOf(leg), amount: leg.amount, txid: tx.txid, sender: tx.sender, order: tx.order, single: tx.single === true,
            })));
    }

    named(asked, other, key) {
        const [person, tick] = key.split('|');
        const settled = jobIn(this.records.get(asked))?.settledPayments?.[other] ?? {};
        return Object.keys(settled).some((entry) => entry.startsWith(JSON.stringify([person, tick])));
    }

    accepted(txid, { cameBack = false } = {}) {
        const tx = this.chain.txs.get(txid);
        if (!tx || (tx.role !== 'carrier' && tx.role !== 'reveal')) return;
        tx.sender ??= this.jobs().find((record) => jobIn(record).batches.some((batch) => batch.txids?.includes(txid)))?.id;
        this.order = (this.order ?? 0) + 1;
        tx.order = this.order;
        if (!tx.sender) { this.bad('unknown-sender', txid); return; }
        // Who sends an ordinary payment decides alone.
        if (tx.single) return;
        const all = this.payments();
        const list = jobIn(this.records.get(tx.sender));
        const planned = list.approvedPlan.batches.flatMap((batch) => sendLegsOf(batch.actionString));
        for (const leg of sendLegsOf(tx.action)) {
            const key = keyOf(leg);
            const own = all.filter((payment) => payment.sender === tx.sender && payment.key === key);
            const wanted = planned.filter((entry) => keyOf(entry) === key);
            if (own.length > wanted.length) this.bad('own-list-twice', `${key} got ${own.length} of ${wanted.length}`);
            if (this.decided.get(tx.sender)?.get(key) === 'leave' && wanted.length === 1 && !cameBack) {
                this.bad('paid-after-left-out', `${key} by ${tx.sender.slice(-12)}`);
            }
            for (const other of all.filter((payment) => payment.key === key && payment.sender !== tx.sender)) {
                if (cameBack && other.single) continue;
                if (this.raced.has(`${other.sender} ${tx.action}`)) { this.seen.raced += 1; continue; }
                if (Number(other.amount) !== Number(leg.amount) && wanted.some((entry) => Number(entry.amount) === Number(other.amount))
                    && !own.some((payment) => Number(payment.amount) === Number(other.amount))) { this.seen.otherRow += 1; continue; }
                if (this.wasForSomethingElse(tx.sender, wanted, other, key)) continue;
                if (this.named(tx.sender, other.sender, key) || this.named(other.sender, tx.sender, key)) this.seen.paidAgain += 1;
                else this.bad('paid-twice', `${key} by ${tx.sender.slice(-12)} and ${other.sender.slice(-12)}, no question`);
            }
        }
    }

    // An ordinary send of another amount, made before any list named this person.
    wasForSomethingElse(sender, wanted, other, key) {
        if (!other.single || wanted.some((leg) => Number(leg.amount) === Number(other.amount))) return false;
        const [address] = key.split('|');
        const at = Date.parse(this.records.get(other.sender).createdAt);
        return Date.parse(this.records.get(sender).createdAt) > at && !this.jobs().some((record) => record.id !== sender
            && Date.parse(record.createdAt) <= at && jobIn(record).batches.some((batch) => sendLegsOf(batch.actionString).some((leg) => leg.address === address)));
    }

    async done(promise) {
        let answer;
        const settled = Promise.resolve(promise).then((value) => { answer = { value }; }, (error) => { answer = { error }; });
        for (let i = 0; i < 40 && !answer; i += 1) await vi.advanceTimersByTimeAsync(5_000);
        if (answer) await settled;
        return answer;
    }

    call(handler, request) { return this.done(handler({ walletId: 'wallet-1', ...request }, this.wallet.deps)); }

    async status(jobId, more = { check: true }) {
        return (await this.call(handleLargeMultiSendStatus, { jobId, ...more }))?.value ?? null;
    }

    async paused() {
        const found = [];
        for (const record of this.jobs()) {
            const { jobId } = jobIn(record);
            const status = await this.status(jobId);
            if (status?.state === 'running' && !status.running && !jobIn(record).endedAt) found.push({ jobId, record: this.records.get(record.id), status });
        }
        return found;
    }

    // What others paid, or a running list is paying, each person.
    async others(record) {
        const paid = new Map();
        const add = (key, amount) => paid.set(key, (paid.get(key) ?? 0) + Number(amount));
        for (const payment of this.payments()) if (payment.sender !== record.id) add(payment.key, payment.amount);
        for (const other of this.jobs()) {
            const job = jobIn(other);
            if (other.id === record.id || !(await this.status(job.jobId, {}))?.running) continue;
            for (const batch of job.batches) {
                if (batch.state === 'skipped' || batch.txids?.some((txid) => { const tx = this.chain.txs.get(txid); return tx?.sender === other.id && !tx.refused && tx.role !== 'commit'; })) continue;
                for (const leg of sendLegsOf(batch.actionString)) add(keyOf(leg), leg.amount);
            }
        }
        return paid;
    }

    // Everyone any other send ever tried to pay.
    tried(record) {
        const keys = new Set();
        for (const other of this.records.values()) {
            if (other.id === record.id) continue;
            const job = jobIn(other);
            if (job) job.batches.forEach((batch) => sendLegsOf(batch.actionString).forEach((leg) => keys.add(keyOf(leg))));
            else (other.params?.LEGS ?? [other.params ?? {}]).forEach((leg) => keys.add(`${leg.DESTINATION}|${leg.TICK ?? other.params?.TICK}`));
        }
        return keys;
    }

    forget() {
        for (const map of [this.decided, this.leftAsPaid, this.asked]) {
            for (const id of map.keys()) if (this.born.get(id) !== this.records.get(id)?.createdAt) map.delete(id);
        }
        for (const record of this.jobs()) this.born.set(record.id, record.createdAt);
    }

    async newList() {
        const repeat = this.lists.length > 0 && this.chance(0.25);
        let rows;
        if (repeat) rows = this.pick(this.lists);
        else {
            const order = PEOPLE.map((person, i) => [this.random(), person, i]).sort(([a], [b]) => a - b);
            rows = order.slice(0, 2 + Math.floor(this.random() * 5)).map(([, address, i]) => ({
                address, tick: this.pick(TICKS), amount: String(this.chance(0.15) ? i + 11 : i + 1),
            }));
            if (this.chance(0.25)) {
                const again = this.pick(rows);
                rows.push(this.chance(0.5) ? { ...again } : { ...again, amount: String(Number(again.amount) + 20) });
                this.seen.twiceOnList += 1;
            }
        }
        this.lists.push(rows);
        this.seen.lists += 1;
        const answer = await this.call(handleLargeMultiSendStart, { chainId: 'dogecoin-regtest', from: SOURCE.address, rows, feeRate: 2 });
        this.forget();
    }

    async goOn(chosen) {
        const jobs = chosen ? [chosen] : await this.paused();
        if (jobs.length === 0) return false;
        const { jobId, record } = this.pick(jobs);
        // A list whose setup is lost for good says so, and its owner ends it.
        if (this.calm && this.lostSetups.delete(jobId)) {
            this.seen.setupLost += 1;
            await this.call(handleLargeMultiSendEnd, { jobId });
            return true;
        }
        const before = await this.others(record);
        const status = await this.status(jobId, { people: true }) ?? {};
        const { paidElsewhere, people } = status;
        // Payments that are out, and ones a running list has yet to make.
        const made = [...people?.paid ?? [], ...people?.coming ?? []];
        let answer;
        let choice;
        if (paidElsewhere) {
            this.seen.questions += 1;
            const after = await this.others(record);
            const left = this.leftAsPaid.get(record.id) ?? new Map();
            const claims = new Map();
            for (const leg of made) claims.set(keyOf(leg), (claims.get(keyOf(leg)) ?? 0) + Number(leg.amount));
            for (const [key, amount] of claims) {
                const really = Math.max(before.get(key) ?? 0, after.get(key) ?? 0);
                if (amount > really) this.bad('called-paid', `${key} ${amount} called paid, ${really} is`);
                else if (amount + (left.get(key) ?? 0) > really) this.bad('counted-twice', `${key} ${amount}+${left.get(key)} called paid, ${really} is`);
            }
            const tried = this.tried(record);
            if (paidElsewhere.canSplit) for (const leg of [...made, ...people.unclear]) {
                if (!tried.has(keyOf(leg))) this.bad('false-alarm', `${keyOf(leg)} nobody else ever paid`);
            }
            if (paidElsewhere.canSplit && ['paid', 'coming', 'unclear'].some((group) => people[group].length !== paidElsewhere[group])) {
                this.bad('people-differ', JSON.stringify([paidElsewhere, status.left]));
            }
            const choices = ['leaveOut', ...(paidElsewhere.unclear > 0 ? ['sendUnclear'] : []), ...(paidElsewhere.canPayAgain ? ['sendAll'] : [])];
            choice = this.pick(choices);
            if (!paidElsewhere.canSplit) {
                await this.call(handleLargeMultiSendEnd, { jobId });
                return true;
            }
            if (this.calm || this.chance(0.9)) answer = { id: paidElsewhere.id, choice };
        }
        const settledBefore = JSON.stringify(jobIn(this.records.get(record.id)).settledPayments ?? null);
        const mark = () => {
            const own = this.decided.get(record.id) ?? new Map();
            const left = this.leftAsPaid.get(record.id) ?? new Map();
            for (const leg of made) {
                if (choice === 'sendAll') own.set(keyOf(leg), 'send');
                else {
                    if (!own.has(keyOf(leg))) own.set(keyOf(leg), 'leave');
                    left.set(keyOf(leg), (left.get(keyOf(leg)) ?? 0) + Number(leg.amount));
                }
            }
            for (const leg of people.unclear) if (choice !== 'leaveOut') own.set(keyOf(leg), 'send'); else if (!own.has(keyOf(leg))) own.set(keyOf(leg), 'leave');
            this.decided.set(record.id, own);
            this.leftAsPaid.set(record.id, left);
        };
        const undo = [new Map(this.decided.get(record.id)), new Map(this.leftAsPaid.get(record.id))];
        if (answer) mark();
        await this.call(async (request, deps) => {
            const reply = await handleLargeMultiSendResume(request, deps);
            if (reply.held === 'setupLost') this.lostSetups.add(jobId);
        }, { jobId, feeRate: 2, ...(answer ? { answer } : {}) });
        if (answer) {
            const taken = JSON.stringify(jobIn(this.records.get(record.id)).settledPayments ?? null) !== settledBefore;
            if (taken) {
                this.seen.answered += 1;
                const count = (this.asked.get(record.id) ?? 0) + 1;
                this.asked.set(record.id, count);
                this.seen.maxAsked = Math.max(this.seen.maxAsked, count);
            } else {
                this.seen.notTaken += 1;
                [this.decided, this.leftAsPaid].forEach((map, i) => map.set(record.id, undo[i]));
            }
        }
        return true;
    }

    async ordinary() {
        const legs = [];
        const wanted = this.chance(0.25) ? 2 + Math.floor(this.random() * 2) : 1;
        while (legs.length < wanted) {
            const i = Math.floor(this.random() * PEOPLE.length);
            if (legs.some((leg) => leg.DESTINATION === PEOPLE[i])) continue;
            legs.push({ TICK: 'DANK', AMOUNT: String(this.chance(0.3) ? i + 31 : i + 1), DESTINATION: PEOPLE[i] });
        }
        this.seen.single += 1;
        if (wanted > 1) this.seen.several += 1;
        const params = wanted > 1 ? { TICK: 'DANK', LEGS: legs.map(({ AMOUNT, DESTINATION }) => ({ AMOUNT, DESTINATION })) } : legs[0];
        const action = wanted > 1
            ? `SEND|1|DANK|${legs.map((leg) => `${leg.AMOUNT}|${leg.DESTINATION}`).join('|')}`
            : `SEND|0|DANK|${legs[0].AMOUNT}|${legs[0].DESTINATION}`;
        if (sendLegsOf(action)?.length !== legs.length) throw new Error(`test action unreadable: ${action}`);
        let count = 0;
        const send = (more) => {
            count += 1;
            const record = {
                ...createPendingTx({
                    chain: 'dogecoin', network: 'regtest', fromAddress: SOURCE.address, toAddress: legs[0].DESTINATION,
                    action: 'SEND', actionSummary: '', psbtHex: '', ...(more.params ? { params: more.params } : {}),
                }),
                txid: `single-${this.seen.single}-${count}`, createdAt: new Date().toISOString(), ...more,
            };
            this.records.set(record.id, record);
            return record;
        };
        const relay = (record, sender) => {
            for (const { action: building } of this.building) {
                if (sendLegsOf(building).some((leg) => leg.tick === 'DANK' && legs.some((own) => own.DESTINATION === leg.address))) {
                    this.raced.add(`${sender} ${building}`);
                }
            }
            this.chain.txs.set(record.txid, {
                txid: record.txid, role: 'carrier', action, sender, single: true, inputs: [], outputs: [], block: null,
            });
            this.accepted(record.txid);
        };
        const how = this.random();
        if (how < 0.12) { send({ params, status: 'failed' }); return; }
        if (how < 0.2) { const lost = send({ params, status: 'failed' }); relay(lost, lost.id); return; }
        const first = send({ params, status: 'broadcast' });
        if (how < 0.45) {
            // Either transaction of a fee bump can win.
            const second = send({ status: 'broadcast', rbfReplacesPendingTxId: first.id });
            this.records.set(first.id, { ...first, status: 'rbf-replaced' });
            relay(how < 0.36 ? second : first, first.id);
            this.seen.bumps += 1;
        } else relay(first, first.id);
    }

    drop() {
        const open = [...this.chain.txs.values()].filter((tx) => tx.block === null && tx.role !== 'source');
        if (open.length === 0) return;
        const root = this.pick(open);
        const family = [root];
        for (const tx of family) {
            for (const child of this.chain.txs.values()) {
                if (!family.includes(child) && child.inputs.some((input) => input.txid === tx.txid)) family.push(child);
            }
        }
        for (const tx of [...family].reverse()) this.chain.evict(tx.txid);
        this.gone.push(family);
        this.seen.dropped += 1;
    }

    async comeBack() {
        if (this.gone.length === 0) return;
        const [family] = this.gone.splice(Math.floor(this.random() * this.gone.length), 1);
        for (const tx of family) {
            if (this.chain.txs.has(tx.txid)) continue;
            if (tx.single) this.chain.txs.set(tx.txid, { ...tx, block: null });
            else {
                try { await this.chain.encoder.broadcastTx(tx.hex); } catch { return; }
                this.chain.txs.get(tx.txid).sender = tx.sender;
            }
            this.seen.cameBack += 1;
            this.accepted(tx.txid, { cameBack: true });
        }
    }

    async step() {
        const what = this.random();
        if (what < 0.22) await this.newList();
        else if (what < 0.5) await this.goOn();
        else if (what < 0.63) await this.ordinary();
        else if (what < 0.72) this.drop();
        else if (what < 0.77) await this.comeBack();
        else if (what < 0.83) { this.open(); this.seen.reloads += 1; }
        else if (what < 0.87) {
            const jobs = await this.paused();
            if (jobs.length > 0) {
                const { jobId } = this.pick(jobs);
                await this.call(handleLargeMultiSendEnd, { jobId });
                this.seen.ended += 1;
            }
        } else if (what < 0.94) this.holds.shift()?.();
        else this.mining = !this.mining;
        await vi.advanceTimersByTimeAsync(this.chance(0.1) ? 30 * 60_000 : 20_000);
    }

    async play() {
        for (let i = 0; i < STEPS; i += 1) await this.step();
        this.calm = true;
        this.mining = true;
        this.holds.splice(0).forEach((release) => release());
        let quiet = 0;
        for (let i = 0; i < 120 && quiet < 3; i += 1) {
            await vi.advanceTimersByTimeAsync(60_000);
            const moved = await this.goOn();
            let running = false;
            for (const record of this.jobs()) running ||= Boolean((await this.status(jobIn(record).jobId, {}))?.running);
            quiet = moved || running ? 0 : quiet + 1;
        }
        await this.finish();
        this.open();
        return this;
    }

    async finish() {
        const network = this.payments();
        this.seen.reveals += [...this.chain.txs.values()].filter((tx) => tx.role === 'reveal').length;
        for (const record of this.jobs()) {
            const job = jobIn(record);
            const status = await this.status(job.jobId, { people: true });
            if (!status) { this.bad('no-status', job.jobId); continue; }
            if (status.state === 'running' && !job.endedAt) {
                this.bad('never-finishes', `${job.jobId.slice(-12)} running:${status.running} ${job.batches.map((batch) => batch.state)} ${JSON.stringify(status.paidElsewhere ?? null)}`);
                continue;
            }
            if (status.state === 'complete') {
                this.seen.complete += 1;
                const planned = job.approvedPlan.batches.flatMap((batch) => sendLegsOf(batch.actionString));
                const left = status.people?.leftOut ?? [];
                const got = network.filter((payment) => payment.sender === record.id);
                if (got.length + left.length !== planned.length) {
                    this.bad('complete-not-paid', `${job.jobId.slice(-12)} planned ${planned.length}, paid ${got.length}, left out ${left.length}`);
                }
                for (const leg of left) {
                    if (!this.decided.get(record.id)?.has(keyOf(leg))) this.bad('left-out-unasked', keyOf(leg));
                }
            } else this.seen.halted += 1;
            const held = setAsideCoins(job, () => []);
            if (held.length > 0) this.bad('coins-held', `${job.jobId.slice(-12)} ${status.state} ${held.length}`);
        }
    }
}

describe('random sequences with tokens, repeats, returning payments and lost setups', () => {
    beforeAll(() => { latest.parse = parseFakeRawTx; vi.useFakeTimers({ now: Date.parse('2026-12-01T00:00:00.000Z') }); });
    afterAll(() => { vi.useRealTimers(); });

    it(`pays and counts the right people in ${SEQUENCES} of them`, async () => {
        const wrong = [];
        const total = {};
        for (let seed = 1; seed <= SEQUENCES; seed += 1) {
            const sequence = await new Sequence(seed).play();
            wrong.push(...sequence.wrong.map((text) => `${seed} ${text}`));
            for (const [name, count] of Object.entries(sequence.seen)) {
                total[name] = name === 'maxAsked' ? Math.max(total[name] ?? 0, count) : (total[name] ?? 0) + count;
            }
        }
        expect({ count: wrong.length, first: wrong.slice(0, 10) }).toEqual({ count: 0, first: [] });
        // Every kind of step happened, and payments of both kinds went out.
        for (const [name, count] of Object.entries(total)) expect(count, name).toBeGreaterThan(0);
        expect(total.questions).toBeGreaterThan(SEQUENCES);
        expect(total.reveals).toBeGreaterThan(SEQUENCES);
        expect(total.maxAsked).toBeLessThan(5);
    }, 120_000);
});
