// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import {
    decodeVcardBytes,
    imageHeaderSize,
} from '../../../../../packages/core/src/shared/utils/vcard/vcardBytes.js';

const bytes = (...values) => new Uint8Array(values.flat());
const ascii = (value) => Array.from(Buffer.from(value, 'ascii'));
const dimensions = { width: 320, height: 240 };

describe('decodeVcardBytes', () => {
    it.each([
        ['UTF-8', bytes(0xef, 0xbb, 0xbf, ...Buffer.from('René'))],
        ['UTF-16LE', bytes(0xff, 0xfe, 0x52, 0x00, 0x65, 0x00, 0x6e, 0x00, 0xe9, 0x00)],
        ['UTF-16BE', bytes(0xfe, 0xff, 0x00, 0x52, 0x00, 0x65, 0x00, 0x6e, 0x00, 0xe9)],
    ])('decodes and removes a %s BOM', (_encoding, input) => {
        expect(decodeVcardBytes(input)).toBe('René');
    });

    it('decodes BOM-less UTF-8 strictly', () => {
        expect(decodeVcardBytes(new TextEncoder().encode('Zoë'))).toBe('Zoë');
    });

    it('falls back to windows-1252', () => {
        expect(decodeVcardBytes(bytes(0x52, 0x65, 0x6e, 0xe9))).toBe('René');
    });
});

describe('imageHeaderSize', () => {
    it.each([
        ['PNG', bytes(0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
            ...ascii('IHDR'), 0, 0, 1, 0x40, 0, 0, 0, 0xf0)],
        ['GIF', bytes(...ascii('GIF89a'), 0x40, 1, 0xf0, 0)],
        ['JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0,
            0xff, 0xc2, 0, 7, 8, 0, 0xf0, 1, 0x40)],
        ['WebP VP8', bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8 '), 10, 0, 0, 0,
            0, 0, 0, 0x9d, 1, 0x2a, 0x40, 1, 0xf0, 0)],
        ['WebP VP8L', bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8L'), 5, 0, 0, 0,
            0x2f, 0x3f, 0xc1, 0x3b, 0)],
        ['WebP VP8X', bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8X'), 10, 0, 0, 0,
            0, 0, 0, 0, 0x3f, 1, 0, 0xef, 0, 0)],
    ])('reads %s dimensions', (_format, input) => {
        expect(imageHeaderSize(input)).toEqual(dimensions);
    });

    it.each([
        bytes(0x89, ...ascii('PNG')),
        bytes(...ascii('GIF89a'), 0x40),
        bytes(0xff, 0xd8, 0xff, 0xc2, 0, 7, 8, 0),
        bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8X')),
    ])('returns null for a truncated header', (input) => {
        expect(imageHeaderSize(input)).toBeNull();
    });
});
