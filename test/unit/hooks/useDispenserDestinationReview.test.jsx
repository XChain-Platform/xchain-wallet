// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, renderHook } from '@testing-library/react';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { useDispenserDestinationReview } from '../../../packages/core/src/shared/hooks/useDispenserDestination.js';

const DEST = 'bc1qdispenser000000000000000000000000000';
const PAYER = 'bc1qpayer0000000000000000000000000000000';
const BASE = {
    action_index: '7',
    address: DEST,
    source: 'bc1qowner0000000000000000000000000000000',
    give_tick: 'DOGI',
    give_amount: '5',
    get_coin: 'BTC',
    get_amount: '0.01',
    current_status: 'open',
    escrow_remaining: '50',
};
const PAYMENT = { dest: DEST, sentTick: 'BTC', isNativePayment: true };

const states = {
    none: [],
    empty: [{ ...BASE, current_status: 'empty', escrow_remaining: '0' }],
    closed: [{ ...BASE, current_status: 'cancelled' }],
    fixed: [BASE],
    listed: [{ ...BASE, state: { status: 'open', allow_list: '11' } }],
    oracle: [{ ...BASE, get_amount: null, fiat_code: 'USD', oracle_address: 'oracle-1' }],
    fiat: [{ ...BASE, get_amount: null, fiat_code: 'USD', fiat_amount: '10' }],
};

const outcomes = [
    'all good',
    'rows fail',
    'detail fails',
    'list fails',
    'oracle fails',
    'never answers',
    'nothing succeeded yet',
];

const transitions = [
    ['unchanged', 'none'],
    ['amount', 'before'], ['amount', 'during'], ['amount', 'after'],
    ['price', 'before'], ['price', 'during'], ['price', 'after'],
];

function freshRows(stateName) {
    if (stateName === 'empty') return [{ ...BASE, current_status: 'cancelled' }];
    if (stateName === 'closed') return [{ ...BASE, current_status: 'empty', escrow_remaining: '0' }];
    if (stateName === 'fixed') return [{ ...BASE, current_status: 'empty', escrow_remaining: '0' }];
    if (stateName === 'fiat') {
        return [
            ...states.fiat,
            { ...states.fiat[0], action_index: '8' },
        ];
    }
    return states[stateName];
}

function noticeLabel(notice) {
    if (!notice) return 'none';
    if (notice.warnings.some((warning) => warning.includes("isn't allowed to buy"))) return 'listed';
    if (notice.warnings.some((warning) => warning.includes('no current price'))) return 'oracle';
    return notice.kind;
}

function expectedInitial(stateName) {
    if (stateName === 'none') return 'none';
    if (stateName === 'listed') return 'listed';
    if (stateName === 'oracle') return 'oracle';
    return states[stateName][0].current_status === 'cancelled' ? 'closed'
        : (states[stateName][0].current_status === 'empty' ? 'empty' : 'open');
}

function expectedFresh(stateName) {
    if (stateName === 'empty') return 'closed';
    if (stateName === 'closed' || stateName === 'fixed') return 'empty';
    if (stateName === 'listed' || stateName === 'oracle' || stateName === 'fiat') return 'open';
    return 'none';
}

function makeMessaging(stateName, outcome) {
    let currentRows = states[stateName];
    let addressReads = 0;
    const messaging = {
        getDispensersForAddress: vi.fn(async () => {
            addressReads += 1;
            const approvalRead = addressReads > 1;
            if (!approvalRead && outcome === 'nothing succeeded yet') throw new Error('opening failed');
            if (approvalRead && outcome === 'rows fail') throw new Error('rows failed');
            if (approvalRead && outcome === 'never answers') return new Promise(() => {});
            currentRows = approvalRead && outcome === 'all good' ? freshRows(stateName) : states[stateName];
            return { data: currentRows, total: currentRows.length };
        }),
        getDispenserByActionIndex: vi.fn(async ({ actionIndex }) => {
            if (addressReads > 1 && outcome === 'detail fails') throw new Error('detail failed');
            return currentRows.find((row) => String(row.action_index) === String(actionIndex)) || BASE;
        }),
        getListByActionIndex: vi.fn(async () => {
            if (addressReads > 1 && outcome === 'list fails') throw new Error('list failed');
            if (stateName === 'listed' && (addressReads === 1 || outcome !== 'all good')) {
                return { list: [{ address: DEST }] };
            }
            return { list: [{ address: DEST }, { address: PAYER }] };
        }),
        oracleFeeds: vi.fn(async () => {
            if (addressReads > 1 && outcome === 'oracle fails') throw new Error('oracle failed');
            return stateName === 'oracle' && (addressReads === 1 || outcome !== 'all good')
                ? []
                : [{ tick: 'DOGI', coin: 'BTC', fiat: 'USD', live: { value: '2' } }];
        }),
    };
    return messaging;
}

