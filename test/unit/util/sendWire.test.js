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
import { outputPays, readSendOutputs } from '../../../packages/core/src/shared/utils/sendWire.js';

const SEGWIT = 'bcrt1qzyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3lgth6c';
const LEGACY = 'mtkx2FQ7QhPPZmVyLKVWMkfmYmvQRUXCmi';
// One text per version, each valid for that version alone.
const FIELDS = [
    `XCHAIN|25|${LEGACY}`,
    `XCHAIN|25|${LEGACY}|7|${SEGWIT}`,
    `XCHAIN|25|${LEGACY}|PEPE|7|${SEGWIT}`,
    `XCHAIN|25|${LEGACY}||PEPE|7|${SEGWIT}`,
];
const read = (version, fields) => readSendOutputs(`SEND|${version}|${fields}`.split('|'));
const spellings = (n) => [`${n}`, `+${n}`, `0${n}`, `${n}.`];

describe('the version of a SEND', () => {
    it.each([0, 1, 2, 3])('reads every spelling the platform reads as %i', (n) => {
        const plain = read(n, FIELDS[n]);
        expect(plain).toHaveLength(n === 0 ? 1 : 2);
        for (const text of [...spellings(n), ...(n === 0 ? ['-0'] : [])]) {
            for (const padded of [text, ` ${text}`, `${text}  `, `\t${text}\u00a0`]) {
                expect(read(padded, FIELDS[n]), JSON.stringify(padded)).toEqual(plain);
            }
        }
    });

    it.each([
        '', ' ', '000', '001', '1.0', '1e0', '0x1', '0b1', '0o1', '-1', '.1', '+-1', '1 0', '"1"', '\u0661', '\uff11', '4', 'null',
    ])('reads nothing out of a SEND whose version is %j', (version) => {
        for (const fields of FIELDS) expect(read(version, fields)).toBeNull();
    });
});

describe('a token name', () => {
    const tickOf = (name) => read(0, `${name}|25|${LEGACY}`)[0].tick;

    it('is shown in capitals', () => {
        expect(tickOf(' pepe.v2 ')).toBe('PEPE.V2');
    });

    // Kelvin sign, dotless i, long s, ligature, sharp s, e with a combining accent.
    it.each(['PEPE\u212a', 'T\u0131P', 'CA\u017fH', '\ufb01X', '\u00df', 'E\u0301'])(
        'never turns another character into a Latin letter: %s', (name) => {
            expect(tickOf(name)).toBe(name);
        },
    );
});

describe('the address an output pays', () => {
    const pays = (destination, ...addresses) => outputPays({ destination }, addresses);

    it('ignores case for a segwit address written in one case', () => {
        expect(pays(SEGWIT.toUpperCase(), LEGACY, SEGWIT)).toBe(true);
        expect(pays(`${SEGWIT.slice(0, -1)}C`, SEGWIT)).toBe(false);
    });

    it('keeps case for every other address', () => {
        expect(pays(LEGACY, LEGACY)).toBe(true);
        expect(pays(LEGACY.toLowerCase(), LEGACY)).toBe(false);
        expect(pays('^12', LEGACY)).toBe(false);
        expect(pays('', '')).toBe(false);
    });
});
