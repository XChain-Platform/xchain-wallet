// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    compareHistoryPosition,
    readBatchedHistoryPages,
    resetHistoryBatchCapabilitiesForTests,
} from '../../../../packages/core/src/shared/utils/historyPages.js';
import { normalizeHistoryRow } from '../../../../packages/core/src/shared/utils/historyRow.js';

function addresses(count) {
    return Array.from({ length: count }, (_, index) => `wallet-address-${index}`);
}

function includedAction(touched, index = '42') {
    return {
        action: 'SEND',
        action_index: index,
        block_index: '100',
        timestamp: '1700000000',
        tx_hash: `tx-${index}`,
        addresses: touched,
        effects: touched.map((address) => ({ address, tick: 'LTC', net_base: '1' })),
        details: {
            action_format: 0,
            source: touched[0],
            destination: 'destination-1',
            tick: 'LTC',
            amount: '1',
        },
        status: 'valid',
    };
}

function includedAnswer(request, { cursor = null, index = '42' } = {}) {
    return {
        amount_unit: 'base',
        addresses: request.addresses,
        actions: [includedAction(request.addresses, index)],
        next_cursor: cursor,
    };
}

afterEach(() => {
    resetHistoryBatchCapabilitiesForTests();
});

describe.each([5, 50])('batch history request counts for %i addresses', (count) => {
    it('uses one enriched request per group of 20', async () => {
        const walletAddresses = addresses(count);
        const readBatch = vi.fn(async (request) => includedAnswer(request));

        const result = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: `supported-${count}.test`,
        });

        expect(result.supported).toBe(true);
        expect(readBatch).toHaveBeenCalledTimes(Math.ceil(count / 20));
        expect(readBatch.mock.calls.every(([request]) => (
            request.limit === 100
            && request.addresses.length <= 20
            && request.include.join(',') === 'details,status'
        ))).toBe(true);
        expect(walletAddresses.every((address) => result.rowsByAddress.get(address).length === 1)).toBe(true);
    });

    it('probes once, then keeps the legacy path at one request per address', async () => {
        const walletAddresses = addresses(count);
        const readBatch = vi.fn(async (request) => ({
            amount_unit: 'base',
            addresses: request.addresses,
            actions: [{ action_index: '42', addresses: request.addresses }],
            next_cursor: null,
        }));
        const readLegacy = vi.fn(async () => [includedAction([walletAddresses[0]])]);
        const capabilityKey = `legacy-${count}.test`;

        const probe = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey,
        });
        expect(probe.supported).toBe(false);
        expect(readBatch).toHaveBeenCalledTimes(1);
        await Promise.all(walletAddresses.map((address) => readLegacy(address)));
        expect(readLegacy).toHaveBeenCalledTimes(count);

        readBatch.mockClear();
        readLegacy.mockClear();
        const cached = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey,
        });
        expect(cached.supported).toBe(false);
        expect(readBatch).not.toHaveBeenCalled();
        await Promise.all(walletAddresses.map((address) => readLegacy(address)));
        expect(readLegacy).toHaveBeenCalledTimes(count);
    });
});

