// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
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
    useWalletHistory,
} from '../../../packages/core/src/shared/hooks/useWalletHistory.js';

const CHAIN_ID = 'bitcoin-mainnet';

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
    return { promise, resolve };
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

describe('wallet value price-history concurrency', () => {
    it('starts independent asset batches before either batch finishes', async () => {
        const reads = [deferred(), deferred()];
        fetchPriceHistory
            .mockImplementationOnce(() => reads[0].promise)
            .mockImplementationOnce(() => reads[1].promise);
        const messaging = {
            getWalletHistoryBatch: vi.fn(async () => ({ actions: [], next_cursor: null })),
            getNativeHistoryBatch: vi.fn(async () => ({
                transactions: [],
                cursor: null,
                addresses: { bc1qprices: { history_status: 'complete' } },
            })),
        };

        renderHook(() => useWalletHistory({
            walletId: 'price-concurrency-wallet',
            activeNetwork: 'mainnet',
            messaging,
            addressesByChain: { [CHAIN_ID]: ['bc1qprices'] },
            chainIds: [CHAIN_ID],
            tokenTicksByChain: {
                [CHAIN_ID]: Array.from({ length: 50 }, (_, index) => `TOKEN${index}`),
            },
        }));

        await waitFor(() => expect(fetchPriceHistory).toHaveBeenCalledTimes(2));
        await act(async () => {
            reads.forEach((read) => read.resolve({ series: [] }));
            await Promise.all(reads.map((read) => read.promise));
        });
    });
});
