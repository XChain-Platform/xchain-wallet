// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PC-01: block-height -> estimated wall-clock date, used to caption the
// Mint settings panel's MINT_START_BLOCK / MINT_STOP_BLOCK inputs.

import { describe, it, expect } from 'vitest';
import {
    TARGET_BLOCK_SECONDS_BY_COIN,
    targetBlockSecondsForCoin,
    estimateBlockDate,
    blockDateEstimateText,
    blockTimestampMs,
    estimatePastBlockMs,
    recentBlockSeconds,
} from '../../../../packages/core/src/shared/utils/blockDateEstimate.js';

describe('targetBlockSecondsForCoin', () => {
    it('returns the target spacing for each supported coin', () => {
        expect(targetBlockSecondsForCoin('bitcoin')).toBe(600);
        expect(targetBlockSecondsForCoin('litecoin')).toBe(150);
        expect(targetBlockSecondsForCoin('dogecoin')).toBe(60);
    });

    it('returns null for an unrecognized or missing coin', () => {
        expect(targetBlockSecondsForCoin('nonexistent')).toBeNull();
        expect(targetBlockSecondsForCoin(null)).toBeNull();
        expect(targetBlockSecondsForCoin(undefined)).toBeNull();
    });

    it('exports the raw constant map for direct consumers', () => {
        expect(TARGET_BLOCK_SECONDS_BY_COIN.bitcoin).toBe(600);
    });
});

describe('estimateBlockDate', () => {
    it('projects a future block forward at the coin target spacing', () => {
        const now = Date.now();
        const date = estimateBlockDate({ coin: 'bitcoin', currentHeight: 900000, targetBlock: 900100 });
        expect(date).toBeInstanceOf(Date);
        // 100 blocks * 600s = 60000s = 1000 minutes.
        const expectedMs = now + 100 * 600 * 1000;
        expect(Math.abs(date.getTime() - expectedMs)).toBeLessThan(2000);
    });

    it('projects a past block backward (negative delta)', () => {
        const now = Date.now();
        const date = estimateBlockDate({ coin: 'dogecoin', currentHeight: 6000100, targetBlock: 6000000 });
        const expectedMs = now - 100 * 60 * 1000;
        expect(Math.abs(date.getTime() - expectedMs)).toBeLessThan(2000);
    });

    it('returns null for an unrecognized coin', () => {
        expect(estimateBlockDate({ coin: 'unknown', currentHeight: 100, targetBlock: 200 })).toBeNull();
    });

    it('returns null when currentHeight or targetBlock is missing/non-finite', () => {
        expect(estimateBlockDate({ coin: 'bitcoin', currentHeight: null, targetBlock: 200 })).toBeNull();
        expect(estimateBlockDate({ coin: 'bitcoin', currentHeight: 100, targetBlock: null })).toBeNull();
        expect(estimateBlockDate({ coin: 'bitcoin', currentHeight: 100, targetBlock: 'abc' })).toBeNull();
    });

    it('returns null for a non-positive target block', () => {
        expect(estimateBlockDate({ coin: 'bitcoin', currentHeight: 100, targetBlock: 0 })).toBeNull();
        expect(estimateBlockDate({ coin: 'bitcoin', currentHeight: 100, targetBlock: -5 })).toBeNull();
    });

    it('accepts numeric strings for currentHeight / targetBlock', () => {
        const date = estimateBlockDate({ coin: 'litecoin', currentHeight: '3000000', targetBlock: '3000010' });
        expect(date).toBeInstanceOf(Date);
    });
});

describe('estimateBlockDate with a measured pace', () => {
    it('uses the measured seconds per block over the coin target', () => {
        const before = Date.now();
        const ms = estimateBlockDate({ coin: 'bitcoin', currentHeight: 100, targetBlock: 200, blockSeconds: 1200 }).getTime();
        expect(Math.abs(ms - before - 120_000_000)).toBeLessThan(5000);
    });
});

describe('blockTimestampMs', () => {
    it('reads seconds, milliseconds and date strings as ms', () => {
        expect(blockTimestampMs('1793141347')).toBe(1793141347000);
        expect(blockTimestampMs(1793141347000)).toBe(1793141347000);
        expect(blockTimestampMs('2026-10-27T00:00:00Z')).toBe(Date.parse('2026-10-27T00:00:00Z'));
    });

    it('returns null for a missing or unusable time', () => {
        for (const value of [null, undefined, '', 0, '0', -5, 'soon']) expect(blockTimestampMs(value)).toBeNull();
    });
});

