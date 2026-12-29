// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    compareDecimalStrings,
    sumDecimalStrings,
} from '../../shared/utils/amountFormat.js';

export const SEND_LIST_PAGE_SIZE = 100;

function readableBalance(value) {
    return compareDecimalStrings(value, '0') === null ? '0' : String(value).trim();
}

export function reviewSendList(parsed, {
    balances = {},
    nativeTick = '',
    coinNeeded = null,
} = {}) {
    const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
    const invalid = Array.isArray(parsed?.invalid) ? parsed.invalid : [];
    const duplicates = Array.isArray(parsed?.duplicates) ? parsed.duplicates : [];
    const totals = parsed?.totals && typeof parsed.totals === 'object' ? parsed.totals : {};
    const lines = Object.keys(totals).map((tick) => {
        const total = String(totals[tick]);
        const balance = readableBalance(balances?.[tick]);
        return {
            tick,
            total,
            balance,
            over: compareDecimalStrings(total, balance) === 1,
        };
    });
    const feeLine = coinNeeded === null ? null : (() => {
        const balance = readableBalance(balances?.[nativeTick]);
        const required = sumDecimalStrings([coinNeeded, totals[nativeTick]]);
        return {
            tick: nativeTick,
            required,
            balance,
            over: compareDecimalStrings(required, balance) === 1,
        };
    })();
    const rowCount = rows.length;
    const invalidCount = invalid.length;

    return {
        rowCount,
        invalidCount,
        duplicateCount: duplicates.length,
        lines,
        feeLine,
        canContinue: rowCount > 0
            && invalidCount === 0
            && lines.every(({ over }) => !over)
            && (feeLine === null || !feeLine.over),
    };
}

export function sendListPage(rows, page, size = SEND_LIST_PAGE_SIZE) {
    const source = Array.isArray(rows) ? rows : [];
    const pageSize = Number.isSafeInteger(size) && size > 0 ? size : SEND_LIST_PAGE_SIZE;
    const pageCount = Math.max(1, Math.ceil(source.length / pageSize));
    const requestedPage = Number.isFinite(Number(page)) ? Math.trunc(Number(page)) : 1;
    const currentPage = Math.min(pageCount, Math.max(1, requestedPage));
    const start = (currentPage - 1) * pageSize;

    return {
        rows: source.slice(start, start + pageSize),
        page: currentPage,
        pageCount,
    };
}
