// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: test/e2e/fixtures/priceSeed.js - the venue price fixture.
//
// Test infrastructure testing test infrastructure, and it earns its keep the
// same way the timeout-budget suite does: everything here is invisible when it
// is wrong. A seed with the anchors transposed still writes two perfectly valid
// rows, and the venue then reports "no current oracle price" forever while the
// table looks full - which is exactly how three campaign sessions were lost.
// The arithmetic is pinned here, where it fails in milliseconds, instead of on
// a shared chain ninety seconds into a spec.

import { describe, it, expect } from 'vitest';
import {
    BASE_ROUNDS,
    LEGACY_DB_HIT_GAS,
    MAX_FEE_SHARE_OF_FUNDING,
    MEASURED_LEGACY_SWEEP_DB_HITS,
    MIN_SEED_MARGIN_SECONDS,
    NATIVE_FEE_ONLY,
    ORACLE_MAX_PRICE_AGE_SECONDS,
    PRICE_SEED_MARKER_FLOOR,
    SYNTHETIC_ROUNDS,
    FEED_DAY_ROUNDS,
    VENUE_PRICE,
    XCHAIN_PAIR,
    XCHAIN_USD_PRICE,
    clearStaleSeedRows,
    planPairRows,
    planSeedRows,
    priceBand,
    priceVerdict,
    readStateScript,
    seedMarginSeconds,
    selectedSnapshot,
    settlePrice,
    unusablePriceMessage,
    venueDisagreement,
    writePriceSeedRows,
    writeRowsScript,
} from '../../e2e/fixtures/priceSeed.js';

const CHAIN = 1_785_300_000;
const WALL = CHAIN + 9_000;   // the idle regime: chain trails wall by 2.5h

