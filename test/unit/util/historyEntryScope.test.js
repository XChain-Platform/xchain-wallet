// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Exercise asset-page History scoping against exact action asset fields.

import { describe, it, expect } from 'vitest';
import {
    historyEntryMatchesAsset,
    historyScopeForAsset,
} from '../../../packages/core/src/shared/utils/historyEntryScope.js';

const DOGE = 'dogecoin-testnet';

function entry(over) {
    return {
        key: `${over.chainId || DOGE}:${over.actionIndex}`,
        chainId: over.chainId || DOGE,
        address: 'nmUN3SanVb323ZECB4fVWtrrWoCmxgmVoL',
        actionIndex: String(over.actionIndex),
        action: over.action || 'SEND',
        blockIndex: 1,
        timestamp: over.timestamp || 1789823111,
        txHash: over.txHash || 'ab'.repeat(32),
        source: 'nmUN3SanVb323ZECB4fVWtrrWoCmxgmVoL',
        raw: over.raw || {},
        link: null,
    };
}

describe('historyScopeForAsset', () => {
    it('scopes a token to its chain and seeds the search with its tick', () => {
        expect(historyScopeForAsset({ chainId: DOGE, tick: 'P00P', kind: 'token' }))
            .toEqual({ chainCoin: 'dogecoin', searchQuery: 'P00P' });
    });

    it('scopes a subtoken the same way', () => {
        expect(historyScopeForAsset({ chainId: 'bitcoin-mainnet', tick: 'FUFU.ART', kind: 'subtoken' }))
            .toEqual({ chainCoin: 'bitcoin', searchQuery: 'FUFU.ART' });
    });

    it('scopes a native coin to its chain only, so plain transfers stay visible', () => {
        expect(historyScopeForAsset({ chainId: 'bitcoin-mainnet', tick: 'BTC', kind: 'native' }))
            .toEqual({ chainCoin: 'bitcoin', searchQuery: '' });
    });

    it('treats a ref with no kind as a token (ManageToken passes chainId and tick only)', () => {
        expect(historyScopeForAsset({ chainId: DOGE, tick: 'P00P' }))
            .toEqual({ chainCoin: 'dogecoin', searchQuery: 'P00P' });
    });

    it('is total over a missing ref', () => {
        expect(historyScopeForAsset(null)).toEqual({ chainCoin: '', searchQuery: '' });
        expect(historyScopeForAsset({})).toEqual({ chainCoin: '', searchQuery: '' });
    });

    it('keeps the token rows and drops the parent chain transfer when applied', () => {
        const rows = [
            entry({ actionIndex: 2058, action: 'ISSUE', raw: { tick: 'P00P' } }),
            entry({ actionIndex: 2059, action: 'SEND', raw: { tick: 'P00P', amount: '1' } }),
            // A plain DOGE transfer from two weeks earlier: no tick in its payload.
            entry({ actionIndex: 1, action: 'SEND', timestamp: 1788600000, raw: { amount: '5' } }),
        ];
        const scope = historyScopeForAsset({ chainId: DOGE, tick: 'P00P', kind: 'token' });
        const kept = rows.filter((row) => historyEntryMatchesAsset(row, scope.searchQuery));
        expect(kept.map((e) => e.actionIndex)).toEqual(['2058', '2059']);
    });

    it('keeps the plain transfer for the native coin page', () => {
        const rows = [
            entry({ actionIndex: 2059, action: 'SEND', raw: { tick: 'P00P', amount: '1' } }),
            entry({ actionIndex: 1, action: 'SEND', raw: { amount: '5' } }),
        ];
        const scope = historyScopeForAsset({ chainId: DOGE, tick: 'DOGE', kind: 'native' });
        const kept = scope.searchQuery
            ? rows.filter((row) => historyEntryMatchesAsset(row, scope.searchQuery))
            : rows;
        expect(kept).toHaveLength(2);
    });
});

describe('historyEntryMatchesAsset', () => {
    it('does not treat amounts, addresses, memos, descriptions or longer names as asset matches', () => {
        const rows = [
            entry({ actionIndex: 1, raw: { tick: 'GFL', amount: '420' } }),
            entry({ actionIndex: 2, raw: { tick: 'GFL', destination: 'addr420', memo: '420', description: '420' } }),
            entry({ actionIndex: 3, raw: { tick: '420.LONG', amount: '1' } }),
            entry({ actionIndex: 4, raw: { tick: '420', amount: '2' } }),
        ];
        expect(rows.filter((row) => historyEntryMatchesAsset(row, '420')).map((row) => row.actionIndex))
            .toEqual(['4']);
    });

    it.each([
        ['SEND', { tick: '420' }],
        ['SEND', { sends: [{ tick: 'GFL' }, { tick: '420' }] }],
        ['ISSUE', { asset: '420' }],
        ['MINT', { token: '420' }],
        ['DESTROY', { destroys: [{ tick: '420' }] }],
        ['AIRDROP', { airdrops: [{ tick: '420' }] }],
        ['DIVIDEND', { tick: 'HOLDER', dividend_tick: '420' }],
        ['ORDER', { give_tick: 'GFL', get_tick: '420' }],
        ['ORDER_MATCH', { give_asset: '420', get_asset: 'GFL' }],
        ['SWAP', { give_tick: 'GFL', get_tick: '420' }],
        ['DISPENSER', { give_tick: '420', get_coin: 'BTC' }],
        ['DISPENSE', { give_tick: 'GFL', get_tick: '420' }],
        ['CALLBACK', { callback_tick: '420' }],
        ['XBRIDGE', { forward_asset: 'GFL', backward_asset: '420' }],
        ['SLEEP', { tick: '420' }],
        ['SWEEP', { balances: JSON.stringify([{ tick: '420', amount: '5' }]) }],
    ])('matches %s asset fields', (action, raw) => {
        expect(historyEntryMatchesAsset(entry({ actionIndex: 10, action, raw }), '420')).toBe(true);
    });

    it('compares subassets and long names exactly', () => {
        const row = entry({ actionIndex: 10, action: 'ORDER', raw: { give_tick: 'FUFU.ART.LONG', get_tick: 'GFL' } });
        expect(historyEntryMatchesAsset(row, 'FUFU.ART.LONG')).toBe(true);
        expect(historyEntryMatchesAsset(row, 'FUFU.ART')).toBe(false);
        expect(historyEntryMatchesAsset(row, 'ART')).toBe(false);
    });

    it('does not treat sweep category flags as numeric token names', () => {
        const row = entry({
            actionIndex: 10,
            action: 'SWEEP',
            raw: { balances: '1', ownerships: true, orders: 0, swaps: false, dispensers: '0' },
        });
        expect(historyEntryMatchesAsset(row, '1')).toBe(false);
        expect(historyEntryMatchesAsset(row, '0')).toBe(false);
    });
});
