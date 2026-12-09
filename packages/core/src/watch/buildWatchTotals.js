// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { resolveWatchSettings } from '../schemas/settings.js';
import { fiatValue, formatFiat, sumFiatValue } from '../shared/components/BalanceList.jsx';
import { normalizeDisplayCurrency } from '../shared/utils/displayCurrency.js';
import { percentChangeDisplay } from '../shared/utils/percentFormat.js';

const NETWORKS = new Set(['mainnet', 'testnet', 'regtest']);
const MAX_WALLET_NAME_UNITS = 40;

function valueFor(values, key) {
    if (values instanceof Map) return values.get(key);
    return values?.[key];
}

function totalChange(rows, nativePriceMap) {
    let currentTotal = 0;
    let previousTotal = 0;
    let hasChange = false;

    for (const row of rows || []) {
        const fiat = fiatValue(row?.quantity, row?.divisibility, row?.fiatRate);
        if (fiat === null) continue;
        const current = Number(fiat);
        if (!Number.isFinite(current)) continue;

        currentTotal += current;
        const value = row?.kind === 'native'
            ? valueFor(nativePriceMap, row?.chainId)?.change24hPct
            : row?.change24hPct;
        if (typeof value === 'number' && Number.isFinite(value) && value > -100) {
            hasChange = true;
            previousTotal += current / (1 + value / 100);
        } else {
            previousTotal += current;
        }
    }

    if (!hasChange || previousTotal <= 0) return null;
    const change = percentChangeDisplay(((currentTotal - previousTotal) / previousTotal) * 100);
    return change?.text.length <= 16 ? change : null;
}

export function watchNetwork(settings) {
    const kind = NETWORKS.has(settings?.activeNetwork) ? settings.activeNetwork : 'mainnet';
    return { kind, isTest: kind !== 'mainnet' };
}

export function watchWalletName(name) {
    if (typeof name !== 'string') return undefined;

    const trimmed = name.trim();
    if (!trimmed) return undefined;

    let result = trimmed.slice(0, MAX_WALLET_NAME_UNITS);
    const lastUnit = result.charCodeAt(result.length - 1);
    if (lastUnit >= 0xD800 && lastUnit <= 0xDBFF) result = result.slice(0, -1);
    return result;
}

export function buildWatchTotals(rows, {
    settings = {},
    session = 'locked',
    walletName = '',
    accountId,
    activeAccountId,
    nativePriceMap,
} = {}) {
    const effectiveSettings = normalizeDisplayCurrency(settings).settings || {};
    const network = watchNetwork(effectiveSettings);
    const fiatCode = effectiveSettings.fiatCurrency || 'USD';
    const activeName = typeof accountId === 'string' && accountId
        && accountId === activeAccountId ? watchWalletName(walletName) : undefined;
    const change = network.isTest ? null : totalChange(rows, nativePriceMap);

    return {
        session: session === 'unlocked' ? 'unlocked' : 'locked',
        network,
        fiatCode,
        unitDefault: network.isTest ? 'units' : resolveWatchSettings(effectiveSettings).startIn,
        walletName: activeName || '',
        totals: {
            fiatText: network.isTest ? '' : formatFiat(sumFiatValue(rows).total, fiatCode),
            unitsText: 'Balances',
            ...(change ? {
                changeText: change.text,
                up: change.direction !== 'negative',
            } : {}),
        },
    };
}
