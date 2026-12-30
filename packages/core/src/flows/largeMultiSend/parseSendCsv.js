// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { classifyRecipients } from '../../airdrop/parseRecipients.js';
import { csvField, parseCsvRecords } from '../../shared/utils/csv.js';
import {
    amountEntryProblem,
    decimalToBaseUnits,
    sumDecimalStrings,
} from '../../shared/utils/amountFormat.js';

export const SEND_CSV_INVALID_CODES = Object.freeze({
    COLUMN_COUNT: 'COLUMN_COUNT',
    TOKEN_REQUIRED: 'TOKEN_REQUIRED',
    ADDRESS_WRONG_NETWORK: 'ADDRESS_WRONG_NETWORK',
    ADDRESS_INVALID: 'ADDRESS_INVALID',
    AMOUNT_REQUIRED: 'AMOUNT_REQUIRED',
    AMOUNT_SHAPE: 'AMOUNT_SHAPE',
    AMOUNT_ZERO: 'AMOUNT_ZERO',
    DIVISIBILITY_UNKNOWN: 'DIVISIBILITY_UNKNOWN',
    AMOUNT_PRECISION: 'AMOUNT_PRECISION',
});

function withoutTrailingEmptyCells(cells) {
    const trimmed = cells.map((cell) => cell.trim());
    while (trimmed.length > 0 && trimmed.at(-1) === '') trimmed.pop();
    return trimmed;
}

