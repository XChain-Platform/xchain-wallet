// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import { mempoolAbsence, mempoolVerdict } from '../../e2e/fixtures/venueMempool.js';

const mempool = { data: [], total: 0 };
const status = (over = {}) => ({
    decoder_health: { RBTC: 'healthy' }, chain_tip: { RBTC: 1950 }, decoder_tip: { RBTC: 1950 }, ...over,
});

describe('mempoolVerdict', () => {
    it('lets a spec run when the mempool read answers and the decoder is at the tip', () => {
        expect(mempoolVerdict({ mempool, status: status() }, 'RBTC')).toBeNull();
    });

    it.each([
        ['a mempool body without rows', { mempool: {}, status: status() }, /without a list of rows/],
        ['a decoder that does not answer', { mempool, status: status({ decoder_health: { RBTC: 'unreachable' } }) }, /reports "unreachable"/],
        ['a chain the explorer does not report', { mempool, status: {} }, /reports "nothing"/],
        ['an unknown chain tip', { mempool, status: status({ chain_tip: { RBTC: null } }) }, /chain tip none, decoder tip 1950/],
        ['a decoder behind its chain', { mempool, status: status({ decoder_tip: { RBTC: 1940 } }) }, /10 block\(s\) behind its chain \(1940 of 1950\)/],
    ])('names %s', (_name, readings, reason) => {
        expect(mempoolVerdict(readings, 'RBTC')).toMatch(reason);
    });
});

describe('mempoolAbsence', () => {
    const quick = { coin: 'RBTC', waitMs: 20, pauseMs: 1 };

    it('waits for a decoder that catches up', async () => {
        let asked = 0;
        const read = async (path) => {
            if (path === 'mempool') return mempool;
            asked += 1;
            return status(asked < 3 ? { decoder_tip: { RBTC: 1949 } } : {});
        };
        expect(await mempoolAbsence({ ...quick, waitMs: 5_000, read })).toBeNull();
        expect(asked).toBe(3);
    });

    it('gives a reason to skip only where the chain has no mempool store', async () => {
        const read = async (path) => {
            if (path === 'mempool') throw new Error('must not be asked');
            return status({ decoder_health: { RBTC: 'unconfigured' } });
        };
        expect(await mempoolAbsence({ ...quick, read })).toMatch(/RBTC chain has no mempool store/);
    });

    it('fails with the words of a refused read', async () => {
        const read = async () => { throw new Error('the venue REFUSED RBTC/api/mempool with HTTP 500 [DB_ERROR]'); };
        await expect(mempoolAbsence({ ...quick, read })).rejects.toThrow(/HTTP 500 \[DB_ERROR\], for 0s/);
    });

    it.each([
        ['is unreachable', { decoder_health: { RBTC: 'unreachable' } }, /reports "unreachable"/],
        ['is rate limited', { decoder_health: { RBTC: 'rate-limited' } }, /reports "rate-limited"/],
        ['is not reported', { decoder_health: {} }, /reports "nothing"/],
        ['never catches up', { decoder_tip: { RBTC: 1949 } }, /1 block\(s\) behind its chain/],
    ])('fails with the reason when the decoder %s', async (_name, over, reason) => {
        const read = async (path) => (path === 'mempool' ? mempool : status(over));
        await expect(mempoolAbsence({ ...quick, read })).rejects.toThrow(reason);
    });
});
