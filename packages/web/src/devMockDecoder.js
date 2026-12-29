// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
export function encodeDevMockRawData(rawData) {
    if (rawData == null) return null;
    if (Array.isArray(rawData)) return rawData.map((byte) => Number(byte) & 0xff);
    if (ArrayBuffer.isView(rawData)) {
        return Array.from(new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength));
    }
    if (rawData instanceof ArrayBuffer) return Array.from(new Uint8Array(rawData));
    const text = String(rawData);
    return Array.from({ length: text.length }, (_, index) => text.charCodeAt(index) & 0xff);
}

function mockRawDataMatches(pushes, rawData, compressed) {
    if (rawData === undefined) return true;
    if (rawData === null) return pushes.length === 1;
    if (compressed === true || pushes.length !== 2) return false;
    const carried = encodeDevMockRawData(pushes[1]);
    const expected = encodeDevMockRawData(rawData);
    return carried.length === expected.length
        && carried.every((byte, index) => byte === expected[index]);
}

let actionReader = null;

/**
 * Load the SDK's own action reader, so the confirm page reads a mock action
 * the way it reads a real one. Loaded on demand: a static import would keep
 * this CommonJS code in the production bundle, where the mock is compiled out.
 */
export async function loadDevMockActionReader() {
    if (actionReader) return;
    const [parser, describer] = await Promise.all([
        import('xchain-sdk/src/decoder/parse.js'),
        import('xchain-sdk/src/decoder/describe.js'),
    ]);
    actionReader = { parse: parser.default.parse, describe: describer.default.describe };
}

function loadedReader() {
    if (!actionReader) throw new Error('Dev SDK stub: the action reader is not loaded yet');
    return actionReader;
}

export function createDevMockDecoder(decodeMockPsbt) {
    const decode = (psbtHex) => {
        const decoded = decodeMockPsbt(psbtHex);
        return decoded?.actionString
            ? {
                ok: true,
                actionString: decoded.actionString,
                pushes: [decoded.actionString, ...(decoded.rawData == null ? [] : [decoded.rawData])],
            }
            : { ok: false, reason: 'decode-failed' };
    };
    return {
        decodeActionFromPsbt: decode,
        decodeActionStringFromPsbt: decode,
        rawDataMatches: mockRawDataMatches,
        parse: (input, opts) => loadedReader().parse(input, opts),
        describe: (parsed, ctx) => loadedReader().describe(parsed, ctx),
    };
}
