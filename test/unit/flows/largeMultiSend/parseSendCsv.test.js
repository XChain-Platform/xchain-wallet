// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import {
    mergeDuplicates,
    parseSendCsv,
    SEND_CSV_INVALID_CODES,
} from '../../../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';

const ADDRESS_A = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const ADDRESS_B = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const REGTEST_ADDRESS = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';
const CHAIN = { coin: 'bitcoin', network: 'mainnet' };
const OPTIONS = {
    chain: CHAIN,
    defaultTick: 'xch',
    divisibilityByTick: { XCH: 2, ALT: 4 },
};
const encodeMainnetAddress = base58check(sha256);

function generatedAddress(index) {
    const payload = new Uint8Array(21);
    for (let byte = 0; byte < 4; byte += 1) {
        payload[20 - byte] = (index >>> (byte * 8)) & 0xff;
    }
    return encodeMainnetAddress.encode(payload);
}

function generatedCsv(rowCount) {
    return Array.from({ length: rowCount }, (_, index) => (
        `${generatedAddress(index)},XCH,${index % 100}.01`
    )).join('\n');
}

function minimumCpuUsage(input, parse) {
    const results = [parse(input)];
    let minimum = Number.POSITIVE_INFINITY;
    for (let attempt = 0; attempt < 7; attempt += 1) {
        const started = process.cpuUsage();
        const result = parse(input);
        const elapsed = process.cpuUsage(started);
        results.push(result);
        minimum = Math.min(minimum, elapsed.user + elapsed.system);
    }
    return { minimum, results };
}

function expectParseScaling(buildInput, parse) {
    const smallInput = buildInput(4_250);
    const largeInput = buildInput(17_000);
    const small = minimumCpuUsage(smallInput, parse);
    const large = minimumCpuUsage(largeInput, parse);
    for (const result of small.results) {
        expect(result.invalid).toEqual([]);
        expect(result.rows).toHaveLength(4_250);
    }
    for (const result of large.results) {
        expect(result.invalid).toEqual([]);
        expect(result.rows).toHaveLength(17_000);
    }
    expect(large.minimum / Math.max(small.minimum, 1)).toBeLessThan(10);
}

