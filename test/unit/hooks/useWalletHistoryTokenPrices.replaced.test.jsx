// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import {
    clearWalletHistoryStore,
    PRICE_HISTORY_TTL_MS,
    useWalletHistory,
} from '../../../packages/core/src/shared/hooks/useWalletHistory.js';
import {
    configureFiatRateSource,
    _resetPriceLookupForTests,
} from '../../../packages/core/src/flows/priceLookup.js';

const BTC = 'bitcoin-mainnet';
const HOURLY = `${BTC}|hour`;
const NOW = Date.parse('2026-12-03T12:00:00Z');
const FIRST_POINTS = [
    { t: Math.floor(NOW / 1000) - 7200, price: '0.000001' },
    { t: Math.floor(NOW / 1000) - 3600, price: '0.000002' },
];
const REPLACEMENT_POINTS = [
    { t: Math.floor(NOW / 1000) - 7200, price: '0.000003' },
    { t: Math.floor(NOW / 1000) - 3600, price: '0.000004' },
];

function storedPoints(points) {
    return points.map(({ t, price }) => [t * 1000, Number(price)]);
}

function emptyMessaging() {
    return {
        getWalletHistoryBatch: vi.fn(async () => ({ actions: [], next_cursor: null })),
        getNativeHistoryBatch: vi.fn(async () => ({
            transactions: [],
            cursor: null,
            history_from_height: 0,
            sync: { reorg_count: 0 },
        })),
    };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    clearWalletHistoryStore();
    _resetPriceLookupForTests();
});

afterEach(() => {
    cleanup();
    clearWalletHistoryStore();
    _resetPriceLookupForTests();
    vi.useRealTimers();
});

describe('useWalletHistory replaced token prices', () => {
    it('returns a new Map and hourly entry when a stale price series is replaced', async () => {
        let pepePoints = FIRST_POINTS;
        const fetchPriceHistory = vi.fn(async () => ({
            ok: true,
            json: async () => ({
                interval: 'hour',
                quote: 'BTC',
                missing: [],
                series: [
                    {
                        asset: 'BTC',
                        source: 'oracle',
                        pair: 'BTC/USD',
                        quote: 'USD',
                        points: [{ t: Math.floor(NOW / 1000) - 3600, price: '80000' }],
                    },
                    {
                        asset: 'PEPE',
                        source: 'dex',
                        pair: 'PEPE/BTC',
                        quote: 'BTC',
                        points: pepePoints,
                    },
                ],
            }),
        }));
        configureFiatRateSource({
            explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
            fetch: fetchPriceHistory,
        });
        const messaging = emptyMessaging();
        const { result, rerender } = renderHook(
            ({ refreshKey }) => useWalletHistory({
                walletId: 'w1',
                activeNetwork: 'mainnet',
                messaging,
                addressesByChain: { [BTC]: ['bc1qhistory'] },
                chainIds: [BTC],
                tokenTicksByChain: { [BTC]: ['PEPE'] },
                refreshKey,
            }),
            { initialProps: { refreshKey: 1 } },
        );

        await waitFor(() => expect(
            result.current.tokenPrices?.get(HOURLY)?.byTick.get('PEPE')?.dex,
        ).toEqual(storedPoints(FIRST_POINTS)));
        const firstMap = result.current.tokenPrices;
        const firstEntry = firstMap.get(HOURLY);

        pepePoints = REPLACEMENT_POINTS;
        vi.setSystemTime(NOW + PRICE_HISTORY_TTL_MS + 1);
        rerender({ refreshKey: 2 });

        await waitFor(() => expect(
            result.current.tokenPrices?.get(HOURLY)?.byTick.get('PEPE')?.dex,
        ).toEqual(storedPoints(REPLACEMENT_POINTS)));
        expect(fetchPriceHistory).toHaveBeenCalledTimes(2);
        expect(result.current.tokenPrices).not.toBe(firstMap);
        expect(result.current.tokenPrices.get(HOURLY)).not.toBe(firstEntry);
    });
});
