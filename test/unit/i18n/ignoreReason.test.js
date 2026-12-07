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
import { parseIgnoreReason } from '../../../tools/i18n/ignore-reason.mjs';

describe('i18n ignore reason parser', () => {
    it.each([
        [
            '// i18n-ignore: test/unit/routes/Foo.test.jsx',
            'test/unit/routes/Foo.test.jsx',
        ],
        [
            '// i18n-ignore: test/unit/routes/Foo.test.jsx pins it',
            'test/unit/routes/Foo.test.jsx pins it',
        ],
        [
            '// i18n-ignore: test/unit/routes/Foo.test.jsx pins this',
            'test/unit/routes/Foo.test.jsx pins this',
        ],
        [
            '// i18n-ignore: test/unit/routes/Foo.test.jsx pins this wording',
            'test/unit/routes/Foo.test.jsx pins this wording',
        ],
        [
            '// i18n-ignore: test/unit/routes/Foo.test.jsx pins this copy',
            'test/unit/routes/Foo.test.jsx pins this copy',
        ],
    ])('recognizes a test path at the start of %s', (line, reason) => {
        expect(parseIgnoreReason(line)).toEqual({
            reason,
            testPaths: ['test/unit/routes/Foo.test.jsx'],
            testPinned: true,
        });
    });

    it('removes a JSX comment closer and ignores following source', () => {
        const line = '{/* i18n-ignore: test/unit/routes/Foo.test.jsx */}<Foo title="Copy" />';
        expect(parseIgnoreReason(line)).toEqual({
            reason: 'test/unit/routes/Foo.test.jsx',
            testPaths: ['test/unit/routes/Foo.test.jsx'],
            testPinned: true,
        });
    });

    it.each([
        '// i18n-ignore: internal state identifier',
        '// i18n-ignore: stage id',
        '// i18n-ignore: internal value, not rendered',
    ])('keeps a non-test reason from %s', (line) => {
        expect(parseIgnoreReason(line)).toEqual({
            reason: line.slice('// i18n-ignore: '.length),
            testPaths: [],
            testPinned: false,
        });
    });

    it('accepts a reason without a colon', () => {
        expect(parseIgnoreReason('// i18n-ignore stage id')).toEqual({
            reason: 'stage id',
            testPaths: [],
            testPinned: false,
        });
    });

    it('returns an empty reason for a bare marker', () => {
        expect(parseIgnoreReason('// i18n-ignore')).toEqual({
            reason: '',
            testPaths: [],
            testPinned: false,
        });
    });

    it('returns null for a line without a marker', () => {
        expect(parseIgnoreReason('const label = "Visible copy";')).toBeNull();
    });

    it('collects test-directory paths and named test files throughout the reason', () => {
        const line = '// i18n-ignore: internal contract checked by test/fixtures/copy.js, src/Foo.test.jsx, src/Foo.spec.jsx and scripts/copy.smoke.mjs';
        expect(parseIgnoreReason(line)).toEqual({
            reason: 'internal contract checked by test/fixtures/copy.js, src/Foo.test.jsx, src/Foo.spec.jsx and scripts/copy.smoke.mjs',
            testPaths: [
                'test/fixtures/copy.js',
                'src/Foo.test.jsx',
                'src/Foo.spec.jsx',
                'scripts/copy.smoke.mjs',
            ],
            testPinned: false,
        });
    });

    it('removes a block comment closer', () => {
        expect(parseIgnoreReason('value /* i18n-ignore: stage id */')).toEqual({
            reason: 'stage id',
            testPaths: [],
            testPinned: false,
        });
    });
});
