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
import {
    batchBudgetReading,
    batchBudgetWaitMs,
    venueStartDecision,
} from '../../e2e/fixtures/venueHealth.js';
import {
    EXPLORER_RATE_LIMIT_DEFAULTS,
    HostRateLimiter,
    routeClass,
} from '../../../packages/core/src/sdk/explorerRateLimit.js';

const status = ({
    decoderHealth = 'healthy',
    indexerState = 'ready',
    lastBlock = 97,
    tip = 100,
} = {}) => ({
    chain_lag_blocks: { RBTC: 0 },
    chain_tip: { RBTC: tip },
    decoder_health: { RBTC: decoderHealth },
    indexer_state: { RBTC: indexerState },
    last_block: { RBTC: lastBlock },
});

describe('venueStartDecision', () => {
    it('waits for a gap when the indexer reports that it is behind', () => {
        const decision = venueStartDecision(status({ indexerState: 'behind' }), 'RBTC');
        expect(decision).toMatchObject({ action: 'wait', catchingUp: true });
        expect(decision.verdict).not.toMatch(/WEDGED/);
    });

    it('waits for a gap when the indexed height rose since the previous read', () => {
        const decision = venueStartDecision(status(), 'RBTC', {
            lastAdvanceAtMs: 0,
            observedAtMs: 30_000,
            previousLastBlock: 96,
        });
        expect(decision).toMatchObject({
            action: 'wait', catchingUp: true, lastAdvanceAtMs: 30_000,
        });
        expect(decision.verdict).not.toMatch(/WEDGED/);
    });

    it('calls a gap of three or more WEDGED after 30 seconds without progress', () => {
        expect(venueStartDecision(status(), 'RBTC', {
            lastAdvanceAtMs: 0,
            observedAtMs: 29_999,
            previousLastBlock: 97,
        })).toMatchObject({ action: 'wait', catchingUp: false });
        expect(venueStartDecision(status({ indexerState: 'behind' }), 'RBTC', {
            lastAdvanceAtMs: 0,
            observedAtMs: 30_000,
            previousLastBlock: 97,
        })).toMatchObject({ action: 'fail', verdict: expect.stringMatching(/WEDGED/) });
    });

    it('fails an unhealthy decoder immediately', () => {
        expect(venueStartDecision(status({ decoderHealth: 'unreachable' }), 'RBTC'))
            .toMatchObject({ action: 'fail', verdict: expect.stringMatching(/unreachable/) });
    });

    it.each([undefined, null])('fails missing decoder health immediately when it is %s', (health) => {
        const body = status();
        if (health === undefined) delete body.decoder_health.RBTC;
        else body.decoder_health.RBTC = health;
        expect(venueStartDecision(body, 'RBTC')).toMatchObject({
            action: 'fail',
            verdict: expect.stringMatching(/reports no RBTC decoder health/),
        });
    });

    it('fails a wholly missing chain immediately', () => {
        expect(venueStartDecision({}, 'RBTC'))
            .toMatchObject({ action: 'fail', verdict: expect.stringMatching(/reports no RBTC chain/) });
    });

    it.each(['chain_tip', 'last_block'])(
        'fails immediately when numeric lag is present but %s is missing',
        (field) => {
            const body = status();
            body.chain_lag_blocks.RBTC = 9;
            delete body[field].RBTC;
            expect(venueStartDecision(body, 'RBTC')).toMatchObject({
                action: 'fail',
                verdict: expect.stringMatching(/reports no RBTC chain/),
            });
        },
    );
});

describe('batch read budget', () => {
    const NOW = 1_000_000;
    const { lowWater } = EXPLORER_RATE_LIMIT_DEFAULTS;
    const headers = (remaining, reset) => ({
        'ratelimit-policy': '72;w=60',
        'ratelimit-remaining': String(remaining),
        'ratelimit-reset': String(reset),
    });

    it('reads the remaining count and when the window rolls', () => {
        expect(batchBudgetReading(headers(2, 23), NOW)).toEqual({ remaining: 2, resetAtMs: NOW + 23_000 });
    });

    it.each([
        [{}],
        [{ 'ratelimit-remaining': '2' }],
        [{ 'ratelimit-remaining': 'x', 'ratelimit-reset': '23' }],
        [{ 'ratelimit-remaining': '2', 'ratelimit-reset': '-1' }],
    ])('reads no budget from incomplete headers %j', (h) => {
        expect(batchBudgetReading(h, NOW)).toBeNull();
    });

    it('waits out a window with two batch reads left', () => {
        const reading = batchBudgetReading(headers(2, 23), NOW);
        expect(batchBudgetWaitMs(reading, 3, NOW, lowWater)).toBe(23_000);
    });

    it('lets the wallet pacer send the picker reads at once after the wait', () => {
        const route = routeClass('POST', '/RBTC/api/balances');
        const pacedSlots = (waitMs) => {
            let clock = NOW;
            const limiter = new HostRateLimiter({ now: () => clock });
            limiter.observe('venue', headers(2, 23), route);
            clock += waitMs;
            return [1, 2, 3].map(() => limiter.pace('venue', route) - clock);
        };
        expect(Math.max(...pacedSlots(0))).toBeGreaterThan(30_000);
        const waitMs = batchBudgetWaitMs(batchBudgetReading(headers(2, 23), NOW), 3, NOW, lowWater);
        expect(pacedSlots(waitMs)).toEqual([0, 0, 0]);
    });

    it('does not wait while the reads stay above the wallet pacing line', () => {
        const reading = { remaining: lowWater + 3, resetAtMs: NOW + 40_000 };
        expect(batchBudgetWaitMs(reading, 3, NOW, lowWater)).toBe(0);
        expect(batchBudgetWaitMs(reading, 4, NOW, lowWater)).toBe(40_000);
    });

    it('does not wait with no reading or once the window has rolled', () => {
        expect(batchBudgetWaitMs(null, 3, NOW, lowWater)).toBe(0);
        expect(batchBudgetWaitMs({ remaining: 0, resetAtMs: NOW }, 3, NOW, lowWater)).toBe(0);
    });

    it('never waits longer than one window', () => {
        expect(batchBudgetWaitMs({ remaining: 0, resetAtMs: NOW + 900_000 }, 3, NOW, lowWater)).toBe(60_000);
    });
});
