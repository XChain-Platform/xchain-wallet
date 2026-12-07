// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Pins the address key against the utf8_general_ci weights of MariaDB's
// utf8mb3_general_ci casefold table. The digest covers every BMP code point
// whose weight is an ASCII letter or digit, written as "<hex code point>:<ASCII
// weight>" lines in code point order, as decoded from the server's own table.

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generalCiAddressKey } from '../../../packages/core/src/airdrop/generalCiFold.js';

const DECODED_FOLD_COUNT = 554;
const DECODED_FOLD_DIGEST = 'd357a7c07e7c1dbd39e69771d8ea617401ea89cd5e6f555db149b7dedff3dea7';

function asciiFolds() {
    const lines = [];
    for (let cp = 0; cp < 0x10000; cp++) {
        if (cp >= 0xD800 && cp <= 0xDFFF) continue;
        const key = generalCiAddressKey(String.fromCharCode(cp));
        if (/^[0-9A-Z]$/.test(key)) lines.push(`${cp.toString(16)}:${key}`);
    }
    return lines;
}

describe('generalCiAddressKey', () => {
    it('folds exactly the BMP characters the decoded collation weighs as ASCII', () => {
        const lines = asciiFolds();

        expect(lines).toHaveLength(DECODED_FOLD_COUNT);
        expect(createHash('sha256').update(lines.join('\n')).digest('hex')).toBe(DECODED_FOLD_DIGEST);
    });

    it('equates spellings the collation puts on one row', () => {
        const same = [
            ['\u00DF', 's'], ['\u017F', 'S'], ['\u0131', 'i'], ['\u0130', 'I'],
            ['\u00F6', 'o'], ['\u00F6', 'O'], ['\u00C5', 'a'], ['\u1E9B', 's'],
            ['abcxyz', 'ABCXYZ'],
        ];
        for (const [a, b] of same) expect(generalCiAddressKey(a)).toBe(generalCiAddressKey(b));
    });

    it('keeps apart spellings the collation puts on separate rows', () => {
        const apart = [
            ['o', '0'], ['\u00F8', 'o'], ['\u0111', 'd'], ['\u212A', 'k'],
            ['\u212B', 'a'], ['\uFF21', 'A'], ['o\u0308', 'o'], ['\uFB00', 'ff'],
            ['\u{1D400}', 'A'],
        ];
        for (const [a, b] of apart) expect(generalCiAddressKey(a)).not.toBe(generalCiAddressKey(b));
    });
});
