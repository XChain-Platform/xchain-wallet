// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('../buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('xchain-sdk/src/carrier/bind_action_carrier.js', () => ({
    assertCarrierBinding: vi.fn(), assertPhaseFundingBound: vi.fn(),
}));
vi.mock('xchain-sdk/src/carrier/bind_reveal_inputs.js', () => ({ assertRevealInputsBound: vi.fn() }));

import {
    INPUTS_RESERVED_WAIT_MS,
    runJob,
} from '../../../../packages/core/src/flows/largeMultiSend/runJob.js';
import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';
import { createFakeUtxoChain } from './fakeUtxoChain.js';

// Passes every encoder call straight through, for suites whose subject is not the budget.
const unbudgeted = { call: (_method, invoke) => invoke() };

// The encoder's hold on a build's inputs.
const HOLD_MS = 5 * 60_000;

const SOURCE = Object.freeze({
    address: 'nZdogeHeldInputsSource',
    publicKey: `02${'44'.repeat(32)}`,
    addressId: 'doge-address-1',
});
// One OP_RETURN slice, then two P2SH chunk slices.
const ACTIONS = Object.freeze([
    'SEND|1|DANK|recipient-a|1',
    'SEND|1|DANK|recipient-b|2|chunk',
    'SEND|1|DANK|recipient-c|3|chunk',
]);

function plan() {
    return {
        jobId: 'doge-held-inputs-job',
        chain: 'dogecoin-mainnet',
        from: SOURCE,
        carrier: 'data',
        batches: ACTIONS.map((actionString, index) => ({
            index, firstRow: index, rowCount: 1, actionString,
        })),
    };
}

class Crash extends Error {}

const BUILDS = new Set(['create_tx', 'spend_p2sh']);
const outpoint = (point) => `${point.txid}:${point.vout}`;

function refusal(message, code) {
    return Object.assign(new Error(`Encoder RPC error: ${message}`), { code });
}

// The encoder holds every input a build selects for HOLD_MS. A build naming a
// held input is refused; a build choosing its own inputs is refused when every
// candidate is held. Each build's reply can be lost: the encoder has built and
// holds the inputs, and the process that asked never sees the reply.
function world({ loseReplyOfBuild = Infinity } = {}) {
    const chain = createFakeUtxoChain({
        source: SOURCE,
        laneOf: (action) => (action.endsWith('|chunk') ? 'P2SH' : 'OP_RETURN'),
    });
    const held = new Map();
    let journal = structuredClone(plan());
    let builds = 0;
    let dead = false;
    let controller = null;
    const violations = [];
    const progress = [];

    function holding(points) {
        const now = Date.now();
        return points.filter((point) => (held.get(outpoint(point)) ?? 0) > now);
    }

    const store = {
        get: async () => structuredClone(journal),
        put: async (next) => {
            if (dead) throw new Crash('process is down');
            journal = structuredClone(next);
        },
    };
    chain.hooks.beforeRequest = async (method, args) => {
        if (dead) throw new Crash('process is down');
        const [params] = args;
        if (method === 'create_tx' && Array.isArray(params?.utxos)) {
            const taken = holding(params.utxos);
            if (taken.length > 0) {
                throw refusal(`options.exactInputs names ${taken.length} outpoint(s) reserved by a `
                    + 'transaction built in the last 5 minutes; exact-input mode cannot drop them', 'INPUT_RESERVED');
            }
        } else if (method === 'create_tx') {
            const candidates = (await chain.sdk.encoder.getUTXOs(SOURCE.address)).utxos;
            if (candidates.length > 0 && holding(candidates).length === candidates.length) {
                throw refusal(`insufficient funds: all ${candidates.length} candidate input(s) are reserved `
                    + 'by a transaction built in the last 5 minutes; broadcast that transaction and wait for '
                    + 'its change to appear, or wait for the reservation to lapse', 'INSUFFICIENT_FUNDS');
            }
        } else if (method === 'spend_p2sh') {
            const commitInputs = [...chain.txs.values()]
                .filter((tx) => tx.txid === params.p2shHash)
                .flatMap((tx) => tx.outputs.map((_output, vout) => ({ txid: tx.txid, vout })));
            if (holding(commitInputs).length > 0) {
                throw refusal('options.exactInputs names 1 outpoint(s) reserved by a transaction built '
                    + 'in the last 5 minutes', 'INPUT_RESERVED');
            }
        }
        if (method === 'broadcast_tx' && !journal.batches.some((batch) => (
            ['fundingTxHex', 'signedHex', 'txHex', 'commitTxHex', 'revealTxHex'].some((field) => batch[field] === args[0])
        ))) {
            violations.push(`relayed ${args[0]} before the journal held it`);
        }
    };
    chain.hooks.afterRequest = async (method, _args, value) => {
        if (!BUILDS.has(method)) return;
        const until = Date.now() + HOLD_MS;
        for (const input of chain.psbts.get(value.psbt)?.inputs ?? []) held.set(outpoint(input), until);
        builds += 1;
        if (builds === loseReplyOfBuild) {
            dead = true;
            const crash = new Crash(`reply to build ${builds} lost`);
            controller?.abort(crash);
            throw crash;
        }
    };
    const sign = chain.signer.signPsbt.bind(chain.signer);
    chain.signer.signPsbt = async (input) => {
        if (dead) throw new Crash('process is down');
        const role = chain.roleOfPsbt(input.psbtHex);
        const batch = journal.batches.find((item) => item.actionString === chain.actionOfPsbt(input.psbtHex));
        if (role === 'reveal' && batch?.revealTxHex) violations.push(`signed a second reveal for batch ${batch.index}`);
        if ((role === 'commit' || role === 'carrier') && (batch?.commitTxHex || batch?.signedHex)) {
            violations.push(`signed a second ${role} for batch ${batch.index}`);
        }
        if (role === 'funding' && journal.batches.every((item) => item.fundingOutpoint)) {
            violations.push('signed a second funding wave');
        }
        return sign(input);
    };

    // Runs one process lifetime to its end, moving the clock a second at a time.
    async function runOnce() {
        dead = false;
        controller = new AbortController();
        const started = Date.now();
        let settled = false;
        const run = runJob({
            job: plan(),
            store,
            reconcile: reconcileJob,
            estimateFee: async (current) => ({ batchValues: current.batches.map(() => 5_000) }),
            signer: chain.signer,
            sdk: chain.sdk,
            signal: controller.signal,
            encoderPacer: unbudgeted,
            onProgress: async (phase, data) => { progress.push({ phase, ...data }); },
        }).then(
            (result) => ({ outcome: result.status }),
            (error) => {
                if (error instanceof Crash || controller.signal.reason instanceof Crash) return { outcome: 'crashed' };
                return { outcome: 'threw', error };
            },
        ).finally(() => { settled = true; });
        for (let step = 0; step < 3_600 && !settled; step += 1) await vi.advanceTimersByTimeAsync(1_000);
        const { outcome, error } = await run;
        return { outcome, error, elapsedMs: Date.now() - started };
    }

    return { chain, violations, progress, runOnce, builds: () => builds };
}

