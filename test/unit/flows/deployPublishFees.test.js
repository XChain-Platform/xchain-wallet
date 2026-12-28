// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// @vitest-environment node

// What a multipart publish shows, may pay and pays, from the platform's
// recorded answers through the host's total, the run and the built transactions.

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ quote: null }));
vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({ submitAction: vi.fn() }));
vi.mock('../../../packages/core/src/flows/sendToken.js', () => ({
    normalizeSource: (from) => ({ ...from }), assertValidDestination: vi.fn(),
}));
vi.mock('../../../packages/core/src/flows/composeActionForConfirm.js', async (original) => {
    const real = await original();
    const { applyNativeFeePreflight } = await import('../../../packages/core/src/sdk/nativeFeePreflight.js');
    const { composeUpToEncoder } = await import('../../helpers/composeUpToEncoder.js');
    return {
        ...real,
        composeActionForConfirm: composeUpToEncoder(real.composeActionForConfirm, applyNativeFeePreflight, seen),
    };
});

import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { deployChunkedRun } from '../../../packages/core/src/flows/deployChunked.js';
import { LANES, publishBench, scaled, withoutCoinPrice } from '../../helpers/deployPublishBench.js';

const REFUSED_LOAD = 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)';
const units = (value) => Math.round(Number(value) * 1e8);
const legs = (bench) => (bench.paid || []).map(([leg]) => leg);
const coinPaid = (bench) => (bench.paid || []).map(([, quote]) => Number(quote?.requiredFeeSatsExact ?? 0));
const sum = (values) => values.reduce((total, value) => total + value, 0);
const paused = (code) => ({ name: 'DeployStoppedError', code });

async function run(bench, lane, total, { stop, ...extra } = {}) {
    submitAction.mockImplementation(bench.submitter(() => seen.quote, stop));
    return deployChunkedRun(bench.runOptions(total, { payFeeInNativeCoin: lane.inCoin || undefined, ...extra }));
}
/** Stop the run just before the given leg is signed. */
const before = (leg) => (now) => { if (now === leg) throw new Error('interrupted'); };

// The waits between two reads keep their number and lose their length.
const realTimeout = globalThis.setTimeout;
vi.stubGlobal('setTimeout', (fn, ms, ...args) => realTimeout(fn, Math.min(Number(ms) || 0, 2), ...args));
afterAll(() => { vi.unstubAllGlobals(); });

beforeEach(() => { submitAction.mockReset(); seen.quote = null; });

const cases = [];
for (const name of Object.keys(LANES)) {
    for (const contract of ['startupParts', 'plainParts']) {
        for (const height of ['before', 'window', 'after']) {
            for (const today of [false, true]) cases.push([name, contract, height, today ? 'today' : 'candidate', today]);
        }
    }
}

