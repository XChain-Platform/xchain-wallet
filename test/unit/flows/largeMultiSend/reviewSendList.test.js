// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    reviewSendList,
    SEND_LIST_PAGE_SIZE,
    sendListPage,
} from '../../../../packages/core/src/flows/largeMultiSend/reviewSendList.js';

function parsed(overrides = {}) {
    return {
        rows: [{ line: 1, address: 'address', tick: 'XCH', amount: '1' }],
        invalid: [],
        duplicates: [],
        totals: { XCH: '1' },
        ...overrides,
    };
}

describe('reviewSendList', () => {
    it('blocks Continue when any row is invalid', () => {
        const review = reviewSendList(parsed({
            invalid: [{ line: 2, code: 'AMOUNT_SHAPE' }],
        }), { balances: { XCH: '1' } });

        expect(review.invalidCount).toBe(1);
        expect(review.canContinue).toBe(false);
    });

    it('compares token totals exactly at one base unit around the balance', () => {
        const over = reviewSendList(parsed({ totals: { XCH: '1.00000001' } }), {
            balances: { XCH: '1.00000000' },
        });
        const equal = reviewSendList(parsed({ totals: { XCH: '1.00000000' } }), {
            balances: { XCH: '1' },
        });

        expect(over.lines).toEqual([{
            tick: 'XCH',
            total: '1.00000001',
            balance: '1.00000000',
            over: true,
        }]);
        expect(over.canContinue).toBe(false);
        expect(equal.lines[0].over).toBe(false);
        expect(equal.canContinue).toBe(true);
    });

    it('uses zero for missing and unreadable balances', () => {
        const review = reviewSendList(parsed({
            totals: { XCH: '1', ALT: '2' },
        }), { balances: { ALT: 'not-a-decimal' } });

        expect(review.lines).toEqual([
            { tick: 'XCH', total: '1', balance: '0', over: true },
            { tick: 'ALT', total: '2', balance: '0', over: true },
        ]);
    });

    it('blocks when the coin needed exceeds the native balance', () => {
        const review = reviewSendList(parsed({ totals: { TOKEN: '4' } }), {
            balances: { TOKEN: '4', XCH: '0.99' },
            nativeTick: 'XCH',
            coinNeeded: '1',
        });

        expect(review.feeLine).toEqual({
            tick: 'XCH',
            required: '1',
            balance: '0.99',
            over: true,
        });
        expect(review.canContinue).toBe(false);
    });

    it('leaves the fee line null when no coin figure is available', () => {
        const review = reviewSendList(parsed(), {
            balances: { XCH: '1' },
            nativeTick: 'XCH',
            coinNeeded: null,
        });

        expect(review.feeLine).toBeNull();
        expect(review.canContinue).toBe(true);
    });

    it('adds a native-coin send to the coin requirement exactly', () => {
        const review = reviewSendList(parsed({ totals: { XCH: '9007199254740993.01' } }), {
            balances: { XCH: '9007199254740993.01000002' },
            nativeTick: 'XCH',
            coinNeeded: '0.00000002',
        });

        expect(review.feeLine).toEqual({
            tick: 'XCH',
            required: '9007199254740993.01000002',
            balance: '9007199254740993.01000002',
            over: false,
        });
        expect(review.canContinue).toBe(true);
    });

    it('counts duplicate groups without blocking Continue', () => {
        const review = reviewSendList(parsed({
            duplicates: [{ address: 'address', tick: 'XCH', lines: [1, 2] }],
        }), { balances: { XCH: '1' } });

        expect(review.duplicateCount).toBe(1);
        expect(review.canContinue).toBe(true);
    });

    it('blocks an empty list', () => {
        const review = reviewSendList(parsed({ rows: [], totals: {} }));

        expect(review.rowCount).toBe(0);
        expect(review.canContinue).toBe(false);
    });
});

describe('sendListPage', () => {
    it('pages 250 rows in groups of 100 and clamps low and high pages', () => {
        const rows = Array.from({ length: 250 }, (_, index) => ({ index }));

        expect(SEND_LIST_PAGE_SIZE).toBe(100);
        expect(sendListPage(rows, 1)).toEqual({
            rows: rows.slice(0, 100),
            page: 1,
            pageCount: 3,
        });
        expect(sendListPage(rows, 2)).toEqual({
            rows: rows.slice(100, 200),
            page: 2,
            pageCount: 3,
        });
        expect(sendListPage(rows, 3)).toEqual({
            rows: rows.slice(200),
            page: 3,
            pageCount: 3,
        });
        expect(sendListPage(rows, 0).page).toBe(1);
        expect(sendListPage(rows, 0).rows).toEqual(rows.slice(0, 100));
        expect(sendListPage(rows, 9).page).toBe(3);
        expect(sendListPage(rows, 9).rows).toEqual(rows.slice(200));
    });

    it('reports one empty page for an empty list', () => {
        expect(sendListPage([], 4)).toEqual({ rows: [], page: 1, pageCount: 1 });
    });
});
