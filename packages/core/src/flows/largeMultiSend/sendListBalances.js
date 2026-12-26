// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { balancesFromSdk } from '../../decoder/balanceAdapter.js';

function normalizedTick(value) {
    return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function knownDivisibility(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const divisibility = Number(value);
    return Number.isInteger(divisibility) && divisibility >= 0 && divisibility <= 18
        ? divisibility
        : null;
}

function aboveZero(value) {
    return typeof value === 'string'
        && /^\d+(?:\.\d+)?$/.test(value)
        && /[1-9]/.test(value);
}

function emptyAnswer() {
    return {
        nativeTick: '',
        balances: {},
        divisibilityByTick: {},
        tokenOptions: [],
        unavailable: [],
    };
}

export function sendListBalances(sdkBalances) {
    if (!sdkBalances || typeof sdkBalances !== 'object' || Array.isArray(sdkBalances)) {
        return emptyAnswer();
    }

    const native = sdkBalances.native;
    const nativeTick = normalizedTick(
        native && typeof native === 'object' && !Array.isArray(native) ? native.tick : '',
    );
    const unavailable = new Set(
        Array.isArray(sdkBalances.unavailable) ? sdkBalances.unavailable : [],
    );
    const entries = [];

    if (!unavailable.has('native')
        && native
        && typeof native === 'object'
        && !Array.isArray(native)
        && nativeTick) {
        entries.push({ source: native, tick: nativeTick, isCoin: true });
    }

    if (!unavailable.has('tokens') && Array.isArray(sdkBalances.tokens)) {
        for (const token of sdkBalances.tokens) {
            if (!token || typeof token !== 'object' || Array.isArray(token)) continue;
            const tick = normalizedTick(token.tick);
            if (tick) entries.push({ source: token, tick, isCoin: false });
        }
    }

    const balanceRows = new Map();
    for (const row of balancesFromSdk(sdkBalances)) {
        const tick = normalizedTick(row.tick);
        if (tick && !balanceRows.has(tick)) balanceRows.set(tick, row);
    }

    const answer = emptyAnswer();
    answer.nativeTick = nativeTick;
    answer.unavailable = [...unavailable].filter((name) => name === 'native' || name === 'tokens');
    const seen = new Set();
    for (const entry of entries) {
        if (seen.has(entry.tick)) continue;
        seen.add(entry.tick);

        const balanceRow = balanceRows.get(entry.tick);
        const balance = balanceRow && !balanceRow.unknown ? balanceRow.amount : null;
        const divisibility = knownDivisibility(entry.source.divisibility);

        if (balance !== null) answer.balances[entry.tick] = balance;
        if (divisibility !== null) answer.divisibilityByTick[entry.tick] = divisibility;
        if (balance !== null && divisibility !== null && aboveZero(balance)) {
            const name = typeof entry.source.displayName === 'string'
                ? entry.source.displayName.trim()
                : '';
            answer.tokenOptions.push({
                tick: entry.tick,
                displayName: name || entry.tick,
                divisibility,
                balance,
                isCoin: entry.isCoin,
            });
        }
    }

    return answer;
}