describe('a four-part publish', () => {
    it.each(cases)('%s, %s, %s, %s answers: the total is the price of every part', async (name, contract, height, _label, today) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract, height, today });
        const total = await bench.review();
        expect(total).toMatchObject({ multipartFee: true, transactionCount: 5 });
        expect(bench.asked.slice().sort()).toEqual([0, 1, 2, 3, 'final', 'whole']);

        const result = await run(bench, lane, total);
        expect(result.contractActionIndex).toBeTruthy();
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        const complete = bench.answers.finalComplete;
        const startup = contract === 'startupParts' ? complete.constructorFees?.chosenLimit : null;
        if (lane.inCoin) {
            // The amounts in the transactions, the amounts quoted for them and the shown total agree.
            const amounts = coinPaid(bench);
            expect(bench.built.flat()).toEqual(amounts);
            expect(String(sum(amounts))).toBe(total.requiredFeeSatsExact);
            const due = Number(startup?.nativeSatsExact ?? complete.requiredFeeSatsExact);
            expect(amounts.at(-1)).toBe(Math.max(due, lane.coin === 'BTC' ? 546 : 0));
            expect(BigInt(total.limitFeeSatsExact)).toBe((BigInt(total.requiredFeeSatsExact) * 110n) / 100n);
        } else {
            const start = contract === 'startupParts' && bench.answers.whole.constructorFees
                ? units(bench.answers.whole.constructorFees.chosenLimit.xchain) - units(bench.answers.whole.constructorFees.least.xchain) : 0;
            const parts = sum(bench.answers.parts.map((part) => units(part.xchainFee)));
            const booked = parts + units(bench.answers.booked.xchain) + start;
            const quoted = parts + units(bench.answers.whole.xchainFee) + start;
            expect(units(total.xchainFee)).toBe(quoted);
            expect(units(total.limitXchainFee)).toBe(Math.floor((quoted * 110) / 100));
            // In the window the platform already quotes the later, higher price.
            if (height === 'window') expect(quoted).toBeGreaterThan(booked);
            else expect(quoted).toBe(booked);
            expect(bench.built.flat()).toEqual([]);
            // Without a start-up price, the gas that code uses comes on top.
            expect(total.startupGasExtra === true).toBe(contract === 'startupParts' && !bench.answers.whole.constructorFees);
        }
    });

    it.each(Object.keys(LANES))('%s: a resumed publish shows and pays only what is left', async (name) => {
        const lane = LANES[name];
        for (const count of [1, 2, 3]) {
            const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
            await run(bench, lane, await bench.review(), { stop: before(count) }).catch(() => {});
            const { id } = bench.record();
            const left = await bench.review({ resumeId: id });
            expect(left.transactionCount).toBe(5 - count);
            bench.paid = [];
            await run(bench, lane, left, { resumeId: id });
            expect(legs(bench)).toEqual([...[0, 1, 2, 3].slice(count), 'final']);
            if (lane.inCoin) expect(String(sum(coinPaid(bench)))).toBe(left.requiredFeeSatsExact);
            expect(bench.record().stage).toBe('done');
        }
    });

    it.each(Object.keys(LANES))('%s: a dropped part is priced and sent again', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        await run(bench, lane, await bench.review(), {
            stop: async (leg, opts) => {
                if (leg !== 1) return;
                opts.onProgress('waiting', { txid: 'dropped' });
                await Promise.resolve();
                throw new Error('interrupted');
            },
        }).catch(() => {});
        const { id } = bench.record();
        const left = await bench.review({ resumeId: id });
        expect(left.transactionCount).toBe(4);
        await run(bench, lane, left, { resumeId: id });
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });
});

describe('a price that moves during the run', () => {
    it.each(Object.keys(LANES))('%s: pays each part at its price up to the approved limit', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        bench.change = (quote) => scaled(quote, 1.06);
        await run(bench, lane, total);
        expect(legs(bench)).toHaveLength(5);
        if (lane.inCoin) {
            expect(sum(coinPaid(bench))).toBeGreaterThan(Number(total.requiredFeeSatsExact));
            expect(sum(coinPaid(bench))).toBeLessThanOrEqual(Number(total.limitFeeSatsExact));
        }
    });

    it.each(['Litecoin', 'Dogecoin'])('%s: pauses before the part that would pass the limit', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        bench.change = (quote) => scaled(quote, 1.2);
        await expect(run(bench, lane, total)).rejects.toMatchObject(paused('fee-over-limit'));
        expect(sum(coinPaid(bench))).toBeLessThanOrEqual(Number(total.limitFeeSatsExact));
        expect(bench.record()).toMatchObject({ stage: 'assembling', deployTxid: null });
        expect(bench.record().chunks.every((chunk) => chunk.actionIndex)).toBe(true);
    });

    it.each(Object.keys(LANES))('%s: a new start-up price in the middle of the run is approved again', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts', height: 'before' });
        const later = publishBench({ coin: lane.coin, contract: 'startupParts', height: 'after' });
        const total = await bench.review();
        bench.change = (quote, leg) => {
            if (leg === 'final') return later.answers.finalComplete;
            return leg === 'whole' && bench.sent.size === 4 ? later.answers.whole : quote;
        };
        await expect(run(bench, lane, total)).rejects.toMatchObject(paused('fee-over-limit'));
        expect(legs(bench)).toEqual([0, 1, 2, 3]);

        bench.change = (quote, leg) => (leg === 'final' ? later.answers.finalComplete : later.answers.whole);
        const { id } = bench.record();
        await run(bench, lane, await bench.review({ resumeId: id }), { resumeId: id });
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(bench.record().stage).toBe('done');
    });

    it('needs an approved limit before the first part', async () => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts' });
        await expect(run(bench, LANES.Litecoin, null)).rejects.toMatchObject(paused('fee-not-checked'));
        expect(bench.record()).toBeNull();
        expect(bench.built).toEqual([]);
    });
});

