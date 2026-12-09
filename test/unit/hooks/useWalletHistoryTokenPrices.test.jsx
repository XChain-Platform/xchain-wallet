// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchPriceHistory } = vi.hoisted(() => ({
    fetchPriceHistory: vi.fn(),
}));

vi.mock('../../../packages/core/src/flows/priceLookup.js', async (importOriginal) => ({
    ...await importOriginal(),
    fetchPriceHistory,
}));

import {
    clearWalletHistoryStore,
    PRICE_HISTORY_TTL_MS,
    useWalletHistory,
} from '../../../packages/core/src/shared/hooks/useWalletHistory.js';

const CHAIN_ID = 'bitcoin-mainnet';
const PRICE_KEY = `${CHAIN_ID}|hour`;
const NOW = 1_800_000_000_000;

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
    return { promise, resolve };
}

function tokenHistoryAnswer() {
    return { actions: [], next_cursor: null };
}

function nativeHistoryAnswer() {
    return {
        transactions: [],
        cursor: null,
        addresses: { bc1qprice: { history_status: 'complete' } },
        sync: { reorg_count: 0 },
    };
}

beforeEach(() => {
    clearWalletHistoryStore();
    fetchPriceHistory.mockReset();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearWalletHistoryStore();
});

describe('useWalletHistory token price identity', () => {
    it('retains the price Map after an unchanged history notify and replaces it with a changed series', async () => {
        let now = NOW;
        let price = 1;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        fetchPriceHistory.mockImplementation(async () => ({
            series: [{
                asset: 'PEPE',
                source: 'oracle',
                points: [{ t: Math.floor(now / 1000), price: String(price) }],
            }],
        }));
        const messaging = {
            getWalletHistoryBatch: vi.fn(async () => tokenHistoryAnswer()),
            getNativeHistoryBatch: vi.fn(async () => nativeHistoryAnswer()),
        };
        const addressesByChain = { [CHAIN_ID]: ['bc1qprice'] };
        const chainIds = [CHAIN_ID];
        const tokenTicksByChain = { [CHAIN_ID]: ['PEPE'] };
        const { result, rerender } = renderHook(
            ({ refreshKey }) => useWalletHistory({
                walletId: 'price-map-wallet',
                activeNetwork: 'mainnet',
                messaging,
                addressesByChain,
                chainIds,
                tokenTicksByChain,
                refreshKey,
            }),
            { initialProps: { refreshKey: 1 } },
        );

        await waitFor(() => expect(result.current.tokenPrices?.has(PRICE_KEY)).toBe(true));
        const firstMap = result.current.tokenPrices;
        const firstSeries = firstMap.get(PRICE_KEY);

        const tokenRefresh = deferred();
        const nativeRefresh = deferred();
        messaging.getWalletHistoryBatch.mockImplementationOnce(() => tokenRefresh.promise);
        messaging.getNativeHistoryBatch.mockImplementationOnce(() => nativeRefresh.promise);
        rerender({ refreshKey: 2 });
        await waitFor(() => {
            expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(2);
            expect(messaging.getNativeHistoryBatch).toHaveBeenCalledTimes(2);
        });
        await act(async () => {
            tokenRefresh.resolve(tokenHistoryAnswer());
            nativeRefresh.resolve(nativeHistoryAnswer());
            await Promise.all([tokenRefresh.promise, nativeRefresh.promise]);
        });

        expect(result.current.tokenPrices).toBe(firstMap);
        expect(result.current.tokenPrices.get(PRICE_KEY)).toBe(firstSeries);
        expect(fetchPriceHistory).toHaveBeenCalledTimes(1);

        now += PRICE_HISTORY_TTL_MS + 1;
        price = 2;
        rerender({ refreshKey: 3 });
        await waitFor(() => expect(fetchPriceHistory).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current.tokenPrices).not.toBe(firstMap));

        expect(result.current.tokenPrices.get(PRICE_KEY)).not.toBe(firstSeries);
        expect(result.current.tokenPrices.get(PRICE_KEY).byTick.get('PEPE').oracle)
            .toEqual([[Math.floor(now / 1000) * 1000, 2]]);
    });
});
