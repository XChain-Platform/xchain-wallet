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
import { linkHandoffModel } from '../../../packages/web/src/routes/linkHandoffModel.js';

const GET_HREF = 'https://xchain.io/wallet/download/';

function modelFor(payload) {
    return linkHandoffModel(`?uri=${encodeURIComponent(payload)}`);
}

describe('linkHandoffModel', () => {
    it.each([
        ['xchain:BTC/send?to=bc1qexample&amount=1', 'send'],
        ['xchain:BTC/receive?amount=2', 'receive'],
        ['xchain:BTC/execute?data=00', 'execute'],
        ['xchain:request?v=1&req=example', 'request'],
    ])('builds the hand-off model for %s', (payload, action) => {
        expect(modelFor(payload)).toEqual({
            payload,
            shownPayload: payload,
            action,
            appHref: payload,
            webHref: `/?uri=${encodeURIComponent(payload)}`,
            getHref: GET_HREF,
        });
    });

    it('accepts an upper-case XCHAIN scheme', () => {
        expect(modelFor('XCHAIN:BTC/SEND?amount=1')?.action).toBe('send');
    });

    it('preserves reserved characters and spaces through webHref', () => {
        const payload = 'xchain:BTC/send?memo=one & two#+plus';
        const model = modelFor(payload);

        expect(model.payload).toBe(payload);
        expect(decodeURIComponent(model.webHref.slice('/?uri='.length))).toBe(payload);
    });

    it.each([
        ['a right-to-left override', '\u202E', '[U+202E]'],
        ['a right-to-left mark', '\u200F', '[U+200F]'],
        ['an Arabic letter mark', '\u061C', '[U+061C]'],
        ['an isolate pair', '\u2067\u2069', '[U+2067][U+2069]'],
        ['a zero-width space', '\u200B', '[U+200B]'],
        ['a word joiner', '\u2060', '[U+2060]'],
        ['a byte-order mark', '\uFEFF', '[U+FEFF]'],
        ['a soft hyphen', '\u00AD', '[U+00AD]'],
        ['a tag character', '\u{E0061}', '[U+E0061]'],
        ['a blank glyph', '\u3164\u2800', '[U+3164][U+2800]'],
        ['a line break', '\r\n', '[U+000D][U+000A]'],
        ['a line separator', '\u2028', '[U+2028]'],
        ['control characters', '\u0000\u0085', '[U+0000][U+0085]'],
        ['a no-break space', '\u00A0', '[U+00A0]'],
        ['a run of spaces', '  ', '[U+0020][U+0020]'],
    ])('spells out %s and leaves the links untouched', (_name, hidden, spelled) => {
        const link = (inside) => `xchain:BTC/send?to=bc1q${inside}example&amount=1${inside}0`;
        const model = modelFor(link(hidden));

        expect(model.shownPayload).toBe(link(spelled));
        expect(model.appHref).toBe(link(hidden));
        expect(decodeURIComponent(model.webHref.slice('/?uri='.length))).toBe(link(hidden));
    });

    it('keeps a hidden character that is still percent-encoded readable as its code', () => {
        const once = 'xchain:BTC/send?to=bc1q%E2%80%AEexample&amount=1%0A0';
        const twice = once.replaceAll('%', '%25');

        expect(modelFor(once).shownPayload).toBe(once);
        expect(modelFor(twice).shownPayload).toBe(twice);
    });

    it.each([
        ['bitcoin:BTC/send?amount=1'],
        ['https://xchain.io/'],
        ['javascript:alert(1)'],
        [''],
    ])('rejects the unsupported payload %j', (payload) => {
        expect(modelFor(payload)).toBeNull();
    });

    it('returns null when uri is missing', () => {
        expect(linkHandoffModel('?other=value')).toBeNull();
    });

    it('returns null for a non-string argument', () => {
        expect(linkHandoffModel(null)).toBeNull();
    });

    it('classifies an unknown verb as other', () => {
        expect(modelFor('xchain:BTC/swap?amount=1')?.action).toBe('other');
    });
});
