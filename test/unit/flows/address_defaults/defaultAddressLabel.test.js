// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The default label of a newly added address: "<TICKER> Address #N", one
// above the highest N the wallet already uses on that chain, any type.

import { describe, expect, it } from 'vitest';
import {
    highestDefaultAddressNumber,
    nextDefaultAddressLabel,
    walletChainAddressLabels,
} from '../../../../packages/core/src/flows/_defaultAddressLabel.js';

describe('nextDefaultAddressLabel', () => {
    it('gives #1 when the wallet holds no labels', () => {
        expect(nextDefaultAddressLabel('BTC', [])).toBe('BTC Address #1');
        expect(nextDefaultAddressLabel('BTC', undefined)).toBe('BTC Address #1');
    });

    it('counts across address types: bc1 #1 and #2 give #3 for a 3... or 1... address', () => {
        expect(nextDefaultAddressLabel('BTC', ['BTC Address #1', 'BTC Address #2'])).toBe('BTC Address #3');
    });

    it('continues from the highest number, leaving gaps alone', () => {
        expect(nextDefaultAddressLabel('BTC', ['BTC Address #1', 'BTC Address #5'])).toBe('BTC Address #6');
        expect(nextDefaultAddressLabel('BTC', ['BTC Address #5', 'BTC Address #1'])).toBe('BTC Address #6');
    });

    it('ignores custom labels, change labels and empty values', () => {
        expect(nextDefaultAddressLabel('BTC', [
            'Savings', 'BTC Change #4', 'Imported Address', '', null, undefined, 42, 'BTC Address #2',
        ])).toBe('BTC Address #3');
    });

    it('ignores another ticker', () => {
        expect(nextDefaultAddressLabel('BTC', ['LTC Address #7', 'DOGE Address #3'])).toBe('BTC Address #1');
        expect(nextDefaultAddressLabel('LTC', ['LTC Address #7', 'BTC Address #9'])).toBe('LTC Address #8');
    });

    it('counts only labels of exactly the default shape', () => {
        expect(nextDefaultAddressLabel('BTC', [
            'BTC Address #2x',
            'btc address #3',
            'BTC address #4',
            ' BTC Address #5',
            'BTC Address #6 ',
            'BTC Address 7',
            'BTC Address #',
            'BTC Address #0',
            'BTC Address #-8',
            'BTC Address #1.5',
            'My BTC Address #9',
            'XBTC Address #10',
            'BTC Address #99999999999999999999',
        ])).toBe('BTC Address #1');
    });
});

describe('highestDefaultAddressNumber', () => {
    it('is 0 with no matching label', () => {
        expect(highestDefaultAddressNumber('BTC', ['Savings'])).toBe(0);
    });

    it('is the highest N among matching labels', () => {
        expect(highestDefaultAddressNumber('DOGE', ['DOGE Address #3', 'DOGE Address #12', 'BTC Address #40'])).toBe(12);
    });
});

describe('walletChainAddressLabels', () => {
    const wallet = { id: 'w1', importedKeys: [{ addressId: 'imp-1' }] };
    const scope = { accountIds: ['acct-a', 'acct-b'], wallet, coin: 'bitcoin', network: 'mainnet' };
    const row = (id, overrides) => ({ id, chain: 'bitcoin', network: 'mainnet', accountId: 'acct-a', label: id, ...overrides });

    it('keeps the wallet accounts and imported keys on one chain and network', () => {
        const labels = walletChainAddressLabels([
            row('a-bc1'),
            row('b-3', { accountId: 'acct-b' }),
            row('imp-1', { accountId: null }),
            row('imp-other', { accountId: null }),
            row('other-wallet', { accountId: 'acct-x' }),
            row('testnet', { network: 'testnet' }),
            row('ltc', { chain: 'litecoin' }),
        ], scope);
        expect(labels).toEqual(['a-bc1', 'b-3', 'imp-1']);
    });

    it('takes no imported keys when the wallet record is missing', () => {
        expect(walletChainAddressLabels([row('imp-1', { accountId: null })], { ...scope, wallet: null })).toEqual([]);
    });
});