async function settleOpening() {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
        for (let pass = 0; pass < 30; pass += 1) await Promise.resolve();
    });
}

function mountReview(messaging, initial = { amount: '0.02', rate: 20, ownDestination: false }) {
    return renderHook(({ amount, rate, ownDestination = false }) => {
        const review = useDispenserDestinationReview({
            messaging,
            chainId: 'bitcoin-mainnet',
            payments: [PAYMENT],
            enabled: true,
            debounceMs: 0,
        });
        const values = {
            payments: [{ ...PAYMENT, amount }],
            amounts: [amount],
            payer: PAYER,
            fiatRateFor: () => rate,
            ownAddresses: new Set([PAYER, ...(ownDestination ? [DEST] : [])]),
        };
        return {
            label: noticeLabel(review.noticeFor(values)),
            notice: review.noticeFor(values),
            tap: () => review.recheck(values),
        };
    }, { initialProps: initial });
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('useDispenserDestinationReview fact and approval table', () => {
    it.each(Object.keys(states).flatMap((stateName) => outcomes.flatMap((outcome) => (
        transitions.map(([field, timing]) => [stateName, outcome, field, timing])
    ))))('%s, %s, %s %s keeps complete facts and useful partial facts', async (
        stateName, outcome, field, timing,
    ) => {
        vi.useFakeTimers();
        const messaging = makeMessaging(stateName, outcome);
        const hook = mountReview(messaging);
        await settleOpening();
        const hadOpeningFacts = outcome !== 'nothing succeeded yet';
        expect(hook.result.current.label).toBe(hadOpeningFacts ? expectedInitial(stateName) : 'none');

        const next = field === 'price'
            ? { amount: '0.02', rate: 600 }
            : { amount: '0.005', rate: 20 };
        if (timing === 'before') hook.rerender(next);
        let changed;
        await act(async () => {
            const tap = hook.result.current.tap();
            if (timing === 'during') hook.rerender(next);
            if (outcome === 'never answers') await vi.advanceTimersByTimeAsync(3000);
            changed = await tap;
        });
        if (timing === 'after') hook.rerender(next);

        const shouldStop = (outcome === 'all good'
            && stateName !== 'none'
            && (expectedFresh(stateName) !== expectedInitial(stateName) || stateName === 'fiat'))
            || (outcome === 'nothing succeeded yet' && expectedInitial(stateName) !== 'none');
        expect(changed).toBe(shouldStop);
        expect(hook.result.current.label).toBe(outcome === 'all good'
            ? expectedFresh(stateName)
            : expectedInitial(stateName));
        expect(messaging.getDispensersForAddress).toHaveBeenCalledTimes(
            stateName === 'none' && outcome !== 'nothing succeeded yet' ? 1 : 2,
        );
        const freshRowsCalls = messaging.getDispensersForAddress.mock.calls
            .filter(([request]) => request?.fresh === true);
        expect(freshRowsCalls).toHaveLength(
            stateName === 'none' && outcome !== 'nothing succeeded yet' ? 0 : 1,
        );
        const shouldReadFreshOracle = stateName === 'oracle'
            && !['rows fail', 'never answers'].includes(outcome);
        expect(messaging.oracleFeeds.mock.calls
            .filter(([request]) => request?.fresh === true)).toHaveLength(
            shouldReadFreshOracle ? 1 : 0,
        );
    });

    it('does not remove a known refusal when a later partial read loses its list', async () => {
        vi.useFakeTimers();
        const open = { ...BASE, state: { status: 'open', allow_list: '11' } };
        const rows = [
            open,
            ...Array.from({ length: 1100 }, (_, index) => ({
                ...BASE,
                action_index: String(5000 - index),
                current_status: 'cancelled',
            })),
        ];
        let listFails = false;
        const messaging = {
            getDispensersForAddress: vi.fn(async ({ opts }) => {
                const page = opts?.page || 1;
                return {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue(open),
            getListByActionIndex: vi.fn(async () => {
                if (listFails) throw new Error('list unavailable');
                return { list: [{ address: DEST }] };
            }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
            for (let pass = 0; pass < 30; pass += 1) await Promise.resolve();
        });
        expect(hook.result.current.label).toBe('listed');

        listFails = true;
        let changed;
        await act(async () => {
            changed = await hook.result.current.tap();
        });

        expect(changed).toBe(false);
        expect(hook.result.current.label).toBe('listed');
    });

    it('does not report old closed rows when page 2 fails during approval', async () => {
        vi.useFakeTimers();
        const rows = [BASE, ...Array.from({ length: 149 }, (_, index) => ({
            ...BASE,
            action_index: String(5000 - index),
            current_status: 'cancelled',
        }))];
        let failSecondPage = false;
        const messaging = {
            getDispensersForAddress: vi.fn(async ({ opts }) => {
                const page = opts?.page || 1;
                if (failSecondPage && page === 2) throw new Error('page unavailable');
                return {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue(BASE),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging);
        await settleOpening();
        expect(hook.result.current.notice.summary).toContain('#7');

        failSecondPage = true;
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        expect(changed).toBe(false);
        expect(hook.result.current.notice.warnings).toEqual([]);
    });

    it('does not repeatedly report old rows across seven near-deadline reads', async () => {
        vi.useFakeTimers();
        const rows = [BASE, ...Array.from({ length: 899 }, (_, index) => ({
            ...BASE,
            action_index: String(6000 - index),
            current_status: 'cancelled',
        }))];
        let delayed = false;
        let approvalRead = 0;
        const messaging = {
            getDispensersForAddress: vi.fn(({ opts }) => {
                const page = opts?.page || 1;
                const answer = {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
                if (!delayed) return Promise.resolve(answer);
                if (page === 1) approvalRead += 1;
                const wait = (page + approvalRead) % 2 === 0 ? 300 : 400;
                return new Promise((resolve) => setTimeout(() => resolve(answer), wait));
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue(BASE),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging);
        await settleOpening();
        delayed = true;

        const results = [];
        for (let tap = 0; tap < 7; tap += 1) {
            let pending;
            await act(async () => {
                pending = hook.result.current.tap();
                await vi.advanceTimersByTimeAsync(3000);
                results.push(await pending);
            });
        }

        expect(results).toEqual(Array(7).fill(false));
        expect(hook.result.current.notice.warnings).toEqual([]);
    });

    it.each([
        ['empty', { ...BASE, current_status: 'empty', escrow_remaining: '0' }, 'empty'],
        ['owned closed', { ...BASE, current_status: 'cancelled' }, null],
    ])('keeps the %s notice when a busy address read becomes partial', async (
        _label, mainRow, expected,
    ) => {
        vi.useFakeTimers();
        const rows = [mainRow, ...Array.from({ length: 149 }, (_, index) => ({
            ...BASE,
            action_index: String(7000 - index),
            current_status: 'cancelled',
        }))];
        let failSecondPage = false;
        const messaging = {
            getDispensersForAddress: vi.fn(async ({ opts }) => {
                const page = opts?.page || 1;
                if (failSecondPage && page === 2) throw new Error('page unavailable');
                return {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue(mainRow),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging, {
            amount: '0.02', rate: 20, ownDestination: expected === null,
        });
        await settleOpening();
        const opening = hook.result.current.notice;
        if (expected === 'empty') expect(opening.summary).toMatch(/empty/i);
        else expect(opening).toBeNull();

        failSecondPage = true;
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        expect(changed).toBe(false);
        if (expected === 'empty') expect(hook.result.current.notice.summary).toMatch(/empty/i);
        else expect(hook.result.current.notice).toBeNull();
    });

    it.each([
        ['closed', { current_status: 'cancelled' }],
        ['less than one fill', { escrow_remaining: '4' }],
    ])('replaces a seen row that is %s during an unfinished read', async (_, changedRow) => {
        vi.useFakeTimers();
        let rows = [BASE, { ...BASE, action_index: '8', give_tick: 'PEPE' }];
        const messaging = {
            getDispensersForAddress: vi.fn(async ({ opts }) => {
                const page = opts?.page || 1;
                return {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
            }),
            getDispenserByActionIndex: vi.fn(async ({ actionIndex }) => (
                rows.find((row) => String(row.action_index) === String(actionIndex)) || BASE
            )),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging);
        await settleOpening();
        expect(hook.result.current.notice.summary).toContain('#7, #8');

        rows = [
            { ...BASE, ...changedRow },
            ...Array.from({ length: 1100 }, (_, index) => ({
                ...BASE,
                action_index: String(5000 - index),
                current_status: 'cancelled',
            })),
        ];
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        const visibleNotice = [
            hook.result.current.notice?.summary,
            ...(hook.result.current.notice?.warnings || []),
        ].join(' ');
        expect(changed).toBe(true);
        expect(visibleNotice).toContain('#7');
        expect(visibleNotice).toContain('#8');
        expect(visibleNotice).toMatch(changedRow.current_status ? /closed/i : /less than one fill/i);
    });

    it('keeps detail-only fields when a newer partial row lacks them', async () => {
        vi.useFakeTimers();
        const listed = {
            ...BASE,
            get_amount: null,
            fiat_amount: '1000',
        };
        const rows = [
            listed,
            ...Array.from({ length: 1100 }, (_, index) => ({
                ...BASE,
                action_index: String(5000 - index),
                current_status: 'cancelled',
            })),
        ];
        let detailFails = false;
        const messaging = {
            getDispensersForAddress: vi.fn(async ({ opts }) => {
                const page = opts?.page || 1;
                return {
                    data: rows.slice((page - 1) * 100, page * 100),
                    total: rows.length,
                };
            }),
            getDispenserByActionIndex: vi.fn(async () => {
                if (detailFails) throw new Error('detail unavailable');
                return { ...listed, fiat_code: 'USD' };
            }),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging, { amount: '0.02', rate: 40000 });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
            for (let pass = 0; pass < 30; pass += 1) await Promise.resolve();
        });
        expect(hook.result.current.notice.warnings.join(' ')).toContain('800 USD');

        detailFails = true;
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        expect(changed).toBe(false);
        expect(hook.result.current.notice.warnings.join(' ')).toContain('800 USD');
        expect(hook.result.current.notice.summary).toContain('priced in USD');
    });

    it('uses newer list stock when the detail read fails without a state', async () => {
        vi.useFakeTimers();
        let listed = { ...BASE, escrow_remaining: '50' };
        let failDetail = false;
        const messaging = {
            getDispensersForAddress: vi.fn(async () => ({ data: [listed], total: 1 })),
            getDispenserByActionIndex: vi.fn(async () => {
                if (failDetail) throw new Error('detail unavailable');
                return { ...listed, state: { status: 'open', give_remaining: '50' } };
            }),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging, { amount: '0.2', rate: 20 });
        await settleOpening();
        expect(hook.result.current.notice.summary).toContain('50 DOGI');

        listed = { ...listed, escrow_remaining: '25' };
        failDetail = true;
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        expect(changed).toBe(true);
        expect(hook.result.current.notice.summary).toContain('25 DOGI');
    });

    it('shows the changed amount available from a fiat-priced dispenser', async () => {
        vi.useFakeTimers();
        let row = {
            ...BASE,
            get_amount: null,
            fiat_code: 'USD',
            fiat_amount: '100',
        };
        const messaging = {
            getDispensersForAddress: vi.fn(async () => ({ data: [row], total: 1 })),
            getDispenserByActionIndex: vi.fn(async () => row),
            getListByActionIndex: vi.fn().mockResolvedValue({ list: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        };
        const hook = mountReview(messaging, { amount: '0.02', rate: 60000 });
        await settleOpening();
        const openingSummary = hook.result.current.notice.summary;

        row = { ...row, escrow_remaining: '25' };
        let changed;
        await act(async () => { changed = await hook.result.current.tap(); });

        expect(changed).toBe(true);
        expect(hook.result.current.notice.summary).not.toBe(openingSummary);
        expect(hook.result.current.notice.summary).toMatch(/25 DOGI/);
    });
});