describe('a quote that cannot be read', () => {
    const busy = { supported: true, valid: false, busy: true, retryable: true, error: 'fee quote busy' };
    const unread = {
        'is busy': () => ({ ...busy }),
        'fails': () => () => { throw new Error('network'); },
        'has no coin price': (quote) => withoutCoinPrice(quote),
        'has no amount': (quote) => ({ ...withoutCoinPrice(quote), xchainFee: null }),
        'did not finish': (quote) => ({ ...withoutCoinPrice(quote), error: 'dry-run produced no status' }),
        'has another price fault': (quote) => withoutCoinPrice(quote, 'invalid: ORACLE_ADDRESS (no effective oracle price)'),
    };
    const kinds = [];
    for (const name of Object.keys(LANES)) {
        for (const kind of Object.keys(unread)) {
            if (LANES[name].inCoin || kind !== 'has no coin price') kinds.push([name, kind]);
        }
    }

    it.each(kinds)('%s: the run waits, pauses and finishes later when the last quote %s', async (name, kind) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        bench.change = (quote, leg) => (leg === 'final' ? unread[kind](quote) : quote);
        await expect(run(bench, lane, total)).rejects.toMatchObject(paused('fee-not-checked'));
        expect(legs(bench)).toEqual([0, 1, 2, 3]);
        const { id } = bench.record();
        expect(bench.record()).toMatchObject({ stage: 'assembling', deployTxid: null });
        expect(await bench.review({ resumeId: id, payFeeInNativeCoin: lane.inCoin })).toBeNull();

        bench.change = (quote) => quote;
        await run(bench, lane, await bench.review({ resumeId: id }), { resumeId: id });
        expect(legs(bench).at(-1)).toBe('final');
        expect(bench.record().stage).toBe('done');
    }, 60000);

    it.each(Object.keys(LANES))('%s: a quote that is busy once does not stop the run', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        const first = new Set();
        bench.change = (quote, leg) => {
            if (first.has(leg)) return quote;
            first.add(leg);
            return { ...busy };
        };
        await run(bench, lane, total);
        expect(bench.record().stage).toBe('done');
    }, 60000);

    it.each(Object.keys(LANES))('%s: asks a busy service four times for the price of one part and then pauses', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        for (const leg of [1, 'final']) {
            const saved = bench.record()?.id;
            bench.change = (quote, now) => (now === leg ? { ...busy } : quote);
            bench.asked.length = 0;
            await expect(run(bench, lane, total, saved ? { resumeId: saved } : {})).rejects.toMatchObject(paused('fee-not-checked'));
            // The build and the run each ask about an XCHAIN payer's part, side by side.
            await vi.waitFor(() => expect(bench.asked.filter((now) => now === leg)).toHaveLength(lane.inCoin ? 4 : 8));
        }
    }, 60000);

    it.each(Object.keys(LANES))('%s: a final refusal in the middle of the run keeps its own reason and the saved parts', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        const error = 'invalid: VERSION (unknown)';
        bench.change = (quote, leg) => (leg === 2 ? { ...quote, valid: false, error } : quote);
        await expect(run(bench, lane, total)).rejects.toMatchObject({ name: 'NativeFeeForfeitError', quote: { error } });
        expect(legs(bench)).toEqual([0, 1]);
        expect(bench.record()).toMatchObject({ stage: 'chunking', failureCode: null });
    }, 60000);

    it('leaves the review without a total when one part has no price', async () => {
        const bench = publishBench({
            coin: 'LTC', contract: 'plainParts', change: (quote, leg) => (leg === 2 ? unread.fails(quote) : quote),
        });
        expect(await bench.review()).toBeNull();
    }, 60000);

    it('stops the reads of an older edit', async () => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts' });
        let open;
        const gate = new Promise((resolve) => { open = resolve; });
        bench.change = (quote) => () => gate.then(() => quote);
        const older = bench.review({ previewId: 'form' });
        await vi.waitFor(() => expect(bench.asked).toHaveLength(4));
        bench.change = (quote) => quote;
        const newer = await bench.review({ previewId: 'form' });
        open();
        expect(await older).toBeNull();
        expect(newer.multipartFee).toBe(true);
        expect(bench.asked).toHaveLength(10);
    });
});

