// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

import {
    clearWalletHistoryStore,
    useWalletHistory,
} from '../../../packages/core/src/shared/hooks/useWalletHistory.js';

const CHAIN_ID = 'bitcoin-regtest';

function addresses(count) {
    return Array.from({ length: count }, (_, index) => `bcrt1qhistory${String(index).padStart(3, '0')}`);
}

function Harness({ list, messaging }) {
    const history = useWalletHistory({
        walletId: `request-count-${list.length}`,
        activeNetwork: 'regtest',
        messaging,
        addressesByChain: { [CHAIN_ID]: list },
        chainIds: [CHAIN_ID],
        tokenTicksByChain: { [CHAIN_ID]: [] },
    });
    return <output data-loading={history.loading ? 'yes' : 'no'} />;
}

afterEach(() => {
    cleanup();
    clearWalletHistoryStore();
});

describe('wallet value history request count', () => {
    it.each([
        [5, 10, 2, [5]],
        [50, 100, 6, [10, 20, 20]],
    ])('batches %i addresses instead of walking both lists per address', async (
        count,
        legacyCount,
        batchCount,
        batchSizes,
    ) => {
        const list = addresses(count);
        const legacyToken = vi.fn(async () => []);
        const legacyNative = vi.fn(async () => []);
        await Promise.all(list.flatMap((address) => [
            legacyToken(address),
            legacyNative(address),
        ]));
        expect(legacyToken.mock.calls.length + legacyNative.mock.calls.length).toBe(legacyCount);

        const getWalletHistoryBatch = vi.fn(async () => ({
            actions: [],
            next_cursor: null,
        }));
        const getNativeHistoryBatch = vi.fn(async ({ addresses: batch }) => ({
            transactions: [],
            cursor: null,
            addresses: Object.fromEntries(batch.map((address) => [
                address,
                { history_status: 'complete' },
            ])),
        }));
        render(<Harness list={list} messaging={{ getWalletHistoryBatch, getNativeHistoryBatch }} />);

        await waitFor(() => {
            expect(getWalletHistoryBatch.mock.calls.length + getNativeHistoryBatch.mock.calls.length)
                .toBe(batchCount);
        });
        expect(getWalletHistoryBatch.mock.calls.map(([request]) => request.addresses.length).sort((a, b) => a - b))
            .toEqual(batchSizes);
        expect(getNativeHistoryBatch.mock.calls.map(([request]) => request.addresses.length).sort((a, b) => a - b))
            .toEqual(batchSizes);
    });
});
