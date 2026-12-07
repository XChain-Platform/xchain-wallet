// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const signatureAt = (bytes, signature, offset = 0) => signature.every(
    (value, index) => bytes[offset + index] === value,
);
const uint16be = (bytes, offset) => (bytes[offset] << 8) | bytes[offset + 1];
const uint16le = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const uint24le = (bytes, offset) => bytes[offset]
    | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
const uint32be = (bytes, offset) => ((bytes[offset] * 0x1000000)
    + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]);
const uint32le = (bytes, offset) => (bytes[offset] + (bytes[offset + 1] << 8)
    + (bytes[offset + 2] << 16) + (bytes[offset + 3] * 0x1000000));

function size(width, height) {
    return width > 0 && height > 0 ? { width, height } : null;
}

export function decodeVcardBytes(bytes) {
    if (signatureAt(bytes, [0xef, 0xbb, 0xbf])) {
        return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    if (signatureAt(bytes, [0xff, 0xfe])) {
        return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (signatureAt(bytes, [0xfe, 0xff])) {
        return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_error) {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

function jpegSize(bytes) {
    if (!signatureAt(bytes, [0xff, 0xd8])) return null;
    const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
        0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    let offset = 2;
    while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) return null;
        while (bytes[offset] === 0xff) offset += 1;
        const marker = bytes[offset];
        offset += 1;
        if (marker === 0xd9 || marker === 0xda || marker === undefined) return null;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
        if (offset + 2 > bytes.length) return null;
        const length = uint16be(bytes, offset);
        if (length < 2 || offset + length > bytes.length) return null;
        if (sof.has(marker)) {
            return length >= 7 ? size(uint16be(bytes, offset + 5), uint16be(bytes, offset + 3)) : null;
        }
        offset += length;
    }
    return null;
}

function webpSize(bytes) {
    if (bytes.length < 20
        || !signatureAt(bytes, [0x52, 0x49, 0x46, 0x46])
        || !signatureAt(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return null;
    const type = String.fromCharCode(...bytes.subarray(12, 16));
    const chunkSize = uint32le(bytes, 16);
    if (type === 'VP8 ' && chunkSize >= 10 && bytes.length >= 30
        && signatureAt(bytes, [0x9d, 0x01, 0x2a], 23)) {
        return size(uint16le(bytes, 26) & 0x3fff, uint16le(bytes, 28) & 0x3fff);
    }
    if (type === 'VP8L' && chunkSize >= 5 && bytes.length >= 25 && bytes[20] === 0x2f) {
        const width = 1 + bytes[21] + ((bytes[22] & 0x3f) << 8);
        const height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10);
        return size(width, height);
    }
    if (type === 'VP8X' && chunkSize >= 10 && bytes.length >= 30) {
        return size(1 + uint24le(bytes, 24), 1 + uint24le(bytes, 27));
    }
    return null;
}

export function imageHeaderSize(bytes) {
    if (!(bytes instanceof Uint8Array)) return null;
    if (bytes.length >= 24
        && signatureAt(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        && uint32be(bytes, 8) === 13
        && signatureAt(bytes, [0x49, 0x48, 0x44, 0x52], 12)) {
        return size(uint32be(bytes, 16), uint32be(bytes, 20));
    }
    if (bytes.length >= 10
        && (signatureAt(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61])
            || signatureAt(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))) {
        return size(uint16le(bytes, 6), uint16le(bytes, 8));
    }
    return jpegSize(bytes) ?? webpSize(bytes);
}