describe('a missing coin price', () => {
    const XCHAIN = LANES['Bitcoin with XCHAIN'];
    const inXchain = { payFeeInNativeCoin: false };
    const publishes = [];
    for (const contract of ['startupParts', 'plainParts']) {
        for (const height of ['before', 'window', 'after']) {
            for (const today of [false, true]) publishes.push([contract, height, today ? 'today' : 'candidate', today]);
        }
    }

    it.each(publishes)('changes nothing for a payer in XCHAIN: %s, %s, %s answers', async (contract, height, _label, today) => {
        const bench = publishBench({ coin: 'BTC', contract, height, today });
        const usual = await bench.review(inXchain);
        bench.change = (quote) => withoutCoinPrice(quote, 'invalid oracle price for BTC/USD');
        bench.asked.length = 0;
        const total = await bench.review(inXchain);
        for (const key of ['xchainFee', 'limitXchainFee', 'transactionCount', 'multipartFee', 'startupGasExtra', 'constructorFeeSelected']) {
            expect(total[key], key).toEqual(usual[key]);
        }
        expect(Object.keys(total).filter((key) => /native|sats|acceptable/i.test(key))).toEqual([]);
        // No price is waited for: each part is asked about once.
        expect(bench.asked.slice().sort()).toEqual([0, 1, 2, 3, 'final', 'whole']);

        await run(bench, XCHAIN, total);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(bench.built.flat()).toEqual([]);
        expect(bench.record().stage).toBe('done');
    });

    it.each([0, 1, 2, 3, 'final', 'whole'])('does not stop a payer in XCHAIN when only the answer for %s lacks it', async (missing) => {
        const bench = publishBench({ coin: 'BTC', contract: 'startupParts' });
        const usual = await bench.review(inXchain);
        bench.change = (quote, leg) => (leg === missing ? withoutCoinPrice(quote) : quote);
        const total = await bench.review(inXchain);
        expect(total).toMatchObject({ xchainFee: usual.xchainFee, limitXchainFee: usual.limitXchainFee });
        await run(bench, XCHAIN, total);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('lets a payer in XCHAIN resume, within a limit for the parts still to send', async () => {
        const bench = publishBench({ coin: 'BTC', contract: 'startupParts' });
        const whole = await bench.review(inXchain);
        bench.change = (quote) => withoutCoinPrice(quote);
        await run(bench, XCHAIN, whole, { stop: before(3) }).catch(() => {});
        const { id } = bench.record();
        const left = await bench.review({ resumeId: id, ...inXchain });
        const { parts, whole: source } = bench.answers;
        const due = units(parts[3].xchainFee) + units(source.constructorFees.chosenLimit.xchain);
        expect(left.transactionCount).toBe(2);
        expect(units(left.xchainFee)).toBe(due);
        expect(units(left.limitXchainFee)).toBe(Math.floor((due * 110) / 100));

        // A price the first limit would cover is over the limit for what is left.
        const dearer = (quote) => {
            const next = withoutCoinPrice(quote);
            const more = (value) => (Number(value) * 1.2).toFixed(8);
            next.xchainFee = more(next.xchainFee);
            for (const fee of Object.values(next.constructorFees || {})) fee.xchain = more(fee.xchain);
            return next;
        };
        expect(due * 1.2).toBeLessThan(units(whole.limitXchainFee));
        bench.change = dearer;
        await expect(run(bench, XCHAIN, left, { resumeId: id })).rejects.toMatchObject(paused('fee-over-limit'));
        bench.change = (quote) => withoutCoinPrice(quote);
        await run(bench, XCHAIN, await bench.review({ resumeId: id, ...inXchain }), { resumeId: id });
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(bench.record().stage).toBe('done');
    });

    it('waits for an answer that has no amount either', async () => {
        const bench = publishBench({ coin: 'BTC', contract: 'startupParts' });
        const usual = await bench.review(inXchain);
        const first = new Set();
        bench.change = (quote, leg) => {
            const next = withoutCoinPrice(quote);
            if (first.has(leg)) return next;
            first.add(leg);
            return { ...next, xchainFee: null };
        };
        expect(await bench.review(inXchain)).toMatchObject({ xchainFee: usual.xchainFee });
    });

    it.each(Object.keys(LANES).filter((name) => LANES[name].inCoin))('%s: leaves no total and stops before the first part', async (name) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review({ payFeeInNativeCoin: true });
        bench.change = (quote) => withoutCoinPrice(quote);
        expect(await bench.review({ payFeeInNativeCoin: true })).toBeNull();
        // A request that does not name the payer is answered as for a coin payer.
        expect(await bench.review()).toBeNull();
        await expect(run(bench, lane, total)).rejects.toMatchObject(paused('fee-not-checked'));
        expect(legs(bench)).toEqual([]);
        expect(bench.record()).toBeNull();
    });

    it('never hides a final refusal, for either payer', async () => {
        for (const [name, lane] of Object.entries(LANES)) {
            const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
            const total = await bench.review({ payFeeInNativeCoin: lane.inCoin });
            bench.change = (quote, leg) => (leg === 'whole' ? { ...withoutCoinPrice(quote, REFUSED_LOAD), xchainFee: null } : withoutCoinPrice(quote));
            expect(await bench.review({ payFeeInNativeCoin: lane.inCoin }), name).toMatchObject({ valid: false, error: REFUSED_LOAD });
            await expect(run(bench, lane, total), name).rejects.toMatchObject({ code: expect.stringMatching(/^contract-refused/) });
            expect(legs(bench)).toEqual([]);
        }
        const bench = publishBench({ coin: 'BTC', contract: 'startupParts' });
        const total = await bench.review(inXchain);
        const error = 'invalid: CODE_HASH (assembly mismatch)';
        bench.change = (quote, leg) => (leg === 'final' ? { ...quote, valid: false, error } : withoutCoinPrice(quote));
        expect(await bench.review(inXchain)).toMatchObject({ valid: false, error });
        await expect(run(bench, XCHAIN, total)).rejects.toMatchObject(paused('final-part-refused'));
        expect(legs(bench)).toEqual([0, 1, 2, 3]);
    });
});

describe('a source the network refuses to load', () => {
    const refuse = (extra) => (quote, leg) => (leg === 'whole'
        ? { ...quote, valid: false, error: REFUSED_LOAD }
        : { ...quote, ...extra });

    it('is refused in the review and before the first part', async () => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts', change: refuse() });
        expect(await bench.review()).toMatchObject({ valid: false, error: REFUSED_LOAD });
        bench.change = (quote) => quote;
        const total = await bench.review();
        bench.change = refuse();
        await expect(run(bench, LANES.Litecoin, total)).rejects.toMatchObject(paused('contract-refused'));
        expect(bench.record()).toBeNull();
        expect(bench.built).toEqual([]);
    });

    it.each([
        ['is not in force yet', { constructorRuleLookahead: true }, 'contract-refused-soon', 'chunking'],
        ['is in force', {}, 'contract-refused', 'failed'],
    ])('ends a saved publish only once the limit %s', async (_name, extra, code, stage) => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts' });
        const total = await bench.review();
        await run(bench, LANES.Litecoin, total, { stop: before(2) }).catch(() => {});
        bench.change = refuse(extra);
        await expect(run(bench, LANES.Litecoin, total, { resumeId: bench.record().id })).rejects.toMatchObject(paused(code));
        expect(bench.record().stage).toBe(stage);
        expect(legs(bench)).toEqual([0, 1]);
    });

    it.each(['Litecoin', 'Bitcoin with XCHAIN'])('%s: ends before the last part when the parts on chain do not make the source', async (name) => {
        const bench = publishBench({ coin: LANES[name].coin, contract: 'startupParts' });
        const total = await bench.review();
        bench.change = (quote, leg) => (leg === 'final'
            ? { ...quote, valid: false, error: 'invalid: CODE_HASH (assembly mismatch)' } : quote);
        await expect(run(bench, LANES[name], total)).rejects.toMatchObject(paused('final-part-refused'));
        expect(bench.record().stage).toBe('failed');
        expect(legs(bench)).toEqual([0, 1, 2, 3]);
    });

    it('never hides a contract the last part already created', async () => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts' });
        const total = await bench.review();
        bench.final = () => { throw new Error('explorer down'); };
        await expect(run(bench, LANES.Litecoin, total)).rejects.toThrow(/can be resumed/);
        bench.final = null;
        bench.change = refuse();
        const { id } = bench.record();
        const result = await run(bench, LANES.Litecoin, total, { resumeId: id });
        expect(result.contractActionIndex).toBeTruthy();
        expect(bench.record()).toMatchObject({ stage: 'done', failureCode: null });
        expect(legs(bench).filter((leg) => leg === 'final')).toHaveLength(1);
    });
});

