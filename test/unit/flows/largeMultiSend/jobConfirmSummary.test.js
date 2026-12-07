// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    CONFIRM_EDGE_COUNT,
    jobConfirmSummary,
} from '../../../../packages/core/src/flows/largeMultiSend/jobConfirmSummary.js';
import { sumDecimalStrings } from '../../../../packages/core/src/shared/utils/amountFormat.js';

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(deepFreeze);
    }
    return value;
}

function row(line, overrides = {}) {
    return {
        line,
        address: `recipient-${line}`,
        tick: 'XCH',
        amount: String(line),
        ...overrides,
    };
}

function summarize(input) {
    return jobConfirmSummary(deepFreeze(input));
}

describe('jobConfirmSummary', () => {
    it('summarizes 17,000 rows while preserving token and edge order', () => {
        const rows = Array.from({ length: 17_000 }, (_, index) => ({
            line: index + 2,
            address: `recipient-${index === 16_999 ? 0 : index}`,
            tick: index % 2 === 0 ? 'FIRST' : 'SECOND',
            amount: `${index + 1}.${index % 10}`,
        }));
        const summary = summarize({ rows, from: '  sender  ' });
        const firstAmounts = rows.filter(({ tick }) => tick === 'FIRST').map(({ amount }) => amount);
        const secondAmounts = rows.filter(({ tick }) => tick === 'SECOND').map(({ amount }) => amount);

        expect(CONFIRM_EDGE_COUNT).toBe(3);
        expect(summary).toMatchObject({
            from: 'sender',
            rowCount: 17_000,
            recipientCount: 16_999,
            transactionCount: null,
            fee: null,
            hiddenCount: 16_994,
        });
        expect(summary.totals).toEqual([
            { tick: 'FIRST', total: sumDecimalStrings(firstAmounts) },
            { tick: 'SECOND', total: sumDecimalStrings(secondAmounts) },
        ]);
        expect(summary.firstRecipients).toEqual(rows.slice(0, 3));
        expect(summary.lastRecipients).toEqual(rows.slice(-3));
        expect(summary.firstRecipients.map(({ line }) => line)).toEqual([2, 3, 4]);
        expect(summary.lastRecipients.map(({ line }) => line)).toEqual([16_999, 17_000, 17_001]);
    });

    it.each([
        { count: 0, first: [], last: [], hiddenCount: 0 },
        { count: 2, first: [1, 2], last: [], hiddenCount: 0 },
        { count: 4, first: [1, 2, 3], last: [4], hiddenCount: 0 },
        { count: 6, first: [1, 2, 3], last: [4, 5, 6], hiddenCount: 0 },
    ])('splits $count rows into non-overlapping edge lists', ({
        count, first, last, hiddenCount,
    }) => {
        const summary = summarize({
            rows: Array.from({ length: count }, (_, index) => row(index + 1)),
            from: 'sender',
        });

        expect(summary.firstRecipients.map(({ line }) => line)).toEqual(first);
        expect(summary.lastRecipients.map(({ line }) => line)).toEqual(last);
        expect(summary.hiddenCount).toBe(hiddenCount);
    });

    it('reads non-negative safe integer transaction and fee estimates independently', () => {
        const rows = [row(1)];

        expect(summarize({ rows, estimate: { transactions: 7, fee: 12_345 } }))
            .toMatchObject({ transactionCount: 7, fee: 12_345 });
        expect(summarize({ rows })).toMatchObject({ transactionCount: null, fee: null });
        expect(summarize({ rows, estimate: { transactions: -1, fee: 2.5 } }))
            .toMatchObject({ transactionCount: null, fee: null });
        expect(summarize({ rows, estimate: { transactions: 4, fee: -1 } }))
            .toMatchObject({ transactionCount: 4, fee: null });
        expect(summarize({ rows, estimate: { transactions: 1.5, fee: 9 } }))
            .toMatchObject({ transactionCount: null, fee: 9 });
    });

    it.each(['', '   ', null, 42, {}])('normalizes the sender %j to null', (from) => {
        expect(summarize({ rows: [], from }).from).toBeNull();
    });

    it('adds decimal-string amounts exactly', () => {
        const summary = summarize({
            rows: [
                row(1, { amount: '0.1' }),
                row(2, { amount: '0.2' }),
            ],
        });

        expect(summary.totals).toEqual([{ tick: 'XCH', total: '0.3' }]);
    });

    it('returns fresh recipient entries on every call', () => {
        const input = deepFreeze({ rows: [row(1), row(2)], from: 'sender' });
        const first = jobConfirmSummary(input);

        first.firstRecipients[0].address = 'changed';

        expect(jobConfirmSummary(input).firstRecipients[0].address).toBe('recipient-1');
        expect(input.rows[0].address).toBe('recipient-1');
    });

    it.each([undefined, null, {}, 'rows'])('rejects non-array rows', (rows) => {
        expect(() => jobConfirmSummary(deepFreeze({ rows })))
            .toThrowError(TypeError);
        expect(() => jobConfirmSummary(deepFreeze({ rows })))
            .toThrow(/jobConfirmSummary/);
    });
});
