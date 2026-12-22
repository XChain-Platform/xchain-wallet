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

import { describe, expect, it, vi } from 'vitest';
import {
    INDEX_WAIT_TIMEOUT_MS,
    approveConfirm,
    createIndexWaitProgress,
    warmPreflight,
    watchBatchBudget,
} from '../../e2e/fixtures/regtest.js';

const gone = () => Promise.reject(new Error('Timeout 250ms exceeded.'));

// Build a confirm screen whose Approve is taken on tap `takenOnTap` and whose
// blocked notice, after the first tap, is visible for `noticeReads` reads.
function fakeConfirmPage({ takenOnTap, noticeReads, reason = 'checking', text = 'Still checking.' }) {
    let taps = 0;
    let readsLeft = 0;
    const live = () => readsLeft > 0;
    const approve = {
        count: async () => 1,
        isVisible: async () => true,
        click: async () => {
            taps += 1;
            readsLeft = taps < takenOnTap ? noticeReads : 0;
        },
        getAttribute: async () => (taps >= takenOnTap ? 'true' : 'false'),
    };
    const blocked = {
        isVisible: async () => {
            if (!live()) return false;
            readsLeft -= 1;
            return true;
        },
        getAttribute: async () => (live() || noticeReads === Infinity ? reason : gone()),
        innerText: async () => (live() || noticeReads === Infinity ? text : gone()),
        evaluate: async (fn) => (live() || noticeReads === Infinity
            ? fn({ getAttribute: () => reason, innerText: text })
            : gone()),
    };
    const hidden = { isVisible: async () => false, count: async () => 0, innerText: async () => '' };
    const page = {
        getByTestId: (id) => {
            if (id === 'confirm-approve') return approve;
            if (id === 'confirm-blocked') return blocked;
            if (id === 'confirm-checking') return { count: async () => 0 };
            return { ...hidden, or: () => ({ first: () => hidden }) };
        },
        getByRole: () => hidden,
        waitForTimeout: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 5))),
    };
    return { page, taps: () => taps };
}

describe('regtest index waits', () => {
    it('allows twenty minutes for the shared indexer to catch up', () => {
        expect(INDEX_WAIT_TIMEOUT_MS).toBe(1_200_000);
    });

    it('reports indexed and target heights once per minute', async () => {
        let time = 0;
        const log = vi.fn();
        const fetchStatus = vi.fn(async () => ({
            last_block: { RBTC: 120 },
            chain_tip: { RBTC: 127 },
        }));
        const progress = createIndexWaitProgress('action abc', {
            coin: 'RBTC',
            fetchStatus,
            log,
            now: () => time,
        });

        await progress();
        time = 59_999;
        await progress();
        expect(log).not.toHaveBeenCalled();

        time = 60_000;
        await progress();
        expect(log).toHaveBeenCalledWith(
            '[regtest RBTC] waiting for action abc: indexer height 120 / target 127',
        );

        time = 119_999;
        await progress();
        expect(log).toHaveBeenCalledTimes(1);
        expect(fetchStatus).toHaveBeenCalledTimes(1);

        time = 120_000;
        await progress();
        expect(log).toHaveBeenCalledTimes(2);
        expect(fetchStatus).toHaveBeenCalledTimes(2);
    });
});

describe('regtest approve taps', () => {
    it('taps again when a blocked notice unmounts before its reason is read', async () => {
        const { page, taps } = fakeConfirmPage({ takenOnTap: 2, noticeReads: 1 });
        await expect(approveConfirm(page, 'the SEND', 20_000)).resolves.toBeUndefined();
        expect(taps()).toBe(2);
    });

    it('does not tap the next confirm screen when the first tap opened it at once', async () => {
        const { page, taps } = fakeConfirmPage({ takenOnTap: 99, noticeReads: 0 });
        const nextScreen = { isVisible: async () => taps() >= 1 };
        await expect(approveConfirm(page, 'the review', 20_000, { nextScreen })).resolves.toBeUndefined();
        expect(taps()).toBe(1);
    });

    it('still fails on a refusal that stays on screen, naming its reason', async () => {
        const { page, taps } = fakeConfirmPage({
            takenOnTap: 99, noticeReads: Infinity, reason: 'fails', text: 'This action would be refused.',
        });
        await expect(approveConfirm(page, 'the SEND', 20_000))
            .rejects.toThrow('the tap was refused (fails): "This action would be refused."');
        expect(taps()).toBe(1);
    });
});

describe('regtest pre-flight warming', () => {
    it('includes the composed fee lane in the dry-run cache key', async () => {
        const fetchMock = vi.fn(async () => ({
            json: async () => ({ valid: true, feeMode: 'native' }),
        }));
        vi.stubGlobal('fetch', fetchMock);
        try {
            await warmPreflight({
                action: 'ISSUE',
                params: '0|TEST|100||0||100',
                source: 'bcrt1qsource',
                feeMode: 'native',
            });
        } finally {
            vi.unstubAllGlobals();
        }

        const request = new URL(fetchMock.mock.calls[0][0]);
        expect(request.searchParams.get('action')).toBe('ISSUE');
        expect(request.searchParams.get('params')).toBe('0|TEST|100||0||100');
        expect(request.searchParams.get('source')).toBe('bcrt1qsource');
        expect(request.searchParams.get('feeMode')).toBe('native');
    });
});

describe('regtest batch read budget', () => {
    function fakeBudgetPage() {
        const handlers = [];
        const waits = [];
        const page = {
            on: (event, handler) => { if (event === 'response') handlers.push(handler); },
            waitForTimeout: async (ms) => { waits.push(ms); },
        };
        const respond = (method, path, remaining, reset) => {
            const res = {
                url: () => `http://localhost:18080${path}`,
                request: () => ({ method: () => method }),
                headers: () => ({
                    'ratelimit-remaining': String(remaining),
                    'ratelimit-reset': String(reset),
                }),
            };
            for (const handler of handlers) handler(res);
        };
        return { page, respond, waits };
    }

    it('waits for the window when the page drained the batch bucket', async () => {
        const { page, respond, waits } = fakeBudgetPage();
        const budget = watchBatchBudget(page);
        respond('POST', '/RBTC/api/coinpay_obligations', 11, 23);
        respond('POST', '/RBTC/api/balances', 2, 23);
        respond('GET', '/RBTC/api/balances/bcrt1qaddress', 900, 10);
        await budget.ready(3);
        expect(waits).toHaveLength(1);
        expect(waits[0]).toBeGreaterThan(22_000);
        expect(waits[0]).toBeLessThanOrEqual(23_000);
    });

    it('does not wait while the batch bucket has headroom', async () => {
        const { page, respond, waits } = fakeBudgetPage();
        const budget = watchBatchBudget(page);
        respond('POST', '/RLTC/api/balances', 60, 40);
        await budget.ready(3);
        expect(waits).toEqual([]);
    });
});
