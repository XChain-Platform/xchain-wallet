// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));

import { runJob } from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import { createFakeUtxoChain } from './fakeUtxoChain.js';

// Passes every encoder call straight through, for suites whose subject is not the budget.
const unbudgeted = { call: (_method, invoke) => invoke() };

const SOURCE = Object.freeze({
    address: 'nZdogeResumeSource',
    publicKey: `02${'33'.repeat(32)}`,
    addressId: 'doge-address-1',
});
// One OP_RETURN slice, then two P2SH chunk slices, the second of them last.
const ACTIONS = Object.freeze([
    'SEND|1|DANK|recipient-a|1',
    'SEND|1|DANK|recipient-b|2|chunk',
    'SEND|1|DANK|recipient-c|3|chunk',
]);

function plan(actions = ACTIONS) {
    return {
        jobId: 'doge-resume-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: actions.map((actionString, index) => ({
            index, firstRow: index, rowCount: 1, actionString,
        })),
    };
}

class Crash extends Error {}

const HEX_FIELDS = ['fundingTxHex', 'signedHex', 'txHex', 'commitTxHex', 'revealTxHex'];

function journalHolds(journal, hex) {
    return journal.batches.some((batch) => HEX_FIELDS.some((field) => batch[field] === hex));
}

// A carrier or commit is stored once the batch holds signed bytes; a chunk
// reveal once it holds the reveal.
function holdsSignedRole(batch, role) {
    if (role === 'reveal') return Boolean(batch.revealTxHex);
    if (role === 'commit' || role === 'carrier') return Boolean(batch.commitTxHex || batch.signedHex);
    return false;
}

// One process lifetime per run: after the crash point every store write, signature
// and encoder request throws, as a process that has died does nothing more.
function world({
    crashAfterWrite = Infinity, crashAfterRequest = Infinity, crashWhen = null,
    crashOnWrite = null, autoMine = true, actions = ACTIONS,
} = {}) {
    const chain = createFakeUtxoChain({
        source: SOURCE,
        autoMine,
        laneOf: (action) => (action.endsWith('|chunk') ? 'P2SH' : 'OP_RETURN'),
    });
    let journal = structuredClone(plan(actions));
    let writes = 0;
    let requests = 0;
    let dead = false;
    let controller = null;
    const violations = [];

    function die(reason) {
        dead = true;
        const crash = new Crash(reason);
        controller?.abort(crash);
        return crash;
    }

    const store = {
        get: async () => structuredClone(journal),
        put: async (next) => {
            if (dead) throw new Crash('process is down');
            journal = structuredClone(next);
            writes += 1;
            if (writes === crashAfterWrite || crashOnWrite?.(journal, writes)) {
                throw die(`stopped after store write ${writes}`);
            }
        },
    };
    chain.hooks.beforeRequest = async (method, args) => {
        if (dead) throw new Crash('process is down');
        if (method === 'broadcast_tx' && !journalHolds(journal, args[0])) {
            violations.push(`relayed ${args[0]} before the journal held it`);
        }
    };
    chain.hooks.afterRequest = async (method, args) => {
        requests += 1;
        if (requests === crashAfterRequest) throw die(`stopped after encoder request ${requests}`);
        if (crashWhen?.(method, args)) throw die(`stopped after ${method}`);
    };
    const sign = chain.signer.signPsbt.bind(chain.signer);
    chain.signer.signPsbt = async (input) => {
        if (dead) throw new Crash('process is down');
        const role = chain.roleOfPsbt(input.psbtHex);
        const batch = journal.batches.find((item) => item.actionString === chain.actionOfPsbt(input.psbtHex));
        if (batch && holdsSignedRole(batch, role)) {
            violations.push(`signed a second ${role} for batch ${batch.index}`);
        }
        if (role === 'funding' && journal.batches.every((item) => item.fundingOutpoint)) {
            violations.push('signed a second funding wave');
        }
        return sign(input);
    };

    async function runOnce() {
        dead = false;
        controller = new AbortController();
        try {
            const result = await runJob({
                job: plan(actions),
                store,
                reconcile: reconcileJob,
                estimateFee: async (current) => ({ batchValues: current.batches.map(() => 5_000) }),
                signer: chain.signer,
                sdk: chain.sdk,
                signal: controller.signal,
                encoderPacer: unbudgeted,
            });
            return result.status;
        } catch (error) {
            if (error instanceof Crash || controller.signal.reason instanceof Crash) return 'crashed';
            throw error;
        }
    }

    return {
        chain,
        violations,
        runOnce,
        journal: () => structuredClone(journal),
        counts: () => ({ writes, requests }),
    };
}