describe('estimatePastBlockMs', () => {
    const now = 1_800_000_000_000;
    const tenDays = 10 * 86_400_000;

    it('uses the measured pace since a block with a known time', () => {
        // 1,000 blocks in 10 days, so a block 100 after the known one is 1 day later.
        expect(estimatePastBlockMs({
            block: '1100', height: 2000, blockSeconds: 60, now, knownBlock: '1000', knownTimestamp: (now - tenDays) / 1000,
        })).toBe(now - tenDays + 86_400_000);
    });

    it('uses the target interval when no usable known block is given', () => {
        const target = now - 900 * 60_000;
        const base = { block: 1100, height: 2000, blockSeconds: 60, now };
        expect(estimatePastBlockMs(base)).toBe(target);
        expect(estimatePastBlockMs({ ...base, knownBlock: 1000, knownTimestamp: null })).toBe(target);
        expect(estimatePastBlockMs({ ...base, knownBlock: 1200, knownTimestamp: 1_700_000_000 })).toBe(target);
        expect(estimatePastBlockMs({ ...base, knownBlock: 1000, knownTimestamp: now / 1000 + 60 })).toBe(target);
    });

    it('returns null when a height or every pace is unknown', () => {
        expect(estimatePastBlockMs({ block: null, height: 2000, blockSeconds: 60, now })).toBeNull();
        expect(estimatePastBlockMs({ block: 1100, height: null, blockSeconds: 60, now })).toBeNull();
        expect(estimatePastBlockMs({ block: 1100, height: 2000, blockSeconds: null, now })).toBeNull();
    });
});

describe('recentBlockSeconds', () => {
    const now = 1_797_995_803_000;
    const height = 10_000;
    const at = (blocks, seconds) => ({ block_index: String(height - blocks), timestamp: String(now / 1000 - blocks * seconds) });
    const pace = (rows, extra) => recentBlockSeconds({ rows, height, now, fallback: 600, ...extra });

    it('measures the pace from a row to the tip', () => {
        expect(pace([at(1000, 27)])).toBe(27);
        expect(pace([{ block_index: height - 1000, block_time: now / 1000 - 27_000 }], { height: String(height) })).toBe(27);
    });

    it('prefers the newest row at least 100 blocks old, whatever the order', () => {
        const rows = [at(5000, 90), at(100, 30), at(99, 5), at(400, 60)];
        expect(pace(rows)).toBe(30);
        expect(pace([...rows].reverse())).toBe(30);
    });

    it('takes the longest shorter span when no row is that old', () => {
        expect(pace([at(12, 5), at(99, 45), at(40, 10)])).toBe(45);
    });

    it('keeps the fallback below 10 blocks', () => {
        expect(pace([at(10, 45)])).toBe(45);
        expect(pace([at(9, 45)])).toBe(600);
    });

    it('keeps the fallback when no row or height is usable', () => {
        const row = at(1000, 27);
        expect(pace([])).toBe(600);
        expect(pace([null, {}, { ...row, timestamp: null }, { ...row, block_index: null }])).toBe(600);
        expect(pace([{ ...row, timestamp: now / 1000 + 60 }])).toBe(600);
        expect(pace([row], { height: null })).toBe(600);
        expect(recentBlockSeconds({ rows: [], height, now })).toBeNull();
    });
});

describe('blockDateEstimateText', () => {
    it('renders a "~<date> (in about N days)" label for a future block', () => {
        const secondsAhead = 10 * 24 * 60 * 60; // 10 days
        const blocksAhead = secondsAhead / 600;
        const text = blockDateEstimateText({ coin: 'bitcoin', currentHeight: 900000, targetBlock: 900000 + blocksAhead });
        expect(text).toMatch(/^~/);
        expect(text).toMatch(/in about 10 days?\)$/);
    });

    it('renders a "about N days ago" label for a past block', () => {
        const secondsBehind = 5 * 24 * 60 * 60; // 5 days
        const blocksBehind = secondsBehind / 60;
        const text = blockDateEstimateText({ coin: 'dogecoin', currentHeight: 6000000, targetBlock: 6000000 - blocksBehind });
        expect(text).toMatch(/about 5 days ago\)$/);
    });

    it('returns null when the underlying estimate cannot be computed', () => {
        expect(blockDateEstimateText({ coin: 'unknown', currentHeight: 100, targetBlock: 200 })).toBeNull();
        expect(blockDateEstimateText({ coin: 'bitcoin', currentHeight: null, targetBlock: 200 })).toBeNull();
    });
});
