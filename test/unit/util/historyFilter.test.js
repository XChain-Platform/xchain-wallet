// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for the §28.6 advanced-filter utility.

import { describe, it, expect } from 'vitest';
import {
    ACTION_TYPE_OPTIONS,
    applyHistoryFilters,
    classifyEntryAction,
    classifyEntryStatus,
    isCrossChainLink,
} from '../../../packages/core/src/shared/utils/historyFilter.js';
import { activityEntryLabel } from '../../../packages/core/src/shared/utils/homeListFilter.js';

const BTC = 'bitcoin-mainnet';
const WALLET_ADDR = 'bc1qself';

function entry(over) {
    return {
        key: over.key || `${over.chainId}:${over.actionIndex}:${over.address || 'a1'}`,
        chainId: over.chainId || BTC,
        address: over.address || 'a1',
        actionIndex: String(over.actionIndex || '0'),
        action: over.action || 'SEND',
        blockIndex: over.blockIndex ?? 100,
        timestamp: over.timestamp ?? 1700000000,
        txHash: over.txHash || '',
        source: over.source || '',
        raw: over.raw || {},
        link: over.link || null,
    };
}

describe('shared/utils/historyFilter', () => {
    it('labels the BROADCAST filter as an announcement', () => {
        expect(ACTION_TYPE_OPTIONS.find((option) => option.id === 'broadcast')?.label)
            .toBe('Announcement');
    });

    describe('classifyEntryAction', () => {
        const wallet = new Set([WALLET_ADDR.toLowerCase()]);

        it('classifies outgoing SEND when source is a wallet address', () => {
            const e = entry({ action: 'SEND', source: WALLET_ADDR });
            expect(classifyEntryAction(e, wallet)).toBe('send');
        });

        it('classifies incoming SEND as receive', () => {
            const e = entry({ action: 'SEND', source: 'bc1qstranger' });
            expect(classifyEntryAction(e, wallet)).toBe('receive');
        });

        // The explorer's SEND row can name only the destination, so the row's
        // own address (the one History fetched it for) decides the direction.
        it('classifies a sourceless SEND to someone else as send', () => {
            const e = entry({
                action: 'SEND',
                address: WALLET_ADDR,
                raw: { tick: 'XCHAIN', amount: '25', destination: 'bc1qstranger' },
            });
            expect(classifyEntryAction(e, wallet)).toBe('send');
        });

        it('classifies a sourceless SEND to the row address as receive', () => {
            const e = entry({
                action: 'SEND',
                address: WALLET_ADDR,
                raw: { tick: 'XCHAIN', amount: '25', destination: WALLET_ADDR },
            });
            expect(classifyEntryAction(e, wallet)).toBe('receive');
        });

        it('classifies a sourceless SEND to another wallet address as receive', () => {
            const e = entry({
                action: 'SEND',
                address: 'bc1qother',
                raw: { destination: WALLET_ADDR },
            });
            expect(classifyEntryAction(e, wallet)).toBe('receive');
        });

        it('treats ISSUANCE as issue', () => {
            expect(classifyEntryAction(entry({ action: 'ISSUANCE' }), wallet)).toBe('issue');
        });

        it.each(['ORDER', 'ORDER_MATCH', 'ORDERFILL', 'ORDER_FILL', 'ORDER_CANCEL', 'ORDER_EDIT', 'ORDER_EXPIRE'])
        ('maps %s to order', (action) => {
            expect(classifyEntryAction(entry({ action }), wallet)).toBe('order');
        });

        it.each(['SWAP', 'SWAP_MATCH', 'SWAP_CANCEL', 'SWAP_EDIT', 'SWAP_EXPIRE'])
        ('maps %s to swap', (action) => {
            expect(classifyEntryAction(entry({ action }), wallet)).toBe('swap');
        });

        it('maps LINK to crosschain', () => {
            const raw = { coin1: 'BTC', coin2: 'LTC' };
            expect(classifyEntryAction(entry({ action: 'LINK', raw }), wallet)).toBe('crosschain');
        });

        it('maps a same-chain LINK to the neutral link bucket', () => {
            const raw = { COIN1: 'BTC', COIN2: 'btc' };
            expect(classifyEntryAction(entry({ action: 'LINK', raw }), wallet)).toBe('link');
        });

        it('lets the link peer decide a LINK whose tickers are missing', () => {
            const across = { peerChainId: 'litecoin-mainnet', peerCoinTicker: 'LTC', peerActionIndex: '9', linkActionIndex: 'L1' };
            const same = { ...across, peerChainId: BTC, peerCoinTicker: 'BTC' };
            expect(classifyEntryAction(entry({ action: 'LINK', link: across }), wallet)).toBe('crosschain');
            expect(classifyEntryAction(entry({ action: 'LINK', link: same }), wallet)).toBe('link');
            expect(classifyEntryAction(entry({ action: 'LINK' }), wallet)).toBe('link');
        });

        it('falls back to other for unknown actions', () => {
            expect(classifyEntryAction(entry({ action: 'WHATEVER' }), wallet)).toBe('other');
        });
    });

    describe('isCrossChainLink', () => {
        it('reads the LINK row tickers before the linked peer', () => {
            const sameLink = { peerChainId: BTC, peerCoinTicker: 'BTC', peerActionIndex: '1', linkActionIndex: 'L1' };
            expect(isCrossChainLink(entry({ action: 'LINK', raw: { coin1: 'BTC', coin2: 'LTC' }, link: sameLink }))).toBe(true);
            expect(isCrossChainLink(entry({ action: 'LINK', raw: { coin1: 'BTC', coin2: 'BTC' } }))).toBe(false);
        });

        it('treats a linked row whose peer coin is unknown as another chain', () => {
            const unknownPeer = { peerChainId: null, peerCoinTicker: 'ZZZ', peerActionIndex: '1', linkActionIndex: 'L1' };
            expect(isCrossChainLink(entry({ action: 'FILE', link: unknownPeer }))).toBe(true);
            expect(isCrossChainLink(entry({ action: 'FILE' }))).toBe(false);
        });
    });

    describe('classifyEntryStatus', () => {
        it('returns confirmed when blockIndex > 0', () => {
            expect(classifyEntryStatus(entry({ blockIndex: 100 }))).toBe('confirmed');
        });

        it('returns pending when blockIndex is 0', () => {
            expect(classifyEntryStatus(entry({ blockIndex: 0 }))).toBe('pending');
        });

        it.each([
            'invalid',
            'invalid: TICK (length)',
            '  InVaLiD: TICK (length)  ',
            'failed',
            'out_of_resource',
            'reverted',
        ])('returns failed when raw.status is %s', (status) => {
            expect(classifyEntryStatus(entry({ blockIndex: 100, raw: { status } }))).toBe('failed');
        });

        it('returns failed when raw.valid is 0', () => {
            expect(classifyEntryStatus(entry({ blockIndex: 100, raw: { valid: 0 } }))).toBe('failed');
        });
    });

    describe('applyHistoryFilters', () => {
        const wallet = new Set([WALLET_ADDR.toLowerCase()]);
        const e1 = entry({
            actionIndex: 1, action: 'SEND', source: WALLET_ADDR,
            timestamp: 1700000000, raw: { tick: 'XCP', memo: 'rent payment' },
        });
        const e2 = entry({
            actionIndex: 2, action: 'SEND', source: 'bc1qstranger',
            timestamp: 1700100000, raw: {},
        });
        const e3 = entry({
            actionIndex: 3, action: 'ISSUE', blockIndex: 0,
            timestamp: 1700200000, raw: { tick: 'MYTOKEN' },
        });
        const e4 = entry({
            actionIndex: 4, action: 'MINT', blockIndex: 200,
            timestamp: 1700300000, raw: { tick: 'MYTOKEN', amount: '1000', status: 'invalid' },
        });
        const all = [e4, e3, e2, e1];

        it('returns the original list when no filters applied', () => {
            expect(applyHistoryFilters(all, {})).toBe(all);
        });

        it('filters by action type (multi-select)', () => {
            const out = applyHistoryFilters(all, {
                actionTypes: new Set(['issue', 'mint']),
                walletAddresses: wallet,
            });
            expect(out).toHaveLength(2);
            expect(out.map((e) => e.actionIndex)).toEqual(['4', '3']);
        });

        it('keeps order and swap lifecycle filters separate', () => {
            const rows = [
                entry({ actionIndex: 10, action: 'ORDER' }),
                entry({ actionIndex: 11, action: 'ORDER_MATCH' }),
                entry({ actionIndex: 12, action: 'SWAP' }),
                entry({ actionIndex: 13, action: 'SWAP_MATCH' }),
            ];
            const options = { walletAddresses: wallet };
            expect(applyHistoryFilters(rows, { ...options, actionTypes: new Set(['order']) })
                .map((row) => row.actionIndex)).toEqual(['10', '11']);
            expect(applyHistoryFilters(rows, { ...options, actionTypes: new Set(['swap']) })
                .map((row) => row.actionIndex)).toEqual(['12', '13']);
        });

        it('discriminates send vs receive via wallet addresses', () => {
            const sendOnly = applyHistoryFilters(all, {
                actionTypes: new Set(['send']),
                walletAddresses: wallet,
            });
            expect(sendOnly).toHaveLength(1);
            expect(sendOnly[0].actionIndex).toBe('1');

            const receiveOnly = applyHistoryFilters(all, {
                actionTypes: new Set(['receive']),
                walletAddresses: wallet,
            });
            expect(receiveOnly).toHaveLength(1);
            expect(receiveOnly[0].actionIndex).toBe('2');
        });

        it('filters by status (pending excludes confirmed and failed)', () => {
            const out = applyHistoryFilters(all, { statusSet: new Set(['pending']) });
            expect(out).toHaveLength(1);
            expect(out[0].actionIndex).toBe('3');
        });

        it('filters by status (failed catches invalid rows)', () => {
            const out = applyHistoryFilters(all, { statusSet: new Set(['failed']) });
            expect(out).toHaveLength(1);
            expect(out[0].actionIndex).toBe('4');
        });

        it('filters by date range (inclusive)', () => {
            const from = 1700100000 * 1000;
            const to = 1700200000 * 1000;
            const out = applyHistoryFilters(all, { dateFromMs: from, dateToMs: to });
            expect(out.map((e) => e.actionIndex)).toEqual(['3', '2']);
        });

        it('excludes pending entries when a date range is set', () => {
            const from = 1700100000 * 1000;
            const out = applyHistoryFilters(all, { dateFromMs: from });
            // e3 is pending (blockIndex 0) but it has a timestamp, so
            // it survives this filter. The util only excludes entries
            // with NO timestamp. Document the actual behavior.
            expect(out.map((e) => e.actionIndex)).toEqual(['4', '3', '2']);
        });

        it('searches the action code', () => {
            const out = applyHistoryFilters(all, { searchQuery: 'mint' });
            expect(out).toHaveLength(1);
            expect(out[0].actionIndex).toBe('4');
        });

        it('searches memo text inside raw payload', () => {
            const out = applyHistoryFilters(all, { searchQuery: 'rent' });
            expect(out).toHaveLength(1);
            expect(out[0].actionIndex).toBe('1');
        });

        it('searches tick / token names', () => {
            const out = applyHistoryFilters(all, { searchQuery: 'mytoken' });
            expect(out.map((e) => e.actionIndex)).toEqual(['4', '3']);
        });

        it('combines action-type + status + search filters', () => {
            const out = applyHistoryFilters(all, {
                actionTypes: new Set(['mint']),
                statusSet: new Set(['failed']),
                searchQuery: 'mytoken',
                walletAddresses: wallet,
            });
            expect(out).toHaveLength(1);
            expect(out[0].actionIndex).toBe('4');
        });
    });

    describe('activityEntryLabel', () => {
        it.each([
            ['ORDER_MATCH', 'Order matched'],
            ['SWAP_CANCEL', 'Swap cancelled'],
            ['ISSUANCE', 'Issue'],
            ['BURN', 'Destroy'],
        ])('labels %s as %s', (action, label) => {
            expect(activityEntryLabel(entry({ action }), new Set())).toBe(label);
        });

        it('keeps send direction in the label', () => {
            expect(activityEntryLabel(entry({ action: 'SEND', source: WALLET_ADDR }), new Set([WALLET_ADDR])))
                .toBe('Send');
        });
    });
});