async function crashThenResume(options) {
    const w = world(options);
    const outcomes = [await w.runOnce()];
    for (let resume = 0; resume < 4 && outcomes.at(-1) !== 'complete'; resume += 1) {
        outcomes.push(await w.runOnce());
    }
    return { w, outcomes };
}

function settledCorrectly({ w, outcomes }) {
    const journal = w.journal();
    return {
        finished: outcomes.at(-1),
        deliveries: [...w.chain.deliveries].sort(),
        fundingWaves: w.chain.accepted.filter((tx) => tx.role === 'funding').length,
        states: journal.batches.map((batch) => batch.state),
        violations: w.violations,
    };
}

const EXPECTED = Object.freeze({
    finished: 'complete',
    deliveries: [...ACTIONS].sort(),
    fundingWaves: 1,
    states: ['confirmed', 'confirmed', 'confirmed'],
    violations: [],
});

describe('large multi-send resume after a stop at any step', () => {
    it('delivers every slice exactly once after a stop following any journal write', async () => {
        const clean = await crashThenResume();
        expect(settledCorrectly(clean)).toEqual(EXPECTED);
        expect(clean.outcomes).toEqual(['complete']);
        const { writes } = clean.w.counts();
        expect(writes).toBeGreaterThan(10);
        for (let point = 1; point <= writes; point += 1) {
            const run = await crashThenResume({ crashAfterWrite: point });
            expect({ point, stopped: run.outcomes[0], ...settledCorrectly(run) })
                .toEqual({ point, stopped: 'crashed', ...EXPECTED });
        }
    });

    it('delivers every slice exactly once after a stop following any encoder request', async () => {
        const { requests } = (await crashThenResume()).w.counts();
        expect(requests).toBeGreaterThan(10);
        for (let point = 1; point <= requests; point += 1) {
            const run = await crashThenResume({ crashAfterRequest: point });
            expect({ point, stopped: run.outcomes[0], ...settledCorrectly(run) })
                .toEqual({ point, stopped: 'crashed', ...EXPECTED });
        }
    });

    it('asks the explorer by tx_hash only', async () => {
        const run = await crashThenResume({ crashAfterWrite: 4 });
        expect(settledCorrectly(run)).toEqual(EXPECTED);
        expect(run.w.chain.explorerCalls.every(({ type }) => type === 'tx_hash')).toBe(true);
    });

    it('sends nothing again for a carrier the node mempool holds after a stop', async () => {
        const w = world({
            autoMine: false,
            crashWhen: (method, [hex]) => method === 'broadcast_tx'
                && w.chain.roleOfPsbt(String(hex).replace('signed:', '')) === 'carrier',
        });
        const relayed = [];
        const relay = w.chain.encoder.broadcastTx;
        w.chain.encoder.broadcastTx = async (hex) => {
            relayed.push(hex);
            return relay(hex);
        };
        expect(await w.runOnce()).toBe('crashed');
        expect(w.journal().batches[0].state).toBe('signed');
        const carrier = w.chain.accepted.find((tx) => tx.role === 'carrier');
        expect(w.chain.txs.get(carrier.txid).block).toBeNull();

        // Mine the waiting carrier only after its status has been read.
        let statusRead = false;
        w.chain.hooks.beforeRequest = async (method) => {
            if (method === 'get_tx_status') statusRead = true;
            if (method === 'get_tx_block' && statusRead) w.chain.mineAll();
        };
        const outcomes = [await w.runOnce()];
        if (outcomes[0] !== 'complete') outcomes.push(await w.runOnce());

        expect(new Set(relayed).size).toBe(relayed.length);
        expect(settledCorrectly({ w, outcomes })).toEqual(EXPECTED);
    });

    it('relays the same stored funding transaction after it drops while the page is dead', async () => {
        const w = world({ crashAfterWrite: 2 });
        expect(await w.runOnce()).toBe('crashed');
        const saved = w.journal().batches[0];
        expect(saved).toMatchObject({ fundingState: 'broadcast' });
        expect(w.chain.evict(saved.fundingTxid)).toBe(true);
        const signedBeforeResume = [...w.chain.signer.signed];

        expect(await w.runOnce()).toBe('complete');

        const fundingRelays = w.chain.accepted.filter((tx) => tx.role === 'funding');
        expect(fundingRelays.map((tx) => tx.txid)).toEqual([
            saved.fundingTxid,
            saved.fundingTxid,
        ]);
        expect(w.chain.signer.signed.filter((psbt) => w.chain.roleOfPsbt(psbt) === 'funding'))
            .toHaveLength(1);
        expect(w.chain.signer.signed.slice(0, signedBeforeResume.length)).toEqual(signedBeforeResume);
        expect(w.violations).toEqual([]);
    });

    it('relays stored funding bytes when the funding drops before its carrier broadcast', async () => {
        const w = world();
        const broadcast = w.chain.encoder.broadcastTx;
        let dropped = null;
        w.chain.encoder.broadcastTx = async (hex) => {
            const role = w.chain.roleOfPsbt(String(hex).replace('signed:', ''));
            if (role === 'carrier' && dropped === null) {
                dropped = w.journal().batches[0].fundingTxid;
                expect(w.chain.evict(dropped)).toBe(true);
            }
            return broadcast(hex);
        };

        expect(await w.runOnce()).toBe('complete');

        const fundingRelays = w.chain.accepted.filter((tx) => tx.role === 'funding');
        expect(fundingRelays.map((tx) => tx.txid)).toEqual([dropped, dropped]);
        expect(w.chain.signer.signed.filter((psbt) => w.chain.roleOfPsbt(psbt) === 'funding'))
            .toHaveLength(1);
        expect(w.violations).toEqual([]);
    });

    it('stops without signing when another transaction spent the stored funding inputs', async () => {
        const w = world({ crashAfterWrite: 2 });
        expect(await w.runOnce()).toBe('crashed');
        const saved = w.journal().batches[0];
        expect(w.chain.evict(saved.fundingTxid)).toBe(true);
        const conflictTxid = w.chain.spendElsewhere({ txid: 'source-utxo', vout: 0 });
        const signedBeforeResume = [...w.chain.signer.signed];

        expect(await w.runOnce()).toBe('stopped');

        expect(conflictTxid).toBe('tx-foreign-1');
        expect(w.chain.signer.signed).toEqual(signedBeforeResume);
        expect(w.journal().batches).toEqual(expect.arrayContaining([
            expect.objectContaining({ state: 'stopped', stopReason: 'funding-input-conflict' }),
        ]));
        expect(w.chain.accepted.filter((tx) => tx.role === 'funding')).toHaveLength(1);
        expect(w.violations).toEqual([]);
    });
});

