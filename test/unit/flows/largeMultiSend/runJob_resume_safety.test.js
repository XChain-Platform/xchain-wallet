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
vi.mock('../../../../packages/core/src/signers/verifySignedTx.js', async (importOriginal) => ({
    ...await importOriginal(), parseRawTx: (await import('./fakeUtxoChain.js')).parseFakeRawTx,
}));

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

function plan() {
    return {
        jobId: 'doge-resume-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: ACTIONS.map((actionString, index) => ({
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
    crashAfterWrite = Infinity, crashAfterRequest = Infinity, crashWhen = null, autoMine = true,
} = {}) {
    const chain = createFakeUtxoChain({
        source: SOURCE,
        autoMine,
        laneOf: (action) => (action.endsWith('|chunk') ? 'P2SH' : 'OP_RETURN'),
    });
    let journal = structuredClone(plan());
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
            if (writes === crashAfterWrite) throw die(`stopped after store write ${writes}`);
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
                job: plan(),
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
});
