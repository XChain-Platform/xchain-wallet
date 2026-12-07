// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sumDecimalStrings } from '../../shared/utils/amountFormat.js';

export const CONFIRM_EDGE_COUNT = 3;

function copiedRecipient(row) {
    return {
        line: row.line,
        address: row.address,
        tick: row.tick,
        amount: row.amount,
    };
}

function nonNegativeSafeInteger(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function jobConfirmSummary({ rows, from, estimate = null } = {}) {
    if (!Array.isArray(rows)) {
        throw new TypeError('jobConfirmSummary: rows must be an array');
    }

    const amountsByTick = new Map();
    const recipients = new Set();
    for (const row of rows) {
        recipients.add(row.address);
        if (!amountsByTick.has(row.tick)) amountsByTick.set(row.tick, []);
        amountsByTick.get(row.tick).push(row.amount);
    }

    const firstLength = Math.min(CONFIRM_EDGE_COUNT, rows.length);
    const lastStart = Math.max(firstLength, rows.length - CONFIRM_EDGE_COUNT);
    const firstRecipients = rows.slice(0, firstLength).map(copiedRecipient);
    const lastRecipients = rows.slice(lastStart).map(copiedRecipient);
    const estimated = estimate !== null && typeof estimate === 'object' ? estimate : {};

    return {
        from: typeof from === 'string' && from.trim() ? from.trim() : null,
        rowCount: rows.length,
        recipientCount: recipients.size,
        totals: Array.from(amountsByTick, ([tick, amounts]) => ({
            tick,
            total: sumDecimalStrings(amounts),
        })),
        transactionCount: nonNegativeSafeInteger(estimated.transactions),
        fee: nonNegativeSafeInteger(estimated.fee),
        firstRecipients,
        lastRecipients,
        hiddenCount: rows.length - firstRecipients.length - lastRecipients.length,
    };
}
