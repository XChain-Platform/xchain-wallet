// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    birthdayDayOptions,
    birthdayMonthOptions,
} from '../../../packages/core/src/shared/components/contactProfile/birthdayOptions.js';

describe('birthday options', () => {
    it('builds all English month options', () => {
        const options = birthdayMonthOptions();

        expect(options).toHaveLength(12);
        expect(options[0]).toEqual({ value: '1', label: 'January' });
        expect(options[11]).toEqual({ value: '12', label: 'December' });
    });

    it('localizes month labels', () => {
        const options = birthdayMonthOptions('de');

        expect(options[0].label).toBe('Januar');
        expect(options[2].label).toBe('März');
    });

    it('builds every day through 31', () => {
        const options = birthdayDayOptions();

        expect(options).toHaveLength(31);
        expect(options[0]).toEqual({ value: '1', label: '1' });
        expect(options[30]).toEqual({ value: '31', label: '31' });
    });

    it('freezes the arrays and every option', () => {
        const lists = [birthdayMonthOptions(), birthdayDayOptions()];

        for (const options of lists) {
            expect(Object.isFrozen(options)).toBe(true);
            expect(options.every((option) => Object.isFrozen(option))).toBe(true);
        }
    });

    it('answers equal lists on repeated calls', () => {
        expect(birthdayMonthOptions()).toEqual(birthdayMonthOptions());
        expect(birthdayDayOptions()).toEqual(birthdayDayOptions());
    });
});
