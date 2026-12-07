// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    ADDRESS_HISTORY_MAX_ENTRIES,
    ADDRESS_HISTORY_TTL_MS,
    addressHistoryStoreSizeForTests,
    invalidateAddressHistory,
    readAddressHistory,
    readWalletHistoryBatch,
    resetAddressHistoryStoreForTests,
} from '../../../../packages/core/src/shared/utils/addressHistoryStore.js';
import { lockImmediately } from '../../../../packages/core/src/shared/utils/lockAction.js';
import { writeActiveWallet } from '../../../../packages/core/src/shared/utils/activeWalletMemory.js';
import { NotificationService } from '../../../../packages/core/src/notifications/NotificationService.js';
import {
    _resetWalletDataStale,
    markWalletDataStale,
} from '../../../../packages/core/src/shared/utils/walletDataFreshness.js';

const WALLET = 'wallet-history-store';
const CHAIN = 'bitcoin-regtest';
const ADDRESS = 'bcrt1qsharedhistory';

function addressRead(messaging, overrides = {}) {
    return readAddressHistory({
        walletId: WALLET,
        messaging,
        chainId: CHAIN,
        address: ADDRESS,
        ...overrides,
    });
}

afterEach(() => {
    resetAddressHistoryStoreForTests();
    _resetWalletDataStale();
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('shared address history store', () => {
    it('makes every distinct Home, History, Receive and Send request once inside the TTL', async () => {
        const getAddressHistory = vi.fn(async () => [{ action_index: '4' }]);
        const getWalletHistoryBatch = vi.fn(async (request) => ({
            actions: [{ action_index: request.include ? '3' : '2' }],
            next_cursor: null,
        }));
        const messaging = { getAddressHistory, getWalletHistoryBatch };

        const home = await addressRead(messaging);
        const history = await readWalletHistoryBatch({
            walletId: WALLET,
            messaging,
            chainId: CHAIN,
            request: { addresses: [ADDRESS], limit: 100, include: ['details', 'status'] },
        });
        const receive = await readWalletHistoryBatch({
            walletId: WALLET,
            messaging,
            chainId: CHAIN,
            request: { addresses: [ADDRESS], limit: 100 },
        });
        const send = await addressRead(messaging);

        expect(home).toEqual(send);
        expect(history.actions[0].action_index).toBe('3');
        expect(receive.actions[0].action_index).toBe('2');
        expect(getAddressHistory).toHaveBeenCalledTimes(1);
        expect(getWalletHistoryBatch).toHaveBeenCalledTimes(2);
    });

    it('dedupes an in-flight page and expires settled pages after the short TTL', async () => {
        let resolve;
        const pending = new Promise((land) => { resolve = land; });
        const getAddressHistory = vi.fn(() => pending);
        const messaging = { getAddressHistory };
        let now = 1_000;

        const first = addressRead(messaging, { now: () => now });
        const second = addressRead(messaging, { now: () => now });
        expect(getAddressHistory).toHaveBeenCalledTimes(1);
        resolve([{ action_index: '1' }]);
        await expect(Promise.all([first, second])).resolves.toEqual([
            [{ action_index: '1' }],
            [{ action_index: '1' }],
        ]);

        now += ADDRESS_HISTORY_TTL_MS - 1;
        await addressRead(messaging, { now: () => now });
        expect(getAddressHistory).toHaveBeenCalledTimes(1);
        now += 1;
        await addressRead(messaging, { now: () => now });
        expect(getAddressHistory).toHaveBeenCalledTimes(2);
    });

    it('prunes expired pages when inserting and caps the oldest entries', async () => {
        const messaging = { getAddressHistory: vi.fn(async () => []) };
        let now = 1_000;
        await addressRead(messaging, { now: () => now, ttlMs: 10, opts: { page: 'expired' } });
        expect(addressHistoryStoreSizeForTests()).toBe(1);

        now += 10;
        await addressRead(messaging, { now: () => now, ttlMs: 10_000, opts: { page: 'fresh' } });
        expect(addressHistoryStoreSizeForTests()).toBe(1);

        resetAddressHistoryStoreForTests();
        messaging.getAddressHistory.mockClear();
        for (let page = 0; page <= ADDRESS_HISTORY_MAX_ENTRIES; page += 1) {
            await addressRead(messaging, { opts: { page } });
        }
        expect(addressHistoryStoreSizeForTests()).toBe(ADDRESS_HISTORY_MAX_ENTRIES);

        await addressRead(messaging, { opts: { page: 0 } });
        await addressRead(messaging, { opts: { page: ADDRESS_HISTORY_MAX_ENTRIES } });
        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(ADDRESS_HISTORY_MAX_ENTRIES + 2);
    });

    it('invalidates on block or transaction selectors and on the existing send signal', async () => {
        const messaging = { getAddressHistory: vi.fn(async () => []) };
        await addressRead(messaging);
        invalidateAddressHistory({ chainId: CHAIN });
        await addressRead(messaging);
        invalidateAddressHistory({ walletId: WALLET, chainId: CHAIN, address: ADDRESS });
        await addressRead(messaging);
        markWalletDataStale();
        await addressRead(messaging);
        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(4);
    });

    it('invalidates the affected wallet page on the web address event signal', async () => {
        const messaging = { getAddressHistory: vi.fn(async () => []) };
        let onAddress;
        const sdk = {
            connectWs: vi.fn(async () => {}),
            disconnectWs: vi.fn(),
            onAddress: vi.fn((_address, handler) => {
                onAddress = handler;
                return vi.fn();
            }),
        };
        const service = new NotificationService({
            getActiveAddresses: vi.fn(async () => [{
                walletId: WALLET,
                chainId: CHAIN,
                address: ADDRESS,
                label: 'Bitcoin',
                network: 'regtest',
            }]),
            getSdkForChain: vi.fn(() => sdk),
            getSettings: vi.fn(async () => ({ activeNetwork: 'regtest' })),
            notify: vi.fn(),
        });
        await service.start();
        await addressRead(messaging);

        onAddress({ type: 'NEW_ACTION', data: { destinations: [ADDRESS] } });
        await addressRead(messaging);

        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(2);
        service.stop();
    });

    it('clears on lock and active-wallet switch', async () => {
        const messaging = { getAddressHistory: vi.fn(async () => []) };
        await addressRead(messaging);
        await lockImmediately({
            lockWallet: vi.fn(async () => ({ locked: true })),
            showLocked: vi.fn(),
            clearTransientState: vi.fn(),
            recover: vi.fn(),
        });
        await addressRead(messaging);

        writeActiveWallet(WALLET);
        writeActiveWallet('wallet-history-store-next');
        await addressRead(messaging);
        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(3);
    });

    it('returns the explorer answer unchanged with and without the store', async () => {
        const answer = {
            data: [{ action_index: '9', details: { tick: 'XCP', quantity: '1' } }],
            total: 1,
        };
        const direct = vi.fn(async () => structuredClone(answer));
        const messaging = { getAddressHistory: direct };

        const withoutStore = await messaging.getAddressHistory({ chainId: CHAIN, address: ADDRESS });
        direct.mockClear();
        const withStore = await addressRead(messaging);
        expect(withStore).toEqual(withoutStore);
        expect(withStore).toEqual(answer);
    });
});
