// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it, vi } from 'vitest';
import { receiveAddressUsage } from '../../../packages/core/src/flows/receiveAddressUsage.js';
import { walletHistoryBatch } from '../../../packages/core/src/flows/walletValueReads.js';

const addresses = (count) => Array.from({ length: count }, (_, index) => `address${index}`);

describe('receiveAddressUsage', () => {
    it('reduces forty empty address histories from forty network calls to two', async () => {
        const list = addresses(40);
        const legacyRead = vi.fn(async () => []);
        await Promise.all(list.map((address) => legacyRead({ chainId: 'chain', address })));
        expect(legacyRead).toHaveBeenCalledTimes(40);

        const post = vi.fn(async (path, body) => {
            expect(path).toBe('/history');
            expect(body.addresses.length).toBeLessThanOrEqual(20);
            expect(body.limit).toBe(100);
            return { amount_unit: 'base', actions: [] };
        });
        const sdkRegistry = { get: () => ({ explorer: { post } }) };
        const getWalletHistoryBatch = (request) => walletHistoryBatch({ ...request, sdkRegistry });
        const usage = await receiveAddressUsage({
            messaging: { getWalletHistoryBatch },
            chainId: 'chain',
            addresses: list,
        });

        expect(post).toHaveBeenCalledTimes(2);
        expect(Object.values(usage)).toEqual(Array(40).fill(false));
    });

    it('keeps exact flags in one request when the complete page fits the route cap', async () => {
        const list = addresses(20);
        const used = new Set(['address2', 'address7', 'address18']);
        const getWalletHistoryBatch = vi.fn(async ({ addresses: remaining, limit }) => {
            expect(limit).toBe(100);
            return {
                actions: remaining
                    .filter((address) => used.has(address))
                    .map((address) => ({ addresses: [address] })),
                next_cursor: null,
            };
        });

        const usage = await receiveAddressUsage({
            messaging: { getWalletHistoryBatch },
            chainId: 'chain',
            addresses: list,
        });

        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(1);
        for (const address of list) expect(usage[address]).toBe(used.has(address));
    });

    it('reprobes only unmatched addresses when the first page is capped', async () => {
        const getWalletHistoryBatch = vi.fn()
            .mockResolvedValueOnce({ actions: [{ addresses: ['used'] }], next_cursor: 'more' })
            .mockResolvedValueOnce({ actions: [{ addresses: ['also-used'] }], next_cursor: null });

        await expect(receiveAddressUsage({
            messaging: { getWalletHistoryBatch },
            chainId: 'chain',
            addresses: ['used', 'also-used', 'unused'],
        })).resolves.toEqual({ used: true, 'also-used': true, unused: false });
        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(2);
        expect(getWalletHistoryBatch.mock.calls[1][0].addresses).toEqual(['also-used', 'unused']);
    });

    it('falls back only for unresolved addresses when the batch route returns 404', async () => {
        const notFound = Object.assign(new Error('batch unavailable'), { code: 'EXPLORER_HTTP_404' });
        const getWalletHistoryBatch = vi.fn()
            .mockResolvedValueOnce({ actions: [{ addresses: ['used'] }], next_cursor: 'more' })
            .mockRejectedValueOnce(notFound);
        const getAddressHistory = vi.fn(async ({ address }) => (
            address === 'also-used' ? Array(500).fill({ action_index: 1 }) : []
        ));

        const usage = await receiveAddressUsage({
            messaging: { getWalletHistoryBatch, getAddressHistory },
            chainId: 'chain',
            addresses: ['used', 'also-used', 'unused'],
        });

        expect(usage).toEqual({ used: true, 'also-used': true, unused: false });
        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(2);
        expect(getAddressHistory).toHaveBeenCalledTimes(2);
        expect(getAddressHistory).not.toHaveBeenCalledWith(expect.objectContaining({ address: 'used' }));
    });

    it('falls back when an older explorer reports the batch route missing', async () => {
        const unsupported = Object.assign(new Error('route missing'), { code: 'EXPLORER_BATCH_UNSUPPORTED' });
        const getWalletHistoryBatch = vi.fn(async () => { throw unsupported; });
        const getAddressHistory = vi.fn(async ({ address }) => (address === 'used' ? [{}] : []));

        await expect(receiveAddressUsage({
            messaging: { getWalletHistoryBatch, getAddressHistory },
            chainId: 'chain',
            addresses: ['used', 'unused'],
        })).resolves.toEqual({ used: true, unused: false });
        expect(getAddressHistory).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['rate limit', 'EXPLORER_HTTP_429'],
        ['server failure', 'EXPLORER_HTTP_500'],
        ['network failure', 'EXPLORER_NETWORK'],
    ])('keeps %s unknown without multiplying it into legacy reads', async (_label, code) => {
        const failure = Object.assign(new Error(code), { code });
        const getWalletHistoryBatch = vi.fn(async () => { throw failure; });
        const getAddressHistory = vi.fn(async () => []);

        await expect(receiveAddressUsage({
            messaging: { getWalletHistoryBatch, getAddressHistory },
            chainId: 'chain',
            addresses: addresses(20),
        })).resolves.toEqual({});
        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(1);
        expect(getAddressHistory).not.toHaveBeenCalled();
    });

    it('keeps successful chunks when another batch chunk fails', async () => {
        const list = addresses(40);
        const failure = Object.assign(new Error('rate limited'), { code: 'EXPLORER_HTTP_429' });
        const getWalletHistoryBatch = vi.fn(async ({ addresses: chunk }) => {
            if (chunk[0] === 'address0') throw failure;
            return { actions: [], next_cursor: null };
        });
        const getAddressHistory = vi.fn(async () => []);

        const usage = await receiveAddressUsage({
            messaging: { getWalletHistoryBatch, getAddressHistory },
            chainId: 'chain',
            addresses: list,
        });

        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(2);
        expect(getAddressHistory).not.toHaveBeenCalled();
        expect(Object.keys(usage)).toEqual(list.slice(20));
        expect(Object.values(usage)).toEqual(Array(20).fill(false));
    });

    it('leaves unreadable legacy histories unknown', async () => {
        const usage = await receiveAddressUsage({
            messaging: {
                getAddressHistory: vi.fn(async ({ address }) => (
                    address === 'known' ? { data: [] } : { status: 500 }
                )),
            },
            chainId: 'chain',
            addresses: ['known', 'unknown'],
        });

        expect(usage).toEqual({ known: false });
    });
});
