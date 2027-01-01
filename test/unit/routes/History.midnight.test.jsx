// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ToastHost } from '../../../packages/core/src/shared/components/ToastHost.jsx';
import { History } from '../../../packages/core/src/shared/routes/History.jsx';
import { BALANCE_MAX_AGE_MS } from '../../../packages/core/src/flows/balances.js';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';
import { REFRESH_ITEM, chooseHistoryMenuItem } from './historyMoreMenu.js';

const CHAIN = 'litecoin-regtest';
const ADDRESS = 'mtkx2FQ7QhPPZmVyLKVWMkfmYmvQRUXCmi';
const VIEW_KEY = 'xc:historyViewState:w1:a1';
// The clocks change on this night in the United States, and a week earlier in Europe.
const BEFORE_MIDNIGHT = new Date(2026, 9, 31, 23, 59, 30);
const AFTER_MIDNIGHT = new Date(2026, 10, 1, 0, 0, 10);

const seconds = (date) => Math.floor(date.getTime() / 1000);

function row(actionIndex, date, extra = {}) {
    return {
        action: 'SEND',
        action_index: String(actionIndex),
        block_index: 100 + actionIndex,
        timestamp: seconds(date),
        tx_hash: `midnight${actionIndex}`,
        status: 'valid',
        details: { tick: 'LTC', source: ADDRESS, destination: 'rltc1qdestination', amount: '1' },
        ...extra,
    };
}

const OLD_ROW = row(1, new Date(2026, 9, 31, 12, 0, 0));
const CONFIRMED_ROW = row(2, new Date(2026, 10, 1, 0, 0, 5));
const WAITING_ROW = row(3, new Date(2026, 10, 1, 0, 0, 6), { block_index: 0 });

const key = (index) => `${CHAIN}:${index}:${ADDRESS}`;
const shownKeys = () => [...document.querySelectorAll('[data-history-key]')]
    .map((node) => node.getAttribute('data-history-key'));

/** @type {any[]} */
let rows;

function mountHistory() {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
        getAddressHistory: vi.fn(({ opts } = {}) => {
            const page = Number(opts?.page || 1);
            return Promise.resolve({ data: rows.slice((page - 1) * 100, page * 100), total: rows.length });
        }),
        getLinksForAddress: vi.fn().mockResolvedValue([]),
        getAddressMempool: vi.fn().mockResolvedValue([]),
        getPendingTxsForAddress: vi.fn().mockResolvedValue([]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
        getMultisigReceiveAddress: vi.fn().mockRejectedValue(new Error('none')),
        listContacts: vi.fn().mockResolvedValue([]),
        getSettings: vi.fn().mockResolvedValue({ fiatCurrency: 'USD', verifyProofs: false }),
    };
    const view = render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ToastHost>
                <History walletId="w1" accountId="a1" />
            </ToastHost>
        </MessagingProvider>,
    );
    return { messaging, view };
}

async function openFilters() {
    const trigger = await screen.findByRole('button', { name: 'History filters' });
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
}

const dates = () => [screen.getByLabelText('From date').value, screen.getByLabelText('To date').value];

// Actions made after midnight reach the list with the wallet's own refresh.
async function refreshWith(newRows, now = AFTER_MIDNIGHT) {
    rows = [...newRows, ...rows];
    vi.setSystemTime(now);
    chooseHistoryMenuItem(REFRESH_ITEM);
}

beforeEach(() => {
    globalThis.localStorage?.clear();
    globalThis.sessionStorage?.clear();
    resetBackStackForTests();
    globalThis.localStorage?.setItem('xc:historyGroupingMode:w1', 'flat');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(BEFORE_MIDNIGHT);
    rows = [OLD_ROW];
});

afterEach(() => {
    cleanup();
    resetBackStackForTests();
    vi.useRealTimers();
});

