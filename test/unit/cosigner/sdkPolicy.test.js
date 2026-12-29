// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the form a stored agent account policy takes on its way to the SDK.

import { describe, it, expect } from 'vitest';
import { policyForSdk } from '../../../packages/core/src/cosigner/sdkPolicy.js';

const BASE = { allowedActions: ['SEND'] };
const EVERYWHERE = (cap) => ({
    ...BASE,
    maxPerAction: { SEND: { TOK: cap } },
    maxPerWindow: { hours: 24, perTick: { TOK: cap } },
    confirmAbove: { perTick: { TOK: cap } },
});

describe('policyForSdk', () => {
    it('leaves out only the limits nobody set', () => {
        expect(policyForSdk({
            ...BASE, allowedDestinations: null, maxPerAction: null, maxPerWindow: undefined, confirmAbove: null,
        })).toEqual(BASE);
        const shaped = policyForSdk({
            ...BASE, maxPerWindow: { hours: 24, maxActions: 3, perTick: null }, confirmAbove: { perTick: undefined },
        });
        expect(Object.keys(shaped.maxPerWindow)).toEqual(['hours', 'maxActions']);
        expect(Object.keys(shaped.confirmAbove)).toEqual([]);
    });

    it('keeps every other field and does not change the stored policy', () => {
        const stored = Object.freeze({
            ...EVERYWHERE('.5'), allowedDestinations: ['a'], allowedTicks: ['TOK'], tickIds: { TOK: 7 },
        });
        const copy = structuredClone(stored);
        expect(policyForSdk(stored)).toEqual({ ...copy, ...EVERYWHERE('0.5') });
        expect(stored).toEqual(copy);
    });

    it.each([['.5', '0.5'], ['1.', '1'], ['.50', '0.50'], ['007.', '007']])('writes %j as %j', (typed, plain) => {
        expect(policyForSdk(EVERYWHERE(typed))).toEqual(EVERYWHERE(plain));
    });

    it.each([
        '0', '05', '1.5', 5, 0.5, '-1', '-.5', '+5', ' 5', '5 ', '.', '', '1e3', '.5e3', '0x10', '1,000', '1.2.', 'Infinity', 'NaN',
        Infinity, null, undefined, {}, [],
    ])('hands %j over as stored', (cap) => {
        expect(policyForSdk(EVERYWHERE(cap))).toStrictEqual(EVERYWHERE(cap));
    });

    it.each([
        { maxPerAction: {} }, { maxPerAction: { SEND: {} } }, { maxPerAction: { SEND: null } }, { maxPerAction: [] },
        { maxPerAction: '' }, { maxPerAction: 0 }, { maxPerAction: false }, { maxPerWindow: 'x' }, { maxPerWindow: [] },
        { maxPerWindow: { hours: 24, maxActions: null } }, { maxPerWindow: { hours: 24, perTick: {} } },
        { maxPerWindow: { hours: 24, perTick: [] } }, { maxPerWindow: { hours: 24, perTick: '' } },
        { confirmAbove: {} }, { confirmAbove: { perTick: 5 } }, { allowedDestinations: [] },
    ])('never drops the empty or malformed limit %j', (limit) => {
        expect(policyForSdk({ ...BASE, ...limit })).toStrictEqual({ ...BASE, ...limit });
    });
});
