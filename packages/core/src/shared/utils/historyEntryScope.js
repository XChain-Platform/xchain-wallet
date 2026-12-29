// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// How the History route is scoped when a reader arrives from an asset page
// (TokenDetail or ManageToken, in the web app and the extension popup).
//
// Match a token scope only against protocol asset fields. Ignore matching text
// in amounts, addresses, memos and descriptions.

const COMMON_ASSET_KEYS = [
    'tick', 'TICK', 'asset', 'ASSET', 'token', 'TOKEN', 'ticker', 'TICKER',
];
const MARKET_ASSET_KEYS = [
    ...COMMON_ASSET_KEYS,
    'give_tick', 'GIVE_TICK', 'get_tick', 'GET_TICK',
    'give_asset', 'GIVE_ASSET', 'get_asset', 'GET_ASSET',
    'give_coin', 'GIVE_COIN', 'get_coin', 'GET_COIN',
];
const DIVIDEND_ASSET_KEYS = [
    ...COMMON_ASSET_KEYS,
    'dividend_tick', 'DIVIDEND_TICK', 'dividend_asset', 'DIVIDEND_ASSET',
];
const CALLBACK_ASSET_KEYS = [
    ...COMMON_ASSET_KEYS,
    'callback_tick', 'CALLBACK_TICK', 'callback_asset', 'CALLBACK_ASSET',
];
const LINK_ASSET_KEYS = [
    ...COMMON_ASSET_KEYS,
    'coin1', 'COIN1', 'coin2', 'COIN2',
];
const BRIDGE_ASSET_KEYS = [
    ...COMMON_ASSET_KEYS,
    'forward_asset', 'FORWARD_ASSET', 'backward_asset', 'BACKWARD_ASSET',
];
const ASSET_CONTAINER_KEYS = [
    'sends', 'SENDS', 'legs', 'LEGS', 'outputs', 'OUTPUTS',
    'destroys', 'DESTROYS', 'airdrops', 'AIRDROPS',
    'balances', 'BALANCES', 'ownerships', 'OWNERSHIPS',
    'orders', 'ORDERS', 'swaps', 'SWAPS', 'dispensers', 'DISPENSERS',
];
const NESTED_ASSET_KEYS = new Set([
    ...MARKET_ASSET_KEYS, ...DIVIDEND_ASSET_KEYS, ...CALLBACK_ASSET_KEYS, ...BRIDGE_ASSET_KEYS,
]);

function exactAsset(value, want) {
    if (value == null || typeof value === 'object') return false;
    return String(value).trim().toUpperCase() === want;
}

function assetKeysForAction(action) {
    if (/^(ORDER|SWAP|DISPENSER|DISPENSE)/.test(action)) return MARKET_ASSET_KEYS;
    if (action === 'DIVIDEND') return DIVIDEND_ASSET_KEYS;
    if (action === 'CALLBACK') return CALLBACK_ASSET_KEYS;
    if (action === 'LINK') return LINK_ASSET_KEYS;
    if (action === 'XBRIDGE' || action === 'BRIDGE_MOVE') return BRIDGE_ASSET_KEYS;
    return COMMON_ASSET_KEYS;
}

function containerNamesAsset(value, want, allowScalar = false) {
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text.startsWith('[') && !text.startsWith('{')) return allowScalar && exactAsset(text, want);
        try {
            return containerNamesAsset(JSON.parse(text), want);
        } catch {
            return false;
        }
    }
    if (Array.isArray(value)) return value.some((item) => containerNamesAsset(item, want, true));
    if (!value || typeof value !== 'object') return allowScalar && exactAsset(value, want);
    for (const [key, item] of Object.entries(value)) {
        if (exactAsset(key, want)) return true;
        if (NESTED_ASSET_KEYS.has(key) && exactAsset(item, want)) return true;
        if (ASSET_CONTAINER_KEYS.includes(key) && containerNamesAsset(item, want)) return true;
    }
    return false;
}

/**
 * Tell whether one decoded history entry names an asset in a protocol asset
 * field. Values compare case-insensitively and exactly.
 *
 * @param {any} entry
 * @param {string} tick
 * @returns {boolean}
 */
export function historyEntryMatchesAsset(entry, tick) {
    const want = String(tick || '').trim().toUpperCase();
    if (!want || !entry) return false;
    const action = String(entry.action || '').trim().toUpperCase();
    const raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
    const detail = raw.details && typeof raw.details === 'object' ? raw.details : null;
    const records = detail ? [raw, detail] : [raw];
    const keys = assetKeysForAction(action);
    for (const record of records) {
        if (keys.some((key) => exactAsset(record[key], want))) return true;
        if (ASSET_CONTAINER_KEYS.some((key) => containerNamesAsset(record[key], want))) return true;
    }
    return false;
}

/**
 * @param {{ chainId?: string, tick?: string, kind?: string } | null | undefined} asset
 * @returns {{ chainCoin: string, searchQuery: string }}
 */
export function historyScopeForAsset(asset) {
    const chainId = String(asset?.chainId || '');
    const chainCoin = chainId.split('-')[0] || '';
    const tick = String(asset?.tick || '').trim();
    const native = String(asset?.kind || '') === 'native';
    return { chainCoin, searchQuery: native ? '' : tick };
}