describe('History across midnight', () => {
    it('shows a waiting and a confirmed action made after midnight while it stays open', async () => {
        mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));

        await refreshWith([WAITING_ROW, CONFIRMED_ROW]);

        await waitFor(() => expect(shownKeys()).toEqual([key(3), key(2), key(1)]));
        await openFilters();
        expect(dates()).toEqual(['2026-10-03', '2026-11-01']);
        expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('moves the 7 day range on as well', async () => {
        mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        await openFilters();
        fireEvent.click(screen.getByRole('button', { name: '7 days' }));

        await refreshWith([CONFIRMED_ROW]);

        await waitFor(() => expect(shownKeys()).toEqual([key(2), key(1)]));
        await openFilters();
        expect(dates()).toEqual(['2026-10-26', '2026-11-01']);
        expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('moves the range at midnight by itself and asks the network for nothing', async () => {
        // A block can carry a time a little ahead of this computer's clock.
        rows = [CONFIRMED_ROW, OLD_ROW];
        vi.useRealTimers();
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: BEFORE_MIDNIGHT });
        const { messaging } = mountHistory();
        await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
        expect(shownKeys()).toEqual([key(1)]);
        const reads = messaging.getAddressHistory.mock.calls.length;

        await act(async () => { await vi.advanceTimersByTimeAsync(35_000); });

        expect(shownKeys()).toEqual([key(2), key(1)]);
        expect(messaging.getAddressHistory.mock.calls.length).toBe(reads);
    });

    it('catches up after a night of sleep with its next refresh, without a focus event', async () => {
        rows = [CONFIRMED_ROW, OLD_ROW];
        vi.useRealTimers();
        vi.useFakeTimers({
            toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
            now: new Date(2026, 9, 31, 20, 0, 0),
        });
        mountHistory();
        await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
        expect(shownKeys()).toEqual([key(1)]);

        // Timers stand still in sleep, so only the clock has moved on.
        vi.setSystemTime(new Date(2026, 10, 1, 8, 0, 0));
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });

        expect(shownKeys()).toEqual([key(2), key(1)]);
    });

    it('catches up as soon as the window gets the focus back', async () => {
        rows = [CONFIRMED_ROW, OLD_ROW];
        mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));

        vi.setSystemTime(new Date(2026, 10, 1, 8, 0, 0));
        act(() => { globalThis.dispatchEvent(new Event('focus')); });

        await waitFor(() => expect(shownKeys()).toEqual([key(2), key(1)]));
    });

    it('opens with the new day after it was left before midnight', async () => {
        const first = mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        first.view.unmount();

        rows = [CONFIRMED_ROW, OLD_ROW];
        vi.setSystemTime(new Date(AFTER_MIDNIGHT.getTime() + BALANCE_MAX_AGE_MS));
        mountHistory();

        await waitFor(() => expect(shownKeys()).toEqual([key(2), key(1)]));
    });

    it.each([
        ['30 days', '2026-10-02', ['2026-10-03', '2026-11-01']],
        ['7 days', '2026-10-25', ['2026-10-26', '2026-11-01']],
    ])('reads a view remembered without a choice as %s when its dates fit', async (name, dateFrom, expected) => {
        globalThis.sessionStorage.setItem(VIEW_KEY, JSON.stringify({
            initialSearchQuery: '', searchQuery: '', dateFrom, dateTo: '2026-10-31',
        }));
        rows = [CONFIRMED_ROW, OLD_ROW];
        vi.setSystemTime(AFTER_MIDNIGHT);
        mountHistory();

        await waitFor(() => expect(shownKeys()).toEqual([key(2), key(1)]));
        await openFilters();
        expect(dates()).toEqual(expected);
        expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    });

    it('keeps the other dates of a view remembered without a choice', async () => {
        globalThis.sessionStorage.setItem(VIEW_KEY, JSON.stringify({
            initialSearchQuery: '', searchQuery: '', dateFrom: '2026-10-20', dateTo: '2026-10-31',
        }));
        rows = [CONFIRMED_ROW, OLD_ROW];
        vi.setSystemTime(AFTER_MIDNIGHT);
        mountHistory();

        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        await openFilters();
        expect(dates()).toEqual(['2026-10-20', '2026-10-31']);
    });

    it('keeps a range picked by hand fixed, also after leaving and coming back', async () => {
        const first = mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        await openFilters();
        // Picked by hand, and by chance as long as the 7 day choice.
        fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-10-25' } });

        await refreshWith([CONFIRMED_ROW]);
        const { messaging } = first;
        await waitFor(() => expect(messaging.getAddressHistory.mock.calls.length).toBeGreaterThan(1));
        await openFilters();
        expect(dates()).toEqual(['2026-10-25', '2026-10-31']);
        expect(shownKeys()).toEqual([key(1)]);

        first.view.unmount();
        mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        await openFilters();
        expect(dates()).toEqual(['2026-10-25', '2026-10-31']);
    });

    it('gives back the chosen range for the new day when a reset is undone after midnight', async () => {
        mountHistory();
        await waitFor(() => expect(shownKeys()).toEqual([key(1)]));
        await openFilters();
        fireEvent.change(screen.getByLabelText('Search history'), { target: { value: 'nothing like this' } });
        fireEvent.click(await screen.findByRole('button', { name: 'Reset Filters' }));
        vi.setSystemTime(AFTER_MIDNIGHT);
        fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

        await openFilters();
        expect(dates()).toEqual(['2026-10-03', '2026-11-01']);
    });

    it('keeps the second page open when midnight passes', async () => {
        rows = Array.from({ length: 150 }, (_, i) => row(150 - i, new Date(2026, 9, 31, 12, 0, 0)));
        const { messaging } = mountHistory();
        await waitFor(() => expect(shownKeys()).toHaveLength(100));
        fireEvent.click(screen.getByRole('button', { name: 'Show More History' }));
        await waitFor(() => expect(shownKeys()).toHaveLength(150));
        const reads = messaging.getAddressHistory.mock.calls.length;

        await refreshWith([row(151, new Date(2026, 10, 1, 0, 0, 5))]);

        await waitFor(() => expect(shownKeys()).toContain(key(151)));
        expect(shownKeys()).toHaveLength(151);
        expect(messaging.getAddressHistory.mock.calls.length).toBeGreaterThan(reads);
    });
});