describe('e2e price seed', () => {
    describe('planPairRows anchoring', () => {
        it('gives the wall anchor to the HIGHEST round and the tip to the rest', () => {
            const rows = planPairRows({
                coinPair: 'LTC/USD', price: '30.00000000',
                baseRounds: BASE_ROUNDS.coin, chainTime: CHAIN, wallTime: WALL,
            });

            expect(rows.map((r) => r.roundNumber)).toEqual([888100002, 888100012]);
            // The pairing is the whole fixture. Selection is ORDER BY round
            // DESC and the staleness guard runs after it, so a wall-stamped row
            // at the LOW round would be hidden by a tip-stamped high round off
            // Bitcoin, and on Bitcoin the high round would be selected and then
            // rejected as stale - a pair that looks permanently dead with two
            // correct-looking rows in the table.
            expect(rows[0].blockTimestamp).toBe(CHAIN);
            expect(rows[1].blockTimestamp).toBe(WALL);
        });

        it('stamps every row at the tip when the chain clock is not behind', () => {
            const rows = planPairRows({
                coinPair: 'BTC/USD', price: '100000.00000000',
                baseRounds: BASE_ROUNDS.coin, chainTime: WALL, wallTime: CHAIN,
            });
            // A row stamped in the chain's future is invisible to the H-3
            // selection gate, not "fresh for longer", so wall clock is only ever
            // used when it is genuinely ahead.
            expect(rows.map((r) => r.blockTimestamp)).toEqual([WALL, WALL]);
        });

        it('adopts a leftover synthetic round so it cannot shadow the seed', () => {
            // The live BTC regtest condition: a previous run's nativeFeeLive
            // sentinels sit ABOVE this fixture's own rounds. Left alone they win
            // selection with whatever stale timestamp they carry.
            const rows = planPairRows({
                coinPair: 'BTC/USD', price: '100000.00000000',
                baseRounds: BASE_ROUNDS.coin, existingRounds: [999200012, 990001],
                chainTime: CHAIN, wallTime: WALL,
            });

            expect(rows.map((r) => r.roundNumber)).toEqual([990001, 888100002, 888100012, 999200012]);
            expect(rows.at(-1)).toMatchObject({ roundNumber: 999200012, blockTimestamp: WALL });
            expect(rows.slice(0, -1).every((r) => r.blockTimestamp === CHAIN)).toBe(true);
        });

        it('never touches a round the tree did not write synthetically', () => {
            // A hub-derived round is real data. Re-stamping it would replace a
            // venue's own oracle output with a fixture and every later run would
            // prove nothing.
            const rows = planPairRows({
                coinPair: 'LTC/USD', price: '30.00000000',
                baseRounds: BASE_ROUNDS.coin, existingRounds: [1948, 2001],
                chainTime: CHAIN, wallTime: WALL,
            });
            expect(rows.map((r) => r.roundNumber)).toEqual([...BASE_ROUNDS.coin]);
        });

        it('does not write the same round twice when the venue already has it', () => {
            const rows = planPairRows({
                coinPair: 'LTC/USD', price: '30.00000000',
                baseRounds: BASE_ROUNDS.coin, existingRounds: [888100002, 888100012],
                chainTime: CHAIN, wallTime: WALL,
            });
            expect(rows).toHaveLength(2);
        });

        it('refuses a missing or nonsense clock rather than seeding an epoch row', () => {
            // A zero chainTime is what a read against an empty `blocks` table
            // returns; seeding at 1970 writes rows no block can ever use, and
            // the failure would present as "the seed did not work".
            expect(() => planPairRows({
                coinPair: 'LTC/USD', price: '30.00000000',
                baseRounds: BASE_ROUNDS.coin, chainTime: 0, wallTime: WALL,
            })).toThrow(/chainTime/);
            expect(() => planPairRows({
                coinPair: 'LTC/USD', price: '30.00000000',
                baseRounds: BASE_ROUNDS.coin, chainTime: CHAIN, wallTime: NaN,
            })).toThrow(/wallTime/);
        });
    });

    describe('planSeedRows', () => {
        it('prices both pairs a fee-bearing action needs', () => {
            const rows = planSeedRows({ regtestCoin: 'RLTC', chainTime: CHAIN, wallTime: WALL });
            const pairs = [...new Set(rows.map((r) => r.coinPair))];
            expect(pairs).toEqual([XCHAIN_PAIR, 'LTC/USD']);
            // Both halves are required: the gas amount is XCHAIN-denominated and
            // the native fee converts it through the coin price, so a run with
            // only one of them fails on the other with the identical message.
            expect(rows.filter((r) => r.coinPair === XCHAIN_PAIR)).toHaveLength(2);
            expect(rows.filter((r) => r.coinPair === 'LTC/USD')).toHaveLength(2);
        });

        it('uses the gas-token price production actually publishes', () => {
            const rows = planSeedRows({ regtestCoin: 'RBTC', chainTime: CHAIN, wallTime: WALL });
            expect(rows.filter((r) => r.coinPair === XCHAIN_PAIR).every((r) => r.price === XCHAIN_USD_PRICE))
                .toBe(true);
            expect(XCHAIN_USD_PRICE).toBe('2.00000000');
        });

        it('keeps Litecoin under the measured dust ceiling', () => {
            // Not a preference. At $100 a place-bet's fee prices at 2000 sats
            // against LTC's 5460-sat dust floor and is refused outright, so
            // betting is unusable; break-even is ~$36.6.
            expect(Number(VENUE_PRICE.RLTC.price)).toBeLessThan(36.6);
        });

        it('derives that ceiling instead of remembering it', () => {
            // The same $36.6 the assertion above pins, recomputed from the
            // cheapest fee the suite drives and Litecoin's dust floor. If the
            // gas schedule or the floor ever moves, this is where it is caught
            // - the hand-written number above cannot notice.
            const band = priceBand({ regtestCoin: 'RLTC' });
            expect(band.ceilingUsd).toBeCloseTo(36.63, 2);
        });

        it('refuses a chain it has no fixture price for', () => {
            expect(() => planSeedRows({ regtestCoin: 'RXMR', chainTime: CHAIN, wallTime: WALL }))
                .toThrow(/not a regtest chain/);
        });

        it('seeds every NATIVE-FEE venue from the CHEAPEST fee its suite drives', () => {
            // The band's upper end. Off Bitcoin the protocol fee must be a coin
            // output and there is no XCHAIN-balance lane behind it, so the
            // smallest fee the suite can produce has to buy an above-dust one
            // or the action cannot be submitted at all.
            for (const regtestCoin of NATIVE_FEE_ONLY) {
                const band = priceBand({ regtestCoin });
                expect(band.cheapestFeeSats,
                    `${regtestCoin} seeds ${band.seededUsd}, which prices the cheapest fee the `
                    + `suite drives at ${Math.round(band.cheapestFeeSats)} sats against a `
                    + `${band.dustSats}-sat dust floor; reseed at or under ${band.ceilingUsd}`)
                    .toBeGreaterThan(band.dustSats);
                expect(band.seededUsd).toBeLessThan(band.ceilingUsd);
            }
        });

        it('exempts Bitcoin, which pays a below-dust fee from an XCHAIN balance', () => {
            // Stated as a test rather than a comment because it is the reason
            // the loop above cannot simply cover every venue: at the seeded
            // $100000 the cheapest fee is 2 sats, four hundred times under
            // Bitcoin's own floor, and nothing refuses it.
            expect(NATIVE_FEE_ONLY).not.toContain('RBTC');
            const band = priceBand({ regtestCoin: 'RBTC' });
            expect(band.cheapestFeeSats).toBeLessThan(band.dustSats);
        });

        it('leaves the DEAREST fee affordable out of the funding its specs hand out', () => {
            // The band's lower end, and the half a naive "just seed the coin
            // cheaper" repair breaks. On Litecoin the fee specs fund with
            // `fundAddress`'s one-coin default and drive an ISSUE at 100000
            // gas, the largest fee any of them pays.
            const ltc = priceBand({ regtestCoin: 'RLTC' });
            expect(ltc.dearestFeeSats,
                `RLTC seeds ${ltc.seededUsd}, which prices an ISSUE at `
                + `${Math.round(ltc.dearestFeeSats)} sats - more than a quarter of the one coin `
                + 'fundAddress hands out by default')
                .toBeLessThan(1e8 * MAX_FEE_SHARE_OF_FUNDING);
            expect(ltc.minFundingCoins).toBeLessThan(1);

            // Dogecoin is seeded for the other end of the same trade and is
            // NOT a one-coin venue: at $0.10 a $2 ISSUE is 20 DOGE, so a DOGE
            // spec driving one has to pass an amount rather than take the
            // default. Pinned as the arithmetic fact it is, not as a defect.
            expect(priceBand({ regtestCoin: 'RDOGE' }).minFundingCoins).toBeCloseTo(80, 6);
        });

        it('REGRESSION: the legacy per-DB-hit SWEEP has an EMPTY band, so no reseed fixes it', () => {
            // THE CLAIM THIS FILE EXISTS TO STOP BEING RE-ARGUED. A campaign
            // session read a Litecoin SWEEP refused for a 600-sat fee, blamed
            // the seeded $30, and the next session was pointed at this constant.
            // Measured, the two ends of the band cross: lifting a nine-hit
            // legacy sweep over Litecoin's floor needs a coin price at or under
            // ~$3.30, and an ISSUE stays affordable out of one coin only at $8
            // and up. There is no price that satisfies both, so the repair is a
            // protocol one (a BASE term under the fee), not a fixture one.
            const legacy = priceBand({
                regtestCoin: 'RLTC',
                cheapestGas: MEASURED_LEGACY_SWEEP_DB_HITS * LEGACY_DB_HIT_GAS,
            });
            expect(legacy.ceilingUsd).toBeCloseTo(3.30, 2);
            expect(legacy.floorUsd).toBe(8);
            expect(legacy.emptyBand,
                'the legacy sweep band is no longer empty; if the fee schedule gained a floor, '
                + 'this regression has been fixed at the protocol and the note above is stale')
                .toBe(true);

            // And the unified schedule, which is what closes it: the same
            // smallest sweep priced at a 5000-gas base clears the floor with
            // room to spare at the price already seeded.
            const unified = priceBand({ regtestCoin: 'RLTC', cheapestGas: 5_000 });
            expect(unified.emptyBand).toBe(false);
            expect(unified.cheapestFeeSats).toBeGreaterThan(unified.dustSats);
        });

        it('refuses to band a chain it has no dust floor for', () => {
            expect(() => priceBand({ regtestCoin: 'RXMR' })).toThrow(/not a regtest chain/);
        });

        it('writes only rounds the platform-wide cleanup already knows', () => {
            // A synthetic round outranks every derived round forever and
            // suppressing new seeds cannot retract old rows, so the e2e tree
            // keeps ONE list of every synthetic round for clearSeedSentinels to
            // undo. A wallet-private family would be invisible to that cleanup.
            const rounds = [...BASE_ROUNDS.xchain, ...BASE_ROUNDS.coin];
            expect(rounds.every((r) => SYNTHETIC_ROUNDS.includes(r))).toBe(true);
        });
    });

    describe('priceVerdict', () => {
        it('accepts a quote carrying both prices', () => {
            const v = priceVerdict({
                supported: true, valid: true,
                xchainUsdPrice: '2.00000000', coinUsdPrice: '30.00000000', oracleRound: 888100012,
            });
            expect(v).toMatchObject({ usable: true, coinUsdPrice: '30.00000000', oracleRound: 888100012 });
        });

        it('reads the venue refusal that three sessions mistook for a wallet bug', () => {
            const v = priceVerdict({
                supported: true, valid: false, xchainFee: null,
                error: 'invalid: no current oracle price for LTC/USD (missing or stale beyond 1800s)',
            });
            expect(v.usable).toBe(false);
            expect(v.retryable).toBe(true);
            expect(v.reason).toMatch(/no current oracle price/);
        });

        it('treats a busy quote engine as not-yet, not as a missing price', () => {
            const v = priceVerdict({ busy: true, retryable: true, error: 'fee quote busy (8 quotes already pending); retry shortly' });
            expect(v).toMatchObject({ usable: false, retryable: true });
        });

        it('treats a venue with native fees switched off as unfixable', () => {
            // Seeding and re-mining forever cannot change this answer, so the
            // caller must stop rather than burn its whole retry budget.
            const v = priceVerdict({
                supported: false, valid: false,
                error: 'native coin fee not enabled (no FEE_DESTINATION configured)',
            });
            expect(v).toMatchObject({ usable: false, retryable: false });
        });

        it('rejects a quote whose prices are absent or zero', () => {
            expect(priceVerdict({ supported: true, xchainUsdPrice: '2.00000000' }).usable).toBe(false);
            expect(priceVerdict({ supported: true, xchainUsdPrice: '0', coinUsdPrice: '30' }).usable).toBe(false);
            expect(priceVerdict(null).usable).toBe(false);
            expect(priceVerdict('not json').usable).toBe(false);
        });
    });

    describe('container scripts', () => {
        const rows = planSeedRows({ regtestCoin: 'RLTC', chainTime: CHAIN, wallTime: WALL });

        it('refuses to run anywhere but a regtest indexer', () => {
            // The only database write anywhere in the wallet's test tree. The
            // guard is checked against the CONTAINER's own network, not against
            // anything the caller passed in.
            for (const script of [readStateScript([XCHAIN_PAIR, 'LTC/USD']), writeRowsScript(rows)]) {
                expect(script).toContain("env.INDEXER_NETWORK !== 'regtest'");
                expect(script).toContain('process.exit(2)');
            }
        });

        it('reads its credentials from the container environment and never embeds one', () => {
            const script = writeRowsScript(rows);
            expect(script).toContain('env.INDEXER_DB_PASS');
            // Nothing may be assigned a literal password, and the error path
            // must print a message rather than the mariadb error object, which
            // carries the whole connection config.
            expect(script).not.toMatch(/password:\s*'/);
            expect(script).toContain('err.message');
        });

        it('follows the indexer to the hub DB when one is configured', () => {
            // Once HUB_DB_NAME is set every price lookup goes through that
            // connection, so a seed into the local database would land in a
            // table nothing reads.
            expect(writeRowsScript(rows)).toContain('env.HUB_DB_HOST && env.HUB_DB_NAME');
        });

        it('carries the planned rows and upserts rather than stacking new rounds', () => {
            const script = writeRowsScript(rows);
            expect(script).toContain(JSON.stringify(rows));
            expect(script).toContain('ON DUPLICATE KEY UPDATE');
        });

        it('accepts the venue own regtest oracle and skips every fixture row', async () => {
            const calls = [];
            const query = async (sql, params) => {
                calls.push({ sql, params });
                return [
                    { coin_pair: XCHAIN_PAIR, validator_count: 1, source_action_index: null },
                    { coin_pair: 'LTC/USD', validator_count: 1, source_action_index: null },
                ];
            };
            const skipped = [];

            await expect(writePriceSeedRows(query, rows, PRICE_SEED_MARKER_FLOOR, skipped)).resolves.toBe(0);
            expect(skipped.sort()).toEqual(['LTC/USD', XCHAIN_PAIR].sort());
            expect(calls).toHaveLength(1);
            expect(calls[0].sql).toContain('coin_pair');
            expect(calls[0].sql).toContain("status = 'finalized'");
            expect(calls[0].sql).toContain('INTERVAL 5 MINUTE');
            expect(calls[0].sql).toContain('validator_count');
            expect(calls[0].sql).toContain('source_action_index');
            expect(calls[0].params).toEqual([PRICE_SEED_MARKER_FLOOR]);
        });

        it('seeds a pair the venue oracle skips while standing aside for the pair it prices', async () => {
            // A venue after a fresh regtest genesis: the hub finalized the coin
            // pair every minute but every round "without XCHAIN/USD", since the
            // fresh chain had no XCHAIN market, so XCHAIN/USD went stale.
            const calls = [];
            const query = async (sql, params) => {
                calls.push({ sql, params });
                return calls.length === 1
                    ? [{ coin_pair: 'LTC/USD', validator_count: 1, source_action_index: null }]
                    : { affectedRows: 1 };
            };
            const skipped = [];
            const xchainRows = rows.filter((row) => row.coinPair === XCHAIN_PAIR);

            await expect(writePriceSeedRows(query, rows, PRICE_SEED_MARKER_FLOOR, skipped))
                .resolves.toBe(xchainRows.length);
            expect(xchainRows.length).toBeGreaterThan(0);
            expect(skipped).toEqual(['LTC/USD']);
            const inserted = calls.slice(1).map((call) => call.params[1]);
            expect(inserted.every((pair) => pair === XCHAIN_PAIR)).toBe(true);
        });

        it('still refuses a foreign live oracle before writing any fixture row', async () => {
            const calls = [];
            const query = async (sql, params) => {
                calls.push({ sql, params });
                return [
                    { validator_count: 1, source_action_index: null },
                    { validator_count: 3, source_action_index: null },
                ];
            };

            await expect(writePriceSeedRows(query, rows)).rejects.toThrow(/foreign oracle/);
            expect(calls).toHaveLength(1);
        });

        it('also refuses a published foreign round with one validator', async () => {
            const calls = [];
            const query = async (sql, params) => {
                calls.push({ sql, params });
                return [{ validator_count: 1, source_action_index: 42 }];
            };

            await expect(writePriceSeedRows(query, rows)).rejects.toThrow(/foreign oracle/);
            expect(calls).toHaveLength(1);
        });

        it('keys the live-oracle check below every synthetic round a sibling seed writes', () => {
            expect(SYNTHETIC_ROUNDS.every((round) => round >= PRICE_SEED_MARKER_FLOOR)).toBe(true);
            expect(PRICE_SEED_MARKER_FLOOR).toBe(990001);
        });

        it('writes every planned row when the hub database oracle is idle', async () => {
            const calls = [];
            const query = async (sql, params) => {
                calls.push({ sql, params });
                return calls.length === 1 ? [] : { affectedRows: 1 };
            };

            await expect(writePriceSeedRows(query, rows)).resolves.toBe(rows.length);
            expect(calls).toHaveLength(rows.length + 1);
            expect(calls.slice(1).every(call => call.sql.includes('INSERT INTO price_snapshots')))
                .toBe(true);
        });

        // The wallet CI venue, 2026-10-25: the hub finalized BTC/USD every minute (round 131952, 61s old)
        // while a ten-hour-old synthetic 888100012 outranked it, so the indexer chose the
        // stale row and every run failed setup on "no current oracle price for BTC/USD".
        describe('stale fixture rounds above a live oracle', () => {
            const NOW = 1_792_917_181;
            const table = () => [
                { coinPair: 'BTC/USD', round: 131952, timestamp: NOW - 61, price: '80333' },
                { coinPair: 'BTC/USD', round: 888100012, timestamp: NOW - 37566, price: '100000' },
                { coinPair: 'XCHAIN/USD', round: 131952, timestamp: NOW - 61, price: '1.8' },
                { coinPair: 'XCHAIN/USD', round: 888100011, timestamp: NOW - 37566, price: '2' },
                { coinPair: 'XCHAIN/USD', round: 999200011, timestamp: NOW - 30, price: '2' },
                { coinPair: 'LTC/USD', round: 888100012, timestamp: NOW - 37566, price: '100000' },
            ];
            // Executes the one DELETE clearStaleSeedRows issues against an in-memory table.
            const fakeDb = (rowsIn) => {
                const calls = [];
                const query = async (sql, params) => {
                    calls.push({ sql, params });
                    const [pairsIn, roundsIn] = [...sql.matchAll(/IN \(([?,]+)\)/g)].map((m) => m[1].split(',').length);
                    const pairs = params.slice(0, pairsIn);
                    const rounds = params.slice(pairsIn, pairsIn + roundsIn);
                    const before = params[pairsIn + roundsIn];
                    const keep = rowsIn.filter((r) => !(pairs.includes(r.coinPair) && rounds.includes(r.round)
                        && r.timestamp < before));
                    const affectedRows = rowsIn.length - keep.length;
                    rowsIn.splice(0, rowsIn.length, ...keep);
                    return { affectedRows };
                };
                return { query, calls };
            };

            it('clears them so the indexer selects the live round again', async () => {
                const rowsNow = table();
                expect(selectedSnapshot(rowsNow, 'BTC/USD', NOW).round).toBe(888100012);
                const { query } = fakeDb(rowsNow);
                const cleared = await clearStaleSeedRows(query, {
                    pairs: ['XCHAIN/USD', 'BTC/USD'], rounds: SYNTHETIC_ROUNDS,
                    staleBefore: NOW - ORACLE_MAX_PRICE_AGE_SECONDS,
                });
                expect(cleared).toBe(2);
                expect(selectedSnapshot(rowsNow, 'BTC/USD', NOW).round).toBe(131952);
                // A sibling suite's seed that still prices, and a pair this run does
                // not price, are left exactly as they were.
                expect(rowsNow.some((r) => r.round === 999200011)).toBe(true);
                expect(rowsNow.some((r) => r.coinPair === 'LTC/USD')).toBe(true);
            });

            it('never deletes a real round however old it is', async () => {
                const rowsNow = [{ coinPair: 'BTC/USD', round: 5, timestamp: 1, price: '1' }];
                const { query } = fakeDb(rowsNow);
                await clearStaleSeedRows(query, { pairs: ['BTC/USD'], rounds: SYNTHETIC_ROUNDS, staleBefore: NOW });
                expect(rowsNow).toHaveLength(1);
            });

            it('issues nothing without pairs, rounds or a clock', async () => {
                const { query, calls } = fakeDb(table());
                expect(await clearStaleSeedRows(query, { pairs: [], rounds: SYNTHETIC_ROUNDS, staleBefore: NOW })).toBe(0);
                expect(await clearStaleSeedRows(query, { pairs: ['BTC/USD'], rounds: [], staleBefore: NOW })).toBe(0);
                expect(await clearStaleSeedRows(query, { pairs: ['BTC/USD'], rounds: SYNTHETIC_ROUNDS, staleBefore: NaN })).toBe(0);
                expect(calls).toHaveLength(0);
            });

            it('runs from the write script only for the pairs the writer stood aside for, at chain time minus the price age', () => {
                const script = writeRowsScript(rows, { chainTime: CHAIN });
                expect(script).toContain('async function clearStaleSeedRows');
                expect(script).toContain('skippedPairs.length');
                expect(script).toContain('pairs: skippedPairs');
                expect(script).toContain('const STALE_BEFORE = ' + (CHAIN - ORACLE_MAX_PRICE_AGE_SECONDS) + ';');
                expect(script).toContain('const SYNTHETIC_ROUNDS = '
                    + JSON.stringify([...SYNTHETIC_ROUNDS, ...FEED_DAY_ROUNDS]) + ';');
                expect(writeRowsScript(rows)).toContain('const STALE_BEFORE = null;');
            });
        });

        it('never stamps a feed day round forward, and keeps it below the rounds that price fees', () => {
            const planned = planSeedRows({
                regtestCoin: 'RBTC',
                existingRounds: { 'BTC/USD': [...FEED_DAY_ROUNDS] },
                chainTime: CHAIN,
                wallTime: WALL,
            }).filter((row) => row.coinPair === 'BTC/USD').map((row) => row.roundNumber);
            expect(planned.filter((round) => FEED_DAY_ROUNDS.includes(round))).toEqual([]);
            expect(Math.max(...FEED_DAY_ROUNDS)).toBeLessThan(Math.min(...planned));
        });

        it('expands the pair list into real placeholders', () => {
            // The mariadb driver does not expand an array into an IN list; it
            // binds it as a single value and matches nothing, which would report
            // an empty venue and lose the shadowing check.
            const script = readStateScript([XCHAIN_PAIR, 'LTC/USD']);
            expect(script).toContain("PAIRS.map(() => '?').join(',')");
            expect(script).toContain(JSON.stringify([XCHAIN_PAIR, 'LTC/USD']));
        });

        it('reads only marker rows and the visible top real round, never a pair\'s whole history', () => {
            // A pair gains a row every round, so an unbounded read cannot finish
            // inside runInIndexer's 60 s timeout on a busy venue table.
            const script = readStateScript([XCHAIN_PAIR, 'LTC/USD']);
            expect(script).toContain('const PRICE_SEED_MARKER_FLOOR = ' + PRICE_SEED_MARKER_FLOOR + ';');
            expect(script).toContain('AND round_number >= ?');
            expect(script).toContain('AND block_timestamp <= ? ORDER BY round_number DESC LIMIT 1');
            expect(script.indexOf('FROM blocks')).toBeLessThan(script.indexOf('FROM price_snapshots'));
        });
    });

    describe('unusablePriceMessage', () => {
        it('names the venue as the cause, not the wallet', () => {
            const msg = unusablePriceMessage({
                regtestCoin: 'RLTC', seeded: false,
                reason: 'invalid: no current oracle price for LTC/USD (missing or stale beyond 1800s)',
            });
            expect(msg).toMatch(/VENUE state, not a wallet defect/);
            expect(msg).toMatch(/no current oracle price/);
        });

        it('never claims a write when the venue oracle made the seed stand aside', () => {
            const msg = unusablePriceMessage({
                regtestCoin: 'RBTC', seeded: false, liveOracle: true, cleared: 2,
                reason: 'invalid: no current oracle price for BTC/USD (missing or stale beyond 4500s)',
                state: { wrote: [], cleared: 2 },
            });
            expect(msg).toMatch(/wrote NO rows/);
            expect(msg).toMatch(/cleared 2 stale fixture round/);
            expect(msg).not.toMatch(/DID write/);
            expect(msg).not.toMatch(/could\s+not be reached over SSH/);
        });

        it('says what was tried, so a seeded failure points at shadowing', () => {
            const msg = unusablePriceMessage({
                regtestCoin: 'RBTC', seeded: true, reason: 'still stale',
                state: { wrote: ['BTC/USD#888100012@123'] },
            });
            expect(msg).toMatch(/HIGHEST round number/);
            expect(msg).toContain('BTC/USD#888100012@123');
        });
    });

    //The venue answered at setup and failed at approve, so every case
    // here is about the difference between "prices now" and "still prices later".
    describe('selectedSnapshot mirrors getLatestPrice', () => {
        const PAIR = 'LTC/USD';

        it('hides a row stamped in the chain future (the H-3 gate)', () => {
            const rows = [
                { coinPair: PAIR, round: 888100011, timestamp: CHAIN - 100 },
                { coinPair: PAIR, round: 888100012, timestamp: CHAIN + 5_000 },
            ];
            expect(selectedSnapshot(rows, PAIR, CHAIN).round).toBe(888100011);
        });

        it('picks the highest ROUND, not the newest timestamp', () => {
            // The trap this whole function exists for: the fresher row loses,
            // so a venue can hold a perfectly recent price and still go stale.
            const rows = [
                { coinPair: PAIR, round: 888100012, timestamp: CHAIN - 1_700 },
                { coinPair: PAIR, round: 888100011, timestamp: CHAIN - 10 },
            ];
            expect(selectedSnapshot(rows, PAIR, CHAIN).round).toBe(888100012);
        });

        it('ignores other pairs, and returns null when nothing is visible', () => {
            const rows = [{ coinPair: 'DOGE/USD', round: 1, timestamp: CHAIN - 10 }];
            expect(selectedSnapshot(rows, PAIR, CHAIN)).toBeNull();
            expect(selectedSnapshot([], PAIR, CHAIN)).toBeNull();
        });
    });

    describe('seedMarginSeconds', () => {
        const PAIRS = [XCHAIN_PAIR, 'LTC/USD'];
        const fresh = (pair) => ({ coinPair: pair, round: 888100012, timestamp: CHAIN - 60 });

        it('reports the life left on a fresh venue', () => {
            const rows = PAIRS.map(fresh);
            expect(seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS }))
                .toBe(ORACLE_MAX_PRICE_AGE_SECONDS - 60);
        });

        it('answers with the WORST pair, since a fee needs both', () => {
            const rows = [
                fresh(XCHAIN_PAIR),
                { coinPair: 'LTC/USD', round: 888100012, timestamp: CHAIN - 1_500 },
            ];
            expect(seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS }))
                .toBe(ORACLE_MAX_PRICE_AGE_SECONDS - 1_500);
        });

        it('goes negative once the selected row is already stale', () => {
            const rows = PAIRS.map((p) => ({ coinPair: p, round: 888100012, timestamp: CHAIN - 2_000 }));
            expect(seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS })).toBeLessThan(0);
        });

        it('is null when a pair has no visible row, rather than 0', () => {
            // Unknowable is not the same as bad: the public quote has already
            // said the venue prices, and a fixture must not resolve that
            // disagreement by rewriting rows.
            const rows = [fresh(XCHAIN_PAIR)];
            expect(seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS })).toBeNull();
        });

        it('REGRESSION: the near-expiry venue that accepted is now refused', () => {
            // The exact shape of the red run: both pairs answer, so the old
            // usable-only check returned "venue already priced", and the bet
            // failed minutes later once chain time crossed the window.
            const rows = PAIRS.map((p) => ({ coinPair: p, round: 888100012, timestamp: CHAIN - 1_750 }));
            const margin = seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS });
            expect(margin).toBe(50);
            expect(margin).toBeLessThan(MIN_SEED_MARGIN_SECONDS);
        });

        it('rejects a nonsense chain time instead of quietly pricing off it', () => {
            const rows = PAIRS.map(fresh);
            expect(() => seedMarginSeconds({ rows, chainTime: 0, coinPairs: PAIRS })).toThrow(/positive unix time/);
            expect(() => seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: [] })).toThrow(/non-empty/);
        });

        it('REGRESSION: an idle chain trailing wall clock is refused, not called fresh', () => {
            // Found live on Litecoin regtest, which mines ONLY ON DEMAND and
            // stamps wall clock: the tip sat 5.7 hours behind, the selected rows
            // were 60 chain-seconds old, and the health check reported 1743s of
            // life left. The run's own first block then landed at wall clock,
            // consumed 20,700 chain-seconds in one step, and every fee-bearing
            // action after it answered "no current oracle price for LTC/USD
            // (missing or stale beyond 1800s)". MIN_SEED_MARGIN_SECONDS cannot
            // absorb that - the jump is bounded by how long the chain has been
            // idle, not by how long the run takes - so the margin has to be
            // judged at the time the next block will carry.
            const trailing = CHAIN - 20_700;
            const rows = PAIRS.map((p) => ({ coinPair: p, round: 888100012, timestamp: trailing - 60 }));

            // Measured at the tip alone, this venue looks healthy. That answer is
            // the defect, and it is what the fixture used to return.
            expect(seedMarginSeconds({ rows, chainTime: trailing, coinPairs: PAIRS }))
                .toBeGreaterThan(MIN_SEED_MARGIN_SECONDS);

            // Measured at the next block's time, it is already dead.
            const margin = seedMarginSeconds({
                rows, chainTime: trailing, referenceTime: CHAIN, coinPairs: PAIRS,
            });
            expect(margin).toBeLessThan(0);
            expect(margin).toBeLessThan(MIN_SEED_MARGIN_SECONDS);
        });

        it('keeps the frozen-clock regime unchanged when no reference time is given', () => {
            // A setmocktime-pinned chain (Bitcoin regtest here) carries mocktime
            // into its next block too, so the tip IS the right clock there and
            // the default must not become pessimistic about it.
            const rows = PAIRS.map(fresh);
            expect(seedMarginSeconds({ rows, chainTime: CHAIN, coinPairs: PAIRS }))
                .toBe(seedMarginSeconds({ rows, chainTime: CHAIN, referenceTime: CHAIN, coinPairs: PAIRS }));
        });
    });

    // second half: the shared venue, where another suite's idea of what a
    // coin is worth arrives as a perfectly fresh price.
    describe('venueDisagreement', () => {
        const EXPECTED = { [XCHAIN_PAIR]: XCHAIN_USD_PRICE, 'LTC/USD': '30.00000000' };
        const row = (coinPair, price, round = 888100012) => ({ coinPair, price, round, timestamp: CHAIN - 60 });

        it('says nothing when the venue carries this fixture\'s own numbers', () => {
            const rows = [row(XCHAIN_PAIR, XCHAIN_USD_PRICE), row('LTC/USD', '30.00000000')];
            expect(venueDisagreement({ rows, chainTime: CHAIN, expected: EXPECTED })).toBeNull();
        });

        it('REGRESSION: catches the 100000 LTC that xchain-e2e-test leaves behind', () => {
            // The live failure: fee became 0.00000002 LTC, refused as dust, and
            // it read as a wallet bug.
            const rows = [row(XCHAIN_PAIR, XCHAIN_USD_PRICE), row('LTC/USD', '100000.00000000')];
            const d = venueDisagreement({ rows, chainTime: CHAIN, expected: EXPECTED });
            expect(d).toMatchObject({ coinPair: 'LTC/USD', found: '100000.00000000', expected: '30.00000000' });
        });

        it('never touches a DERIVED round, which is the real-data rule', () => {
            // Same wrong-looking number, but the round is outside the synthetic
            // set, so it may be a genuine published price and is left alone.
            const rows = [row('LTC/USD', '100000.00000000', 4_242_424)];
            expect(venueDisagreement({ rows, chainTime: CHAIN, expected: EXPECTED })).toBeNull();
        });

        it('ignores a disagreeing row that the H-3 gate hides anyway', () => {
            const rows = [{ coinPair: 'LTC/USD', price: '100000.00000000', round: 888100012, timestamp: CHAIN + 500 }];
            expect(venueDisagreement({ rows, chainTime: CHAIN, expected: EXPECTED })).toBeNull();
        });

        it('compares numerically, so trailing-zero formatting is not a mismatch', () => {
            const rows = [row('LTC/USD', '30.000000000000')];
            expect(venueDisagreement({ rows, chainTime: CHAIN, expected: { 'LTC/USD': '30.00000000' } })).toBeNull();
        });
    });

    // The Bitcoin venue looked permanently dead for eight days over this loop,
    // and the reason it was never caught is that it cannot be reproduced on
    // demand: it needs a block that takes over a minute to parse, and two live
    // RBTC runs on the day of the fix both passed because the venue happened to
    // be quiet. So the ORDER of mine / wait / re-probe is pinned here, against
    // a fake venue that is busy exactly as long as the real one was.
    describe('settlePrice: a busy quote engine is a lock, not a missing price', () => {
        const BUSY = { usable: false, retryable: true, busy: true, reason: 'waited 2000ms for the lock' };
        const PRICED = { usable: true, retryable: false, coinUsdPrice: '100000.00000000' };

        /** A venue that answers `busy` for `busyFor` probes, then prices. */
        function fakeVenue(busyFor) {
            const trace = [];
            let probes = 0;
            return {
                trace,
                io: {
                    probe: async () => (++probes <= busyFor ? BUSY : PRICED),
                    mineOne: async () => trace.push('MINE'),
                    waitForTip: async () => trace.push('WAIT'),
                    sleep: async () => {},
                },
            };
        }

        it('re-asks a busy venue and mines exactly ONCE while it waits', async () => {
            // Six busy answers is the shape of the measured 1m 12.8s block
            // against a 5s re-probe. The mine count is the assertion that
            // matters: a loop that mines per attempt puts more blocks in front
            // of the one already holding the lock.
            const { io, trace } = fakeVenue(6);
            const { verdict } = await settlePrice({ ...io, attempts: 4, busyReprobes: 20, busyReprobeMs: 1 });

            expect(verdict.usable).toBe(true);
            expect(trace.filter((t) => t === 'MINE')).toHaveLength(1);
        });

        it('FALSIFICATION: the same venue defeats the old flat-wait loop', async () => {
            // `busyReprobes: 0` IS the loop this replaced - mine, wait, probe
            // once, give up and mine again. Against the identical fake it burns
            // every attempt inside the lock and reports an unpriceable venue,
            // which is the RBTC failure exactly.
            const { io, trace } = fakeVenue(6);
            const { verdict } = await settlePrice({ ...io, attempts: 4, busyReprobes: 0, busyReprobeMs: 1 });

            expect(verdict.usable).toBe(false);
            expect(verdict.busy).toBe(true);
            expect(trace.filter((t) => t === 'MINE')).toHaveLength(4);
        });

        it('waits for the indexer BEFORE probing, never after', async () => {
            const order = [];
            await settlePrice({
                probe: async () => { order.push('probe'); return PRICED; },
                mineOne: async () => order.push('mine'),
                waitForTip: async () => order.push('wait'),
                sleep: async () => {},
                attempts: 4, busyReprobes: 20, busyReprobeMs: 1,
            });
            expect(order).toEqual(['mine', 'wait', 'probe']);
        });

        it('stops at a NOT-EVER verdict instead of spending its attempts', async () => {
            // A venue with native fees switched off answers the same way no
            // matter how long anyone waits, so mining at it is pure delay.
            const order = [];
            const dead = { usable: false, retryable: false, reason: 'no FEE_DESTINATION configured' };
            const { verdict } = await settlePrice({
                probe: async () => dead,
                mineOne: async () => order.push('mine'),
                waitForTip: async () => {},
                sleep: async () => {},
                attempts: 4, busyReprobes: 20, busyReprobeMs: 1,
            });
            expect(verdict).toBe(dead);
            expect(order).toHaveLength(1);
        });
    });

    describe('priceVerdict carries busy through', () => {
        it('marks a busy quote busy, so the caller can tell it from a missing price', () => {
            const v = priceVerdict({ busy: true, error: 'fee quote busy (the indexer is processing a block)' });
            expect(v).toMatchObject({ usable: false, retryable: true, busy: true });
        });

        it('does not mark a priced quote busy', () => {
            const v = priceVerdict({ coinUsdPrice: '30.00000000', xchainUsdPrice: '2.00000000' });
            expect(v.usable).toBe(true);
            expect(v.busy).toBeUndefined();
        });
    });
});
