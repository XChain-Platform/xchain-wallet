// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the words for a rolling limit still filling its first window, in every language.

import { afterAll, describe, expect, it } from 'vitest';
import { setLocale } from '../../../packages/core/src/i18n/index.js';
import { coSignPauseText, pauseDuration, savePauseText } from '../../../packages/core/src/shared/utils/coSignPause.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = 500_000 * HOUR;
const LOCALES = ['en', 'es', 'zh-CN', 'ja', 'ko', 'ru', 'pt-BR', 'ar'];
const paused = (readyAt) => ({ policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: readyAt });

afterAll(() => setLocale('en'));

describe('the wait', () => {
    it.each([
        [1, '1 minute'], [MIN, '1 minute'], [MIN + 1, '2 minutes'], [HOUR - MIN, '59 minutes'],
        [HOUR - 1, '1 hour'], [HOUR + 5 * MIN, '1 hour 5 minutes'], [24 * HOUR - 1, '24 hours'],
        [48 * HOUR, '2 days'], [49 * HOUR, '2 days 1 hour'], [168 * HOUR - 1, '7 days'],
    ])('writes %i ms as %s, rounded up', (ms, text) => {
        expect(pauseDuration(ms)).toBe(text);
    });

    it.each([
        ['ru', [[HOUR, '1 час'], [2 * HOUR, '2 часа'], [5 * HOUR, '5 часов'], [21 * HOUR, '21 час'], [21 * MIN, '21 минуту'], [72 * HOUR, '3 дня']]],
        ['ar', [[HOUR, 'ساعة واحدة'], [2 * HOUR, 'ساعتين'], [5 * HOUR, '5 ساعات'], [24 * HOUR, '24 ساعة'], [2 * MIN, 'دقيقتين'], [72 * HOUR, '3 أيام']]],
        ['ja', [[HOUR, '1時間']]],
    ])('uses the right plural in %s', async (locale, cases) => {
        await setLocale(locale);
        for (const [ms, text] of cases) expect(pauseDuration(ms)).toBe(text);
    });

    it.each(LOCALES)('states the time left in %s', async (locale) => {
        await setLocale(locale);
        const why = coSignPauseText(paused(T0 + 5 * HOUR), T0);
        const hint = savePauseText({ policy: {}, window: null }, { windowEnabled: true, windowHours: '24' }, T0);
        expect(why).toContain(pauseDuration(5 * HOUR));
        expect(hint).toContain(pauseDuration(24 * HOUR));
        expect(why + hint).not.toMatch(/[{}]|coSigner\./);
    });

    it('says why, when, and that a hand approval does not skip it', async () => {
        await setLocale('en');
        const text = coSignPauseText(paused(T0 + 5 * HOUR), T0);
        expect(text).toContain('still being recorded');
        expect(text).toContain('Approvals start again in 5 hours.');
        expect(text).toContain('even by hand');
        expect(text).not.toMatch(/error|fail|corrupt|couldn't|coverage/i);
    });

    it('says nothing for any other refusal', () => {
        expect(coSignPauseText({ policyReason: 'POLICY_DENIED', windowReadyAt: T0 }, 0)).toBeNull();
        expect(coSignPauseText(null)).toBeNull();
    });
});

describe('the line before a save', () => {
    const on = (hours) => ({ windowEnabled: true, windowHours: hours });
    const capped = (hours, window) => ({ policy: { maxPerWindow: { hours } }, window });

    it('names one full window when a limit is added or put back', async () => {
        await setLocale('en');
        expect(savePauseText({ policy: { maxPerWindow: null }, window: { coverageStart: T0 - 90 * HOUR } }, on('24'), T0)).toContain('for 24 hours');
        expect(savePauseText({ policy: {}, window: null }, on('0.5'), T0)).toContain('for 30 minutes');
    });

    it('names one full longer window when the window gets longer', () => {
        expect(savePauseText(capped(24, { coverageStart: T0 - 24 * HOUR }), on('48'), T0)).toContain('for 2 days');
        expect(savePauseText(capped(24, { entries: [] }), on('30'), T0)).toContain('for 30 hours');
        expect(savePauseText(capped(24, null), on('48'), T0)).toContain('for 2 days');
    });

    it('says nothing when the save pauses nothing', () => {
        const stored = capped(24, { coverageStart: T0 - 24 * HOUR });
        expect(savePauseText(stored, on('24'), T0)).toBeNull();
        expect(savePauseText(stored, on('12'), T0)).toBeNull();
        expect(savePauseText(stored, { windowEnabled: false, windowHours: '48' }, T0)).toBeNull();
        expect(savePauseText({ policy: {}, window: null }, on(''), T0)).toBeNull();
        expect(savePauseText(null, on('24'), T0)).toBeNull();
    });
});