describe('large multi-send resume after a lost build reply', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('waits out the hold on its own inputs and pays every slice once after any lost build reply', async () => {
        const clean = world();
        expect((await clean.runOnce()).outcome).toBe('complete');
        const buildCount = clean.builds();
        expect(buildCount).toBeGreaterThanOrEqual(5);

        for (let lost = 1; lost <= buildCount; lost += 1) {
            const w = world({ loseReplyOfBuild: lost });
            const first = await w.runOnce();
            const resume = await w.runOnce();
            expect({
                lost,
                first: first.outcome,
                resume: resume.outcome,
                error: resume.error?.message ?? null,
                deliveries: [...w.chain.deliveries].sort(),
                fundingWaves: w.chain.accepted.filter((tx) => tx.role === 'funding').length,
                violations: w.violations,
                held: w.progress.some((event) => event.phase === 'inputs-reserved'),
            }).toEqual({
                lost,
                first: 'crashed',
                resume: 'complete',
                error: null,
                deliveries: [...ACTIONS].sort(),
                fundingWaves: 1,
                violations: [],
                held: true,
            });
            expect(resume.elapsedMs).toBeLessThanOrEqual(INPUTS_RESERVED_WAIT_MS);
        }
    });

    it('gives the refusal back once the hold outlasts the wait', async () => {
        expect(INPUTS_RESERVED_WAIT_MS).toBe(6 * 60_000);
        const w = world({ loseReplyOfBuild: 1 });
        await w.runOnce();
        const originalHook = w.chain.hooks.beforeRequest;
        w.chain.hooks.beforeRequest = async (method, args) => {
            if (method === 'create_tx') {
                throw refusal('insufficient funds: all 1 candidate input(s) are reserved by a transaction '
                    + 'built in the last 5 minutes', 'INSUFFICIENT_FUNDS');
            }
            return originalHook(method, args);
        };
        const resume = await w.runOnce();
        expect(resume.outcome).toBe('threw');
        expect(resume.error.message).toMatch(/reserved by a transaction built in the last 5 minutes/);
        expect(resume.elapsedMs).toBeGreaterThanOrEqual(INPUTS_RESERVED_WAIT_MS);
        expect(resume.elapsedMs).toBeLessThan(INPUTS_RESERVED_WAIT_MS + 60_000);
        expect(w.chain.deliveries).toEqual([]);
    });

    it('fails a build at once on any other encoder refusal', async () => {
        const w = world();
        w.chain.hooks.beforeRequest = async (method) => {
            if (method === 'create_tx') throw refusal('insufficient funds: no spendable inputs available', 'INSUFFICIENT_FUNDS');
        };
        const run = await w.runOnce();
        expect(run.outcome).toBe('threw');
        // The clock moves in one-second steps, so a run that ends at once reads one step.
        expect(run.elapsedMs).toBeLessThanOrEqual(1_000);
        expect(w.progress.some((event) => event.phase === 'inputs-reserved')).toBe(false);
    });
});