describe('the result of the last part', () => {
    const USED = { LTC: 3_235_500, BTC: 981_500 };
    const detail = (status, blockIndex) => () => ({
        status, assembly_status: status, deployed_contract_index: null, block_index: blockIndex,
    });
    const results = [
        ['invalid: insufficient funds (GAS)', 'used', 'xchain-short', false],
        ['invalid: insufficient native coin fee (paid: 1, minimum: 2)', 'used', 'coin-fee-refused', false],
        ['invalid: no current oracle price for XCHAIN/USD', 'used', 'coin-fee-refused', false],
        ['invalid: SOURCE (sleeping)', 'unused', 'source-asleep', false],
        ['invalid: SOURCE (sleeping)', 'used', 'final-part-refused', true],
        ['invalid: BLOCK_LIMIT', 'unused', 'final-part-retry', false],
        ['invalid: BLOCK_LIMIT', 'used', 'final-part-refused', true],
        ['failed', 'unused', 'start-up-failed', false],
        ['out_of_resource', 'unread', 'start-up-failed', false],
        ['reverted', 'used', 'constructor-failed', true],
        ['invalid: CODE_HASH (chunk group consumed)', 'used', 'final-part-refused', true],
        ['invalid: CODE_HASH (missing chunk 2)', 'used', 'final-part-retry', false],
        ['invalid: COOLDOWN_BLOCKS (out of range)', 'unused', 'final-part-refused', true],
        ['invalid: SLASH_DESTINATION (unresolvable ^id)', 'unused', 'final-part-retry', false],
        [REFUSED_LOAD, 'used', 'contract-refused', true],
    ];
    const all = [];
    for (const name of ['Litecoin', 'Bitcoin with XCHAIN']) for (const row of results) all.push([name, ...row]);

    it.each(all)('%s: "%s" with its parts %s is %s', async (name, status, height, code, final) => {
        const lane = LANES[name];
        const bench = publishBench({ coin: lane.coin, contract: 'startupParts' });
        const total = await bench.review();
        const start = USED[lane.coin];
        bench.final = detail(status, { used: start, unused: start - 1, unread: undefined }[height]);
        await expect(run(bench, lane, total)).rejects.toMatchObject(paused(code));
        const { id } = bench.record();
        expect(bench.record()).toMatchObject({ stage: final ? 'failed' : 'assembling', failureCode: code, failureReason: status });

        // Only a saved publish whose last part can still work sends it again, once.
        const firstFinal = [...bench.sent.keys()].at(-1);
        bench.final = (index) => (`tx${index}` === firstFinal ? detail(status, { used: start, unused: start - 1 }[height])()
            : { status: 'valid', assembly_status: 'valid', deployed_contract_index: index });
        const again = run(bench, lane, total, { resumeId: id });
        if (final) {
            await expect(again).rejects.toMatchObject(paused(code));
        } else {
            expect((await again).contractActionIndex).toBeTruthy();
            expect(bench.record()).toMatchObject({ stage: 'done', failureCode: null, failureReason: null });
        }
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final', ...(final ? [] : ['final'])]);
    });

    it.each([
        ['cannot be read', () => { throw new Error('explorer down'); }],
        ['says nothing', () => ({ status: '', assembly_status: null, deployed_contract_index: null })],
        ['still waits for parts', () => ({ status: 'pending: x', assembly_status: 'pending: CODE_HASH (awaiting chunks)', deployed_contract_index: null })],
    ])('stays unfinished and is read again when it %s', async (_name, final) => {
        const bench = publishBench({ coin: 'LTC', contract: 'startupParts' });
        const total = await bench.review();
        bench.final = final;
        await expect(run(bench, LANES.Litecoin, total)).rejects.toThrow(/can be resumed/);
        expect(bench.record()).toMatchObject({ stage: 'assembling', deployTxid: expect.any(String), failureCode: null });
        const { id } = bench.record();
        await expect(run(bench, LANES.Litecoin, total, { resumeId: id })).rejects.toThrow(/can be resumed/);
        bench.final = null;
        await run(bench, LANES.Litecoin, total, { resumeId: id });
        expect(bench.record().stage).toBe('done');
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });
});