describe('batch history paging and parity', () => {
    it('returns the same display fields as the per-address row fixture', async () => {
        const address = 'wallet-address-1';
        const legacyRow = includedAction([address]);
        const readBatch = vi.fn(async (request) => includedAnswer(request));
        const result = await readBatchedHistoryPages({
            readBatch,
            addresses: [address],
            capabilityKey: 'parity.test',
        });

        const legacy = normalizeHistoryRow(legacyRow, { chainId: 'litecoin-regtest', address });
        const batched = normalizeHistoryRow(result.rowsByAddress.get(address)[0], {
            chainId: 'litecoin-regtest',
            address,
        });
        const displayFields = (entry) => ({
            key: entry.key,
            action: entry.action,
            blockIndex: entry.blockIndex,
            timestamp: entry.timestamp,
            txHash: entry.txHash,
            source: entry.source,
            destination: entry.raw.destination,
            tick: entry.raw.tick,
            amount: entry.raw.amount,
            status: entry.raw.status,
        });
        expect(displayFields(batched)).toEqual(displayFields(legacy));
    });

    it('fetches older cursor pages only when the requested depth grows', async () => {
        const walletAddresses = addresses(50);
        const readBatch = vi.fn(async (request) => includedAnswer(request, request.before
            ? { cursor: null, index: '41' }
            : { cursor: '41', index: '42' }));
        const first = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'paging.test',
            pageCount: 1,
        });
        expect(readBatch).toHaveBeenCalledTimes(3);
        expect(first.hasMore).toBe(true);

        const second = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'paging.test',
            pageCount: 2,
            previous: first.state,
        });
        expect(readBatch).toHaveBeenCalledTimes(6);
        expect(readBatch.mock.calls.slice(3).every(([request]) => request.before === '41')).toBe(true);
        expect(second.hasMore).toBe(false);
        expect(second.rowsByAddress.get(walletAddresses[0])).toHaveLength(2);
    });

    it('sums server totals across address groups', async () => {
        const walletAddresses = addresses(45);
        const readBatch = vi.fn(async (request) => ({
            ...includedAnswer(request),
            total: request.addresses.length * 3,
        }));

        const result = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'totals.test',
        });

        expect(result.total).toBe(135);
    });

    it('uses descending action index to break equal timestamp watermark ties', async () => {
        const walletAddresses = addresses(21);
        const readBatch = vi.fn(async (request) => {
            const firstGroup = request.addresses.length === 20;
            return {
                amount_unit: 'base',
                addresses: request.addresses,
                actions: [{
                    ...includedAction([request.addresses[0]], firstGroup ? '20' : '10'),
                    timestamp: '1700000000',
                }],
                next_cursor: firstGroup ? '19' : '9',
                total: firstGroup ? 2 : 2,
            };
        });

        const result = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'tie-order.test',
        });

        expect(result.watermark.action_index).toBe('20');
        expect(result.rowsByAddress.get(walletAddresses[0]).map((row) => row.action_index)).toEqual(['20']);
        expect(result.rowsByAddress.get(walletAddresses[20])).toEqual([]);
    });

    it('watermarks 45 interleaved addresses to the legacy prefix and advances only the lagging group', async () => {
        const walletAddresses = addresses(45);
        const ranges = [
            [[300, 201], [200, 101]],
            [[250, 151], [150, 51]],
            [[225, 126]],
        ];
        const actionsFor = (group, page) => {
            const [newest, oldest] = ranges[group][page];
            return Array.from({ length: newest - oldest + 1 }, (_, offset) => {
                const timestamp = newest - offset;
                return {
                    ...includedAction([walletAddresses[group * 20]], `${group}-${timestamp}`),
                    timestamp: String(timestamp),
                };
            });
        };
        const readBatch = vi.fn(async (request) => {
            const group = Math.floor(walletAddresses.indexOf(request.addresses[0]) / 20);
            const page = request.before ? 1 : 0;
            const hasNext = page + 1 < ranges[group].length;
            return {
                amount_unit: 'base',
                addresses: request.addresses,
                actions: actionsFor(group, page),
                next_cursor: hasNext ? `group-${group}-older` : null,
            };
        });
        const visibleIndexes = (result) => walletAddresses
            .flatMap((address) => result.rowsByAddress.get(address))
            .sort((left, right) => compareHistoryPosition(right, left))
            .map((row) => row.action_index);
        const legacy = ranges.flatMap((pages, group) => pages.flatMap((_, page) => (
            actionsFor(group, page)
        ))).sort((left, right) => compareHistoryPosition(right, left));

        const first = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'watermark.test',
        });
        const firstVisible = visibleIndexes(first);
        expect(firstVisible).toEqual(legacy.slice(0, firstVisible.length).map((row) => row.action_index));
        expect(firstVisible).toHaveLength(175);
        expect(readBatch).toHaveBeenCalledTimes(3);

        const second = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'watermark.test',
            pageCount: 2,
            previous: first.state,
        });
        const secondVisible = visibleIndexes(second);
        expect(secondVisible).toEqual(legacy.slice(0, secondVisible.length).map((row) => row.action_index));
        expect(secondVisible).toHaveLength(324);
        expect(readBatch).toHaveBeenCalledTimes(4);
        expect(readBatch.mock.calls[3][0].addresses).toEqual(walletAddresses.slice(0, 20));

        const third = await readBatchedHistoryPages({
            readBatch,
            addresses: walletAddresses,
            capabilityKey: 'watermark.test',
            pageCount: 3,
            previous: second.state,
        });
        expect(visibleIndexes(third)).toEqual(legacy.map((row) => row.action_index));
        expect(readBatch).toHaveBeenCalledTimes(5);
        expect(readBatch.mock.calls[4][0].addresses).toEqual(walletAddresses.slice(20, 40));
    });

    it('caches INVALID_INCLUDE by explorer host', async () => {
        const rejected = Object.assign(new Error('include unsupported'), { code: 'INVALID_INCLUDE' });
        const readBatch = vi.fn().mockRejectedValue(rejected);
        const first = await readBatchedHistoryPages({
            readBatch,
            addresses: ['a'],
            capabilityKey: 'invalid-include.test',
        });
        const second = await readBatchedHistoryPages({
            readBatch,
            addresses: ['a'],
            capabilityKey: 'invalid-include.test',
        });
        expect(first.supported).toBe(false);
        expect(second.supported).toBe(false);
        expect(readBatch).toHaveBeenCalledTimes(1);
    });

    it('falls back when the batch endpoint itself is unsupported', async () => {
        const rejected = Object.assign(new Error('batch unsupported'), {
            code: 'EXPLORER_BATCH_UNSUPPORTED',
        });
        const readBatch = vi.fn().mockRejectedValue(rejected);
        const first = await readBatchedHistoryPages({
            readBatch,
            addresses: ['a'],
            capabilityKey: 'unsupported-batch.test',
        });
        const second = await readBatchedHistoryPages({
            readBatch,
            addresses: ['a'],
            capabilityKey: 'unsupported-batch.test',
        });
        expect(first.supported).toBe(false);
        expect(second.supported).toBe(false);
        expect(readBatch).toHaveBeenCalledTimes(1);
    });
});
