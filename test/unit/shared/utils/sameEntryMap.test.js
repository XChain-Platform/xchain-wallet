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
import { sameEntryMap } from '../../../../packages/core/src/shared/utils/sameEntryMap.js';

describe('sameEntryMap', () => {
    it('reuses the previous Map when rebuilt with the same entries', () => {
        const firstValue = { price: 1 };
        const secondValue = { price: 2 };
        const prev = new Map([
            ['first', firstValue],
            ['second', secondValue],
        ]);
        const next = new Map([
            ['second', secondValue],
            ['first', firstValue],
        ]);

        expect(sameEntryMap(prev, next)).toBe(prev);
    });

    it('returns the new Map when an equal-content value has a new identity', () => {
        const prev = new Map([['asset', { price: 1 }]]);
        const next = new Map([['asset', { price: 1 }]]);

        expect(sameEntryMap(prev, next)).toBe(next);
    });

    it('returns the new Map when a key is added', () => {
        const value = { price: 1 };
        const prev = new Map([['first', value]]);
        const next = new Map([
            ['first', value],
            ['second', value],
        ]);

        expect(sameEntryMap(prev, next)).toBe(next);
    });

    it('returns the new Map when a key is removed', () => {
        const value = { price: 1 };
        const prev = new Map([
            ['first', value],
            ['second', value],
        ]);
        const next = new Map([['first', value]]);

        expect(sameEntryMap(prev, next)).toBe(next);
    });

    it('returns the new Map when a key is replaced without changing size', () => {
        const value = { price: 1 };
        const prev = new Map([['first', value]]);
        const next = new Map([['second', value]]);

        expect(sameEntryMap(prev, next)).toBe(next);
    });

    it.each([null, undefined, {}])('returns next when prev is %s', (prev) => {
        const next = new Map([['asset', { price: 1 }]]);

        expect(sameEntryMap(prev, next)).toBe(next);
    });

    it('reuses the previous Map when both Maps are empty', () => {
        const prev = new Map();
        const next = new Map();

        expect(sameEntryMap(prev, next)).toBe(prev);
    });

    it('compares values with Object.is semantics', () => {
        const prevWithNaN = new Map([['asset', NaN]]);
        const nextWithNaN = new Map([['asset', NaN]]);
        const prevWithPositiveZero = new Map([['asset', 0]]);
        const nextWithNegativeZero = new Map([['asset', -0]]);

        expect(sameEntryMap(prevWithNaN, nextWithNaN)).toBe(prevWithNaN);
        expect(sameEntryMap(prevWithPositiveZero, nextWithNegativeZero)).toBe(
            nextWithNegativeZero,
        );
    });

    it('does not change the size, entries or order of either Map', () => {
        const firstValue = { price: 1 };
        const secondValue = { price: 2 };
        const prev = new Map([
            ['first', firstValue],
            ['second', secondValue],
        ]);
        const next = new Map([
            ['second', secondValue],
            ['first', firstValue],
        ]);
        const prevEntries = [...prev];
        const nextEntries = [...next];

        sameEntryMap(prev, next);

        expect(prev.size).toBe(2);
        expect(next.size).toBe(2);
        expect([...prev]).toEqual(prevEntries);
        expect([...next]).toEqual(nextEntries);
    });
});
