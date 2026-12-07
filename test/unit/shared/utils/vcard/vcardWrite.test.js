// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    escapeParam,
    escapeText,
    foldLine,
    property,
} from '../../../../../packages/core/src/shared/utils/vcard/vcardWrite.js';

const unfold = (line) => line.replace(/\r\n[ \t]/g, '');

describe('vCard writer helpers', () => {
    it('escapes text delimiters and every form of line break', () => {
        const hostile = '\\\r\nEND:VCARD\rBEGIN:VCARD\nnext,part;end';
        const written = property('NOTE', null, escapeText(hostile));

        expect(written).toBe('NOTE:\\\\\\nEND:VCARD\\nBEGIN:VCARD\\nnext\\,part\\;end');
        expect(written).not.toMatch(/\r(?!\n )|\n(?! )/);
    });

    it('quotes parameter delimiters and spaces after removing quotes', () => {
        expect(escapeParam('work')).toBe('work');
        expect(escapeParam('say "hi": work')).toBe('"say hi: work"');
        expect(escapeParam('one,two;three')).toBe('"one,two;three"');
    });

    it('writes parameters and an optional group prefix', () => {
        expect(property('TEL', { TYPE: 'work voice', PREF: 1 }, '+1 555', 'item1'))
            .toBe('item1.TEL;TYPE="work voice";PREF=1:+1 555');
    });

    it('folds a long emoji line at UTF-8 boundaries and unfolds exactly', () => {
        const original = `NOTE:${'😀'.repeat(200)}`;
        const folded = foldLine(original);
        const physicalLines = folded.split('\r\n');

        expect(physicalLines.length).toBeGreaterThan(1);
        expect(physicalLines.slice(1).every((line) => line.startsWith(' '))).toBe(true);
        expect(physicalLines.every((line) => Buffer.byteLength(line, 'utf8') <= 75)).toBe(true);
        expect(physicalLines.every((line) => !line.includes('\uFFFD'))).toBe(true);
        expect(unfold(folded)).toBe(original);
    });
});