describe('parseSendCsv', () => {
    it('exports the complete frozen invalid-code list', () => {
        expect(Object.values(SEND_CSV_INVALID_CODES)).toEqual([
            'COLUMN_COUNT',
            'TOKEN_REQUIRED',
            'ADDRESS_WRONG_NETWORK',
            'ADDRESS_INVALID',
            'AMOUNT_REQUIRED',
            'AMOUNT_SHAPE',
            'AMOUNT_ZERO',
            'DIVISIBILITY_UNKNOWN',
            'AMOUNT_PRECISION',
        ]);
        expect(Object.isFrozen(SEND_CSV_INVALID_CODES)).toBe(true);
    });

    it('parses address,amount rows with the default token', () => {
        const parsed = parseSendCsv(`${ADDRESS_A},1.25\n${ADDRESS_B},2`, OPTIONS);

        expect(parsed).toEqual({
            rows: [
                { line: 1, address: ADDRESS_A, tick: 'XCH', amount: '1.25' },
                { line: 2, address: ADDRESS_B, tick: 'XCH', amount: '2' },
            ],
            invalid: [],
            duplicates: [],
            totals: { XCH: '3.25' },
        });
    });

    it('parses address,tick,amount rows and totals each token exactly', () => {
        const parsed = parseSendCsv([
            `${ADDRESS_A},xch,9007199254740993.01`,
            `${ADDRESS_B},ALT,0.0009`,
            `${ADDRESS_A},alt,0.0001`,
        ].join('\n'), OPTIONS);

        expect(parsed.invalid).toEqual([]);
        expect(parsed.rows.map(({ tick, amount }) => ({ tick, amount }))).toEqual([
            { tick: 'XCH', amount: '9007199254740993.01' },
            { tick: 'ALT', amount: '0.0009' },
            { tick: 'ALT', amount: '0.0001' },
        ]);
        expect(parsed.totals).toEqual({ XCH: '9007199254740993.01', ALT: '0.0010' });
    });

    it('handles a BOM, case-insensitive header, CRLF, quoted cells, blank lines, and trailing commas', () => {
        const text = `\uFEFF"AdDrEsS","tick","amount",\r\n\r\n`
            + `"${ADDRESS_A}","xch","1.20",\r\n`
            + `"${ADDRESS_B}","ALT","2.0000",,,\r\n`;

        expect(parseSendCsv(text, OPTIONS)).toEqual({
            rows: [
                { line: 3, address: ADDRESS_A, tick: 'XCH', amount: '1.20' },
                { line: 4, address: ADDRESS_B, tick: 'ALT', amount: '2.0000' },
            ],
            invalid: [],
            duplicates: [],
            totals: { XCH: '1.20', ALT: '2.0000' },
        });
    });

    it('skips separator-only rows while preserving their physical line numbers', () => {
        const parsed = parseSendCsv([
            `${ADDRESS_A},1`,
            ',',
            '  ,  ',
            ',,',
            '  ,  ,  ',
            `${ADDRESS_B},2`,
        ].join('\n'), OPTIONS);

        expect(parsed.invalid).toEqual([]);
        expect(parsed.rows).toEqual([
            { line: 1, address: ADDRESS_A, tick: 'XCH', amount: '1' },
            { line: 6, address: ADDRESS_B, tick: 'XCH', amount: '2' },
        ]);
    });

    it('reports wrong-network addresses and over-precise amounts by physical line', () => {
        const parsed = parseSendCsv([
            'address,tick,amount',
            `${REGTEST_ADDRESS},XCH,1`,
            `${ADDRESS_A},XCH,1.001`,
            `${ADDRESS_B},ALT,1.0000`,
        ].join('\n'), OPTIONS);

        expect(parsed.rows).toEqual([
            { line: 4, address: ADDRESS_B, tick: 'ALT', amount: '1.0000' },
        ]);
        expect(parsed.invalid).toEqual([
            {
                line: 2,
                code: 'ADDRESS_WRONG_NETWORK',
                values: {},
                reason: 'Address is for a different network.',
            },
            {
                line: 3,
                code: 'AMOUNT_PRECISION',
                values: { tick: 'XCH', divisibility: 2 },
                reason: 'XCH supports at most 2 decimal places.',
            },
        ]);
        expect(parsed.totals).toEqual({ ALT: '1.0000' });
    });

    it('counts the header and identifies an empty amount on line 3', () => {
        const parsed = parseSendCsv([
            'address,tick,amount',
            `${ADDRESS_A},XCH,1`,
            `${ADDRESS_B},XCH,`,
        ].join('\n'), OPTIONS);

        expect(parsed.invalid).toEqual([{
            line: 3,
            code: 'AMOUNT_REQUIRED',
            values: {},
            reason: 'Amount is required.',
        }]);
    });

    it('codes an invalid column count with the number of values found', () => {
        expect(parseSendCsv(ADDRESS_A, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'COLUMN_COUNT',
            values: { found: 1 },
            reason: 'Expected address,amount or address,tick,amount; found 1 values.',
        }]);
    });

    it('codes a missing token without changing its reason', () => {
        expect(parseSendCsv(`${ADDRESS_A},1`, { ...OPTIONS, defaultTick: '' }).invalid).toEqual([{
            line: 1,
            code: 'TOKEN_REQUIRED',
            values: {},
            reason: 'Token is required.',
        }]);
    });

    it('codes a wrong-network address without changing its reason', () => {
        expect(parseSendCsv(`${REGTEST_ADDRESS},XCH,1`, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'ADDRESS_WRONG_NETWORK',
            values: {},
            reason: 'Address is for a different network.',
        }]);
    });

    it('codes an invalid address without changing its reason', () => {
        expect(parseSendCsv('not-an-address,XCH,1', OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'ADDRESS_INVALID',
            values: {},
            reason: 'Address is invalid.',
        }]);
    });

    it('codes a malformed amount without changing its reason', () => {
        expect(parseSendCsv(`${ADDRESS_A},XCH,-1`, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'AMOUNT_SHAPE',
            values: {},
            reason: 'Amount must be a positive decimal.',
        }]);
    });

    it('codes a zero amount without changing its reason', () => {
        expect(parseSendCsv(`${ADDRESS_A},XCH,0`, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'AMOUNT_ZERO',
            values: {},
            reason: 'Amount must be greater than zero.',
        }]);
    });

    it('codes unknown divisibility with its token', () => {
        expect(parseSendCsv(`${ADDRESS_A},NOPE,1`, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'DIVISIBILITY_UNKNOWN',
            values: { tick: 'NOPE' },
            reason: 'No divisibility is available for NOPE.',
        }]);
    });

    it('codes excessive precision with its token and divisibility', () => {
        expect(parseSendCsv(`${ADDRESS_A},XCH,1.001`, OPTIONS).invalid).toEqual([{
            line: 1,
            code: 'AMOUNT_PRECISION',
            values: { tick: 'XCH', divisibility: 2 },
            reason: 'XCH supports at most 2 decimal places.',
        }]);
    });

    it('reports malformed shapes, missing defaults, unavailable divisibility, and non-positive amounts', () => {
        const parsed = parseSendCsv([
            `${ADDRESS_A}`,
            `${ADDRESS_A},1`,
            `${ADDRESS_A},NOPE,1`,
            `${ADDRESS_A},XCH,0`,
            `${ADDRESS_A},XCH,-1`,
        ].join('\n'), { ...OPTIONS, defaultTick: '' });

        expect(parsed.rows).toEqual([]);
        expect(parsed.invalid.map(({ line }) => line)).toEqual([1, 2, 3, 4, 5]);
        expect(parsed.invalid.map(({ reason }) => reason)).toEqual([
            'Expected address,amount or address,tick,amount; found 1 values.',
            'Token is required.',
            'No divisibility is available for NOPE.',
            'Amount must be greater than zero.',
            'Amount must be a positive decimal.',
        ]);
        expect(parsed.totals).toEqual({});
    });

    it('groups duplicates by canonical address and token, then merges into the first row', () => {
        const parsed = parseSendCsv([
            `${ADDRESS_A},XCH,1.20`,
            `${ADDRESS_B},XCH,3`,
            `${ADDRESS_A},xch,2.3`,
            `${ADDRESS_A},ALT,4`,
            `${ADDRESS_A},XCH,0.50`,
        ].join('\n'), OPTIONS);

        expect(parsed.duplicates).toEqual([
            { address: ADDRESS_A, tick: 'XCH', lines: [1, 3, 5] },
        ]);
        expect(parsed.totals).toEqual({ XCH: '7.00', ALT: '4' });

        const merged = mergeDuplicates(parsed);
        expect(merged.rows).toEqual([
            { line: 1, address: ADDRESS_A, tick: 'XCH', amount: '4.00' },
            { line: 2, address: ADDRESS_B, tick: 'XCH', amount: '3' },
            { line: 4, address: ADDRESS_A, tick: 'ALT', amount: '4' },
        ]);
        expect(merged.duplicates).toEqual([]);
        expect(merged.totals).toEqual({ XCH: '7.00', ALT: '4' });
        expect(parsed.rows).toHaveLength(5);
    });

    it('carries invalid code metadata through duplicate merging', () => {
        const parsed = parseSendCsv(`${ADDRESS_A},XCH,0`, OPTIONS);

        expect(mergeDuplicates(parsed).invalid).toEqual([{
            line: 1,
            code: 'AMOUNT_ZERO',
            values: {},
            reason: 'Amount must be greater than zero.',
        }]);
    });

    it('parses 17,000 generated rows with expected totals', () => {
        const parsed = parseSendCsv(generatedCsv(17_000), OPTIONS);

        expect(parsed.rows).toHaveLength(17_000);
        expect(parsed.invalid).toEqual([]);
        expect(parsed.duplicates).toEqual([]);
        expect(parsed.totals).toEqual({ XCH: '841670.00' });
    }, 20_000);

    it('scales generated rows from 4,250 to 17,000', () => {
        expectParseScaling(generatedCsv, (text) => parseSendCsv(text, OPTIONS));
    }, 20_000);
});
