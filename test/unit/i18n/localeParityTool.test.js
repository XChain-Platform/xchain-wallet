// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import {
    compareLocale,
    placeholderNames,
} from '../../../tools/i18n/locale-parity.mjs';

describe('locale parity tool', () => {
    it('finds simple argument names', () => {
        expect(placeholderNames('Hi {name}')).toEqual(['name']);
    });

    it('finds plural selectors and arguments inside branches without treating # as a name', () => {
        expect(placeholderNames(
            '{count, plural, one {# file from {sender}} other {# files}}',
        )).toEqual(['count', 'sender']);
    });

    it('finds select selectors and arguments inside branches', () => {
        expect(placeholderNames(
            '{audience, select, private {For {recipient}} other {For everyone}}',
        )).toEqual(['audience', 'recipient']);
    });

    it('finds arguments inside tags without treating the tag as a name', () => {
        expect(placeholderNames('<b>{amount}</b>')).toEqual(['amount']);
    });

    it('reports missing and extra keys in sorted order', () => {
        expect(compareLocale({
            english: { zebra: 'Zebra', alpha: 'Alpha' },
            translated: { omega: 'Omega', zebra: 'Cebra' },
        })).toEqual({
            missing: ['alpha'],
            extra: ['omega'],
            placeholderGaps: [],
            unparsable: [],
        });
    });

    it('reports a placeholder dropped from one plural branch', () => {
        expect(compareLocale({
            english: {
                files: '{count, plural, one {# file from {sender}} other {# files}}',
            },
            translated: {
                files: '{count, plural, one {# archivo} other {# archivos}}',
            },
        }).placeholderGaps).toEqual([{ key: 'files', names: ['sender'] }]);
    });

    it('allows translations to reorder placeholders', () => {
        expect(compareLocale({
            english: { greeting: 'Hello {first} {last}' },
            translated: { greeting: '{last}, {first}, hola' },
        }).placeholderGaps).toEqual([]);
    });

    it('reports unbalanced braces as unparsable without throwing', () => {
        expect(compareLocale({
            english: { broken: 'Hello {name}' },
            translated: { broken: 'Hola {name' },
        })).toEqual({
            missing: [],
            extra: [],
            placeholderGaps: [],
            unparsable: ['broken'],
        });
    });

    it('returns four empty lists for identical dictionaries', () => {
        const dictionary = {
            files: '{count, plural, one {# file} other {# files}}',
            greeting: 'Hello {name}',
        };

        expect(compareLocale({ english: dictionary, translated: dictionary })).toEqual({
            missing: [],
            extra: [],
            placeholderGaps: [],
            unparsable: [],
        });
    });
});
