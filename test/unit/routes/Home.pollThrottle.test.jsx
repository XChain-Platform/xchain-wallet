// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Home's re-poll rule (rate-limits spec, M3a). One alt-tab back into the
// wallet delivers `focus` and `visibilitychange` together, and each used to
// run a full balance load of every address on every chain, so a user flicking
// between windows put two or three whole wallet loads into one rate-limit
// period. What is pinned here: a burst inside the poll interval costs nothing
// beyond the poll that already ran, and the first event once the balances have
// aged past the interval still fires at once.
//
// Only `Date` is faked: the window is a clock comparison, so moving the clock
// is what "waiting out the interval" means, and leaving the timers real keeps
// the 20-second beat from firing inside the test.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, act, cleanup } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Home } from '../../../packages/core/src/shared/routes/Home.jsx';
import { BALANCE_MAX_AGE_MS } from '../../../packages/core/src/flows/balances.js';
import { EXPLORER_BACKGROUND_REQUEST } from '../../../packages/core/src/sdk/explorerRateLimit.js';
import {
    readAddressHistory,
    resetAddressHistoryStoreForTests,
} from '../../../packages/core/src/shared/utils/addressHistoryStore.js';
import { writeActiveWallet } from '../../../packages/core/src/shared/utils/activeWalletMemory.js';

const WALLET = { id: 'wallet-a', name: 'Main Wallet' };

function mountHome(overrides = {}) {
    const messaging = {
        listWallets: vi.fn().mockResolvedValue([WALLET]),
        listAccounts: vi.fn().mockResolvedValue([]),
        getWalletBalances: vi.fn().mockResolvedValue({}),
        getAddressesByChain: vi.fn().mockResolvedValue({}),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({}),
        ...overrides,
    };
    render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(Home, { activeWalletId: WALLET.id }),
        ),
    );
    return messaging;
}

/** The alt-tab: both events, in the order a browser delivers them. */
const fireAltTab = () => act(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
});

afterEach(() => {
    cleanup();
    resetAddressHistoryStoreForTests();
    localStorage.clear();
    vi.useRealTimers();
});

describe('Home throttles its focus/visibilitychange re-poll', () => {
    it('does not re-read balances for a burst inside the poll interval', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const messaging = mountHome();
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());
        const afterMount = messaging.getWalletBalances.mock.calls.length;

        vi.setSystemTime(Date.now() + BALANCE_MAX_AGE_MS - 1);
        fireAltTab();
        fireAltTab();

        expect(messaging.getWalletBalances.mock.calls.length).toBe(afterMount);
    });

    it('re-reads once, not twice, for the alt-tab that follows a full interval', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const messaging = mountHome();
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());
        const afterMount = messaging.getWalletBalances.mock.calls.length;

        vi.setSystemTime(Date.now() + BALANCE_MAX_AGE_MS);
        fireAltTab();

        // One load for the pair of events, and the load that landed restarts
        // the window, so the next alt-tab rides it.
        await waitFor(() => expect(messaging.getWalletBalances.mock.calls.length)
            .toBe(afterMount + 1));
        fireAltTab();
        expect(messaging.getWalletBalances.mock.calls.length).toBe(afterMount + 1);
        expect(messaging.getWalletBalances).toHaveBeenLastCalledWith(
            WALLET.id,
            undefined,
            undefined,
            EXPLORER_BACKGROUND_REQUEST,
        );
    });

    it('keeps the first screen balance read foreground', async () => {
        const messaging = mountHome();
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());

        expect(messaging.getWalletBalances).toHaveBeenNthCalledWith(
            1,
            WALLET.id,
            undefined,
        );
    });

    it('keeps the reconnect read foreground, since nothing may be on screen yet', async () => {
        const messaging = mountHome();
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());
        const afterMount = messaging.getWalletBalances.mock.calls.length;
        const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        try {
            act(() => { window.dispatchEvent(new Event('offline')); });
            onLine.mockReturnValue(true);
            act(() => { window.dispatchEvent(new Event('online')); });
            await waitFor(() => expect(messaging.getWalletBalances.mock.calls.length)
                .toBeGreaterThan(afterMount));
            expect(messaging.getWalletBalances).toHaveBeenLastCalledWith(WALLET.id, undefined);
        } finally {
            onLine.mockRestore();
        }
    });

    it('invalidates this wallet history when a clean balance poll lands', async () => {
        writeActiveWallet(WALLET.id, WALLET.name);
        const getAddressHistory = vi.fn().mockResolvedValue([]);
        const messaging = {
            listWallets: vi.fn().mockResolvedValue([WALLET]),
            listAccounts: vi.fn().mockResolvedValue([]),
            getWalletBalances: vi.fn().mockResolvedValue({}),
            getAddressesByChain: vi.fn().mockResolvedValue({}),
            getActiveAddresses: vi.fn().mockResolvedValue({}),
            getSettings: vi.fn().mockResolvedValue({}),
            getAddressHistory,
        };
        const historyRequest = {
            walletId: WALLET.id,
            messaging,
            chainId: 'bitcoin-regtest',
            address: 'bcrt1qbalancepollhistory',
        };
        await readAddressHistory(historyRequest);
        expect(getAddressHistory).toHaveBeenCalledTimes(1);

        mountHome(messaging);
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());
        await readAddressHistory(historyRequest);

        expect(getAddressHistory).toHaveBeenCalledTimes(2);
    });
});