function divisibilityFor(divisibilityByTick, tick) {
    let raw;
    if (divisibilityByTick instanceof Map) {
        raw = divisibilityByTick.get(tick);
    } else if (typeof divisibilityByTick === 'function') {
        raw = divisibilityByTick(tick);
    } else if (divisibilityByTick && typeof divisibilityByTick === 'object') {
        raw = divisibilityByTick[tick];
        if (raw === undefined) raw = divisibilityByTick[tick.toLowerCase()];
    }
    if (raw === null || raw === undefined || raw === '') return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

function addressResult(address, chain, cache) {
    if (cache.has(address)) return cache.get(address);
    const classified = classifyRecipients([address], chain);
    const result = classified.valid.length === 1
        ? { address: classified.valid[0], code: null, reason: null }
        : {
            address,
            code: classified.wrongNetwork.length > 0
                ? SEND_CSV_INVALID_CODES.ADDRESS_WRONG_NETWORK
                : SEND_CSV_INVALID_CODES.ADDRESS_INVALID,
            reason: classified.wrongNetwork.length > 0
                ? 'Address is for a different network.'
                : 'Address is invalid.',
        };
    cache.set(address, result);
    return result;
}

function amountInvalid(amount, tick, divisibility) {
    const problem = amountEntryProblem(amount);
    if (problem === 'empty') {
        return {
            code: SEND_CSV_INVALID_CODES.AMOUNT_REQUIRED,
            values: {},
            reason: 'Amount is required.',
        };
    }
    if (problem === 'shape') {
        return {
            code: SEND_CSV_INVALID_CODES.AMOUNT_SHAPE,
            values: {},
            reason: 'Amount must be a positive decimal.',
        };
    }
    if (problem === 'zero') {
        return {
            code: SEND_CSV_INVALID_CODES.AMOUNT_ZERO,
            values: {},
            reason: 'Amount must be greater than zero.',
        };
    }
    if (divisibility === null) {
        return {
            code: SEND_CSV_INVALID_CODES.DIVISIBILITY_UNKNOWN,
            values: { tick },
            reason: `No divisibility is available for ${tick}.`,
        };
    }
    const fractionLength = amount.split('.')[1]?.length ?? 0;
    if (fractionLength > divisibility || decimalToBaseUnits(amount, divisibility) === null) {
        return {
            code: SEND_CSV_INVALID_CODES.AMOUNT_PRECISION,
            values: { tick, divisibility },
            reason: `${tick} supports at most ${divisibility} decimal place${divisibility === 1 ? '' : 's'}.`,
        };
    }
    return null;
}

function summarize(rows) {
    const amountsByTick = new Map();
    const duplicateGroups = new Map();
    for (const row of rows) {
        const amounts = amountsByTick.get(row.tick) || [];
        amounts.push(row.amount);
        amountsByTick.set(row.tick, amounts);

        const key = `${row.address}\u0000${row.tick}`;
        const group = duplicateGroups.get(key);
        if (group) group.lines.push(row.line);
        else duplicateGroups.set(key, { address: row.address, tick: row.tick, lines: [row.line] });
    }
    return {
        duplicates: [...duplicateGroups.values()].filter(({ lines }) => lines.length > 1),
        totals: Object.fromEntries(
            [...amountsByTick].map(([tick, amounts]) => [tick, sumDecimalStrings(amounts)]),
        ),
    };
}

/**
 * Write payments as the three-column CSV that the Large Send upload reads, one
 * line per payment, so a person listed twice stays listed twice.
 */
export function paymentsCsv(rows) {
    return rows.map(({ address, tick, amount }) => `${[address, tick, amount].map(csvField).join(',')}\n`).join('');
}

/**
 * Parse two-column and three-column send-list CSV records.
 *
 * @param {string} text
 * @param {object} options
 * @param {object|null} options.chain
 * @param {string} options.defaultTick
 * @param {object|Map<string, number>|((tick: string) => number)} options.divisibilityByTick
 * @returns {{ rows: Array<{ line: number, address: string, tick: string, amount: string }>,
 *   invalid: Array<{ line: number, code: string, values: object, reason: string }>,
 *   duplicates: Array<{ address: string, tick: string, lines: number[] }>,
 *   totals: Record<string, string> }}
 */
export function parseSendCsv(text, {
    chain = null,
    defaultTick = '',
    divisibilityByTick = {},
} = {}) {
    const input = String(text ?? '').replace(/^\uFEFF/, '');
    const records = parseCsvRecords(input);
    const rows = [];
    const invalid = [];
    const cache = new Map();
    const fallbackTick = String(defaultTick ?? '').trim().toUpperCase();
    let seenContent = false;

    for (const record of records) {
        const rawCells = record.cells.map((cell) => cell.trim());
        if (rawCells.every((cell) => cell === '')) continue;
        let cells = withoutTrailingEmptyCells(record.cells);
        // In a complete two-column record, or a three-column record whose
        // middle value is a known token, the final empty cell is the amount.
        // Extra empty columns after a filled amount remain harmless.
        if (rawCells.at(-1) === '' && (
            rawCells.length === 2
            || (rawCells.length === 3 && divisibilityFor(
                divisibilityByTick,
                String(rawCells[1]).toUpperCase(),
            ) !== null)
        )) {
            cells = rawCells;
        }
        if (cells.length === 0) continue;
        if (!seenContent) {
            seenContent = true;
            if (cells[0].toLowerCase() === 'address') continue;
        }
        if (cells.length !== 2 && cells.length !== 3) {
            invalid.push({
                line: record.line,
                code: SEND_CSV_INVALID_CODES.COLUMN_COUNT,
                values: { found: cells.length },
                reason: `Expected address,amount or address,tick,amount; found ${cells.length} values.`,
            });
            continue;
        }

        const address = cells[0];
        const tick = String(cells.length === 2 ? fallbackTick : cells[1]).trim().toUpperCase();
        const amount = String(cells.at(-1)).trim();
        if (!tick) {
            invalid.push({
                line: record.line,
                code: SEND_CSV_INVALID_CODES.TOKEN_REQUIRED,
                values: {},
                reason: 'Token is required.',
            });
            continue;
        }
        const checkedAddress = addressResult(address, chain, cache);
        if (checkedAddress.reason) {
            invalid.push({
                line: record.line,
                code: checkedAddress.code,
                values: {},
                reason: checkedAddress.reason,
            });
            continue;
        }
        const amountIssue = amountInvalid(
            amount,
            tick,
            divisibilityFor(divisibilityByTick, tick),
        );
        if (amountIssue) {
            invalid.push({ line: record.line, ...amountIssue });
            continue;
        }
        rows.push({ line: record.line, address: checkedAddress.address, tick, amount });
    }

    return { rows, invalid, ...summarize(rows) };
}

/**
 * Sum repeated address-and-token rows into their first occurrence.
 *
 * @param {ReturnType<typeof parseSendCsv>} parsed
 * @returns {ReturnType<typeof parseSendCsv>}
 */
export function mergeDuplicates(parsed) {
    const sourceRows = Array.isArray(parsed?.rows) ? parsed.rows : [];
    const merged = [];
    const byKey = new Map();
    for (const row of sourceRows) {
        const key = `${row.address}\u0000${row.tick}`;
        const index = byKey.get(key);
        if (index === undefined) {
            byKey.set(key, merged.length);
            merged.push({ ...row });
        } else {
            const first = merged[index];
            merged[index] = { ...first, amount: sumDecimalStrings([first.amount, row.amount]) };
        }
    }
    const summary = summarize(merged);
    return {
        ...parsed,
        rows: merged,
        invalid: Array.isArray(parsed?.invalid) ? [...parsed.invalid] : [],
        duplicates: summary.duplicates,
        totals: summary.totals,
    };
}