describe('large multi-send named crash boundaries', () => {
    const single = [ACTIONS[0]];
    const chunk = [ACTIONS[1]];

    function roleOfHex(w, hex) {
        return w.chain.roleOfPsbt(String(hex).replace('signed:', ''));
    }

    function crashAfterFirstRelay(role) {
        let stopped = false;
        return (method, [hex]) => {
            if (stopped || method !== 'broadcast_tx' || roleOfHex(currentWorld, hex) !== role) return false;
            stopped = true;
            return true;
        };
    }

    let currentWorld;

    it('resumes a funding relay from the signed bytes saved before broadcast', async () => {
        const crashWhen = crashAfterFirstRelay('funding');
        currentWorld = world({ actions: single, crashWhen });

        expect(await currentWorld.runOnce()).toBe('crashed');
        const stopped = currentWorld.journal().batches[0];
        expect(stopped).toMatchObject({
            fundingState: 'signed',
            fundingTxHex: expect.any(String),
            fundingTxid: expect.any(String),
        });

        expect(await currentWorld.runOnce()).toBe('complete');
        const funding = currentWorld.chain.accepted.filter(({ role }) => role === 'funding');
        expect(funding.map(({ txid }) => txid)).toEqual([stopped.fundingTxid]);
        expect(currentWorld.chain.signer.signed.filter((psbt) => roleOfHex(currentWorld, psbt) === 'funding'))
            .toHaveLength(1);
    });

    it('rebroadcasts the same saved funding transaction after it drops without signing again', async () => {
        let stoppedAfterFundingBroadcast = false;
        currentWorld = world({
            actions: single,
            crashOnWrite: (journal) => {
                const shouldStop = !stoppedAfterFundingBroadcast
                    && journal.batches[0].fundingState === 'broadcast'
                    && journal.batches[0].state === 'planned';
                if (shouldStop) stoppedAfterFundingBroadcast = true;
                return shouldStop;
            },
        });

        expect(await currentWorld.runOnce()).toBe('crashed');
        const stopped = currentWorld.journal().batches[0];
        const fundingBuildsBeforeResume = [...currentWorld.chain.psbts.values()]
            .filter(({ role }) => role === 'funding');
        const fundingSignaturesBeforeResume = currentWorld.chain.signer.signed
            .filter((psbt) => roleOfHex(currentWorld, psbt) === 'funding');
        expect(fundingBuildsBeforeResume).toHaveLength(1);
        expect(fundingSignaturesBeforeResume).toHaveLength(1);
        expect(currentWorld.chain.evict(stopped.fundingTxid)).toBe(true);
        expect(await currentWorld.runOnce()).toBe('complete');

        const fundingRelays = currentWorld.chain.accepted.filter(({ role }) => role === 'funding');
        expect(fundingRelays.map(({ txid }) => txid)).toEqual([
            stopped.fundingTxid,
            stopped.fundingTxid,
        ]);
        const fundingBuildsAfterResume = [...currentWorld.chain.psbts.values()]
            .filter(({ role }) => role === 'funding');
        expect(fundingBuildsAfterResume).toEqual(fundingBuildsBeforeResume);
        expect(currentWorld.chain.signer.signed
            .filter((psbt) => roleOfHex(currentWorld, psbt) === 'funding'))
            .toEqual(fundingSignaturesBeforeResume);
        expect(currentWorld.violations).toEqual([]);
    });

    it('does not relay or sign a second carrier when the first relay is still in the mempool', async () => {
        const crashWhen = crashAfterFirstRelay('carrier');
        currentWorld = world({ actions: single, crashWhen });

        expect(await currentWorld.runOnce()).toBe('crashed');
        const stopped = currentWorld.journal().batches[0];
        expect(stopped).toMatchObject({ state: 'signed', txHex: expect.any(String), txid: expect.any(String) });
        expect(await currentWorld.runOnce()).toBe('complete');

        expect(currentWorld.chain.accepted.filter(({ role }) => role === 'carrier')).toHaveLength(1);
        expect(currentWorld.chain.signer.signed.filter((psbt) => roleOfHex(currentWorld, psbt) === 'carrier'))
            .toHaveLength(1);
    });

    it('relays the same signed carrier after node not-found instead of signing different inputs', async () => {
        const crashWhen = crashAfterFirstRelay('carrier');
        currentWorld = world({ actions: single, crashWhen });

        expect(await currentWorld.runOnce()).toBe('crashed');
        const stopped = currentWorld.journal().batches[0];
        expect(currentWorld.chain.evict(stopped.txid)).toBe(true);
        expect(await currentWorld.runOnce()).toBe('complete');

        const carriers = currentWorld.chain.accepted.filter(({ role }) => role === 'carrier');
        expect(carriers.map(({ txid }) => txid)).toEqual([stopped.txid, stopped.txid]);
        expect(currentWorld.chain.signer.signed.filter((psbt) => roleOfHex(currentWorld, psbt) === 'carrier'))
            .toHaveLength(1);
    });

    it('resumes an unconfirmed commit and signs its reveal only after commit confirmation', async () => {
        const crashWhen = crashAfterFirstRelay('commit');
        currentWorld = world({ actions: chunk, crashWhen });

        expect(await currentWorld.runOnce()).toBe('crashed');
        expect(currentWorld.journal().batches[0]).toMatchObject({
            state: 'signed', txHex: expect.any(String), txid: expect.any(String),
        });
        expect(currentWorld.journal().batches[0].revealTxHex).toBeUndefined();
        expect(await currentWorld.runOnce()).toBe('complete');

        const roles = currentWorld.chain.signer.signed.map((psbt) => roleOfHex(currentWorld, psbt));
        expect(roles.filter((role) => role === 'commit')).toHaveLength(1);
        expect(roles.filter((role) => role === 'reveal')).toHaveLength(1);
    });

    it('resumes after the commit-confirmed save and builds one reveal', async () => {
        currentWorld = world({
            actions: chunk,
            crashOnWrite: (journal) => journal.batches[0].commitConfirmed === true
                && journal.batches[0].revealTxHex === undefined,
        });

        expect(await currentWorld.runOnce()).toBe('crashed');
        expect(currentWorld.journal().batches[0]).toMatchObject({
            state: 'broadcast', commitConfirmed: true, commitTxHex: expect.any(String),
        });
        expect(await currentWorld.runOnce()).toBe('complete');

        const accepted = currentWorld.chain.accepted.map(({ role }) => role);
        expect(accepted.filter((role) => role === 'commit')).toHaveLength(1);
        expect(accepted.filter((role) => role === 'reveal')).toHaveLength(1);
    });

    it('resumes a reveal relayed before its broadcast-state save without signing again', async () => {
        const crashWhen = crashAfterFirstRelay('reveal');
        currentWorld = world({ actions: chunk, crashWhen });

        expect(await currentWorld.runOnce()).toBe('crashed');
        expect(currentWorld.journal().batches[0]).toMatchObject({
            state: 'signed', commitConfirmed: true,
            revealTxHex: expect.any(String), revealTxid: expect.any(String),
        });
        expect(await currentWorld.runOnce()).toBe('complete');

        const roles = currentWorld.chain.signer.signed.map((psbt) => roleOfHex(currentWorld, psbt));
        expect(roles.filter((role) => role === 'reveal')).toHaveLength(1);
        expect(currentWorld.chain.accepted.filter(({ role }) => role === 'reveal')).toHaveLength(1);
    });

    it('resumes a mined carrier whose indexer verdict was not read without another payment', async () => {
        let stopped = false;
        currentWorld = world({
            actions: single,
            crashWhen: (method) => {
                if (stopped || method !== 'get_tx_block') return false;
                stopped = true;
                return true;
            },
        });

        expect(await currentWorld.runOnce()).toBe('crashed');
        expect(currentWorld.journal().batches[0].state).toBe('broadcast');
        expect(await currentWorld.runOnce()).toBe('complete');

        expect(currentWorld.chain.accepted.filter(({ role }) => role === 'carrier')).toHaveLength(1);
        expect(currentWorld.chain.explorerCalls.some(({ type }) => type === 'tx_hash')).toBe(true);
    });
});
