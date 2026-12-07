// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export const RECORDED_PRICE_READ_TIME = Date.parse('2026-12-01T12:00:00Z');

const bodies = Object.freeze({
    '/BTC/api/price_snapshots/FINALIZED/status': Object.freeze({
        data: Object.freeze([
            Object.freeze({
                coin_pair: 'BTC/USD',
                price: '90000.00000000',
                block_timestamp: 1796126340,
                status: 'FINALIZED',
            }),
        ]),
        total: 1,
    }),
    '/BTC/api/market/XCHAIN/BTC': Object.freeze({
        data: Object.freeze([
            Object.freeze({
                id: 1,
                tick1: 'XCHAIN',
                tick2: 'BTC',
                tick1_price: '0.00000100',
                tick2_price: '1000000',
                tick1_24hr_change: '2.5',
                last_updated: 1796126340,
            }),
        ]),
    }),
});

export function createRecordedExplorerPriceFetch() {
    const calls = [];
    const fetch = async (input) => {
        const url = new URL(typeof input === 'string' ? input : input.url);
        calls.push(url.href);
        const body = bodies[url.pathname];
        if (!body) throw new Error(`No recorded Explorer response for ${url.pathname}`);
        return { ok: true, status: 200, json: async () => body };
    };
    return { fetch, calls };
}
