// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    MAX_VCARD_BYTES,
    MAX_VCARD_CARDS,
    MAX_VCARD_LINE_BYTES,
    MAX_VCARD_PROPERTIES,
    VcardParseError,
    parseProperty,
    splitList,
    splitStructured,
    splitVcards,
    unescapeText,
} from '../../../../../packages/core/src/shared/utils/vcard/vcardLines.js';

const card = (lines) => `BEGIN:VCARD\r\n${lines.join('\r\n')}\r\nEND:VCARD\r\n`;

describe('vCard line reader', () => {
    it('unfolds space and tab continuations', () => {
        expect(splitVcards('BEGIN:VCARD\r\nFN:One \r\n Two\r\nNOTE:A\r\n\tB\r\nEND:VCARD')[0])
            .toEqual(['FN:One Two', 'NOTE:AB']);
    });

    it('joins and decodes quoted-printable soft breaks with the declared charset', () => {
        const [lines] = splitVcards(card([
            'FN;ENCODING=QUOTED-PRINTABLE;CHARSET=ISO-8859-1:Andr=E9=',
            ' Dupont',
        ]));
        expect(parseProperty(lines[0]).value).toBe('AndréDupont');
    });

    it('does not treat a base64 equals sign as a soft break', () => {
        const [lines] = splitVcards(card(['VERSION:2.1', 'PHOTO;ENCODING=BASE64:/9j=']));
        expect(lines).toEqual(['VERSION:2.1', 'PHOTO;ENCODING=BASE64:/9j=']);
    });

    it('parses structured, list, 2.1, quoted, and grouped properties', () => {
        const adr = parseProperty('item1.ADR;LABEL="Home; primary":;;12 Main\\; Rear;Town;;;');
        const tel = parseProperty('TEL;CELL;VOICE:+1 555 0100');
        expect(adr).toMatchObject({
            group: 'item1',
            name: 'ADR',
            params: { LABEL: ['Home; primary'] },
        });
        expect(splitStructured(adr.value)).toEqual(['', '', '12 Main; Rear', 'Town', '', '', '']);
        expect(tel.params).toEqual({ TYPE: ['CELL', 'VOICE'] });
        expect(splitList('one\\,primary,two')).toEqual(['one,primary', 'two']);
        expect(unescapeText('line one\\nline two\\\\end')).toBe('line one\nline two\\end');
    });

    it('reads an unknown charset label as UTF-8', () => {
        expect(parseProperty('FN;ENCODING=QUOTED-PRINTABLE;CHARSET=X-NOT-REAL:J=C3=B6rg').value)
            .toBe('Jörg');
    });

    it.each([
        ['NESTED_CARD', 1, 'BEGIN:VCARD\nBEGIN:VCARD\nEND:VCARD\nEND:VCARD'],
        ['TOO_MANY_PROPERTIES', 1, card(Array(MAX_VCARD_PROPERTIES + 1).fill('X:A'))],
        ['LINE_TOO_LONG', 1, card([`NOTE:${'a'.repeat(MAX_VCARD_LINE_BYTES)}`])],
        ['TOO_MANY_CARDS', MAX_VCARD_CARDS + 1, card(['FN:A']).repeat(MAX_VCARD_CARDS + 1)],
    ])('raises typed %s errors with card numbers', (code, cardNumber, input) => {
        try {
            splitVcards(input);
            throw new Error('expected splitVcards to fail');
        } catch (error) {
            expect(error).toBeInstanceOf(VcardParseError);
            expect(error).toMatchObject({ code, cardNumber });
        }
    });

    it('caps the encoded file size', () => {
        expect(() => splitVcards('x'.repeat(MAX_VCARD_BYTES + 1))).toThrow(expect.objectContaining({
            code: 'FILE_TOO_LARGE',
            cardNumber: null,
        }));
    });

    it('accepts each per-card cap at its exact boundary', () => {
        expect(splitVcards(card(Array(MAX_VCARD_PROPERTIES).fill('X:A')))[0]).toHaveLength(500);
        expect(splitVcards(card(['FN:A']).repeat(MAX_VCARD_CARDS))).toHaveLength(1_000);
        const longest = `NOTE:${'a'.repeat(MAX_VCARD_LINE_BYTES - 5)}`;
        expect(splitVcards(card([longest]))[0][0]).toHaveLength(MAX_VCARD_LINE_BYTES);
    });
});
