// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    rows: [],
    messaging: { listAlertInbox: vi.fn() },
}));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: state.messaging }),
}));

const { useNotificationUnreadCount } = await import(
    '../../../packages/core/src/shared/hooks/useNotificationUnreadCount.js'
);

const { buildWalletAlerts } = await import(
    '../../../packages/core/src/shared/walletAlerts.js'
);

describe('useNotificationUnreadCount', () => {
    let storageChanged;

    beforeEach(() => {
        state.rows = [];
        state.messaging.listAlertInbox.mockReset();
        state.messaging.listAlertInbox.mockImplementation(async () => state.rows);
        storageChanged = {
            addListener: vi.fn(),
            removeListener: vi.fn(),
        };
        vi.stubGlobal('chrome', { storage: { onChanged: storageChanged } });
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it('refreshes the bell when the background records a new message alert', async () => {
        const { result, unmount } = renderHook(() => useNotificationUnreadCount());
        await waitFor(() => expect(state.messaging.listAlertInbox).toHaveBeenCalledOnce());
        await act(async () => {});
        const onChanged = storageChanged.addListener.mock.calls[0]?.[0];
        expect(onChanged).toEqual(expect.any(Function));

        state.rows = [{ id: 'notification:incoming-message:14', read: false }];
        await act(async () => {
            onChanged({ 'xchain.alertInbox.v1': { newValue: '[message]' } }, 'local');
        });

        await waitFor(() => expect(state.messaging.listAlertInbox).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current).toBe(1));
        unmount();
        expect(storageChanged.removeListener).toHaveBeenCalledWith(onChanged);
    });

    it('counts a read older-phrase item as read, and new unread messages as unread again', async () => {
        const phrase = { id: 'legacy-format', type: 'wallet', title: 'Older recovery phrase format', message: 'm', at: 1, read: false };
        const unread = (count) => ({ id: 'unread-messages', type: 'messages', title: 'Unread messages', message: `${count} unread`, at: 2, read: false });
        state.rows = [{ ...phrase, read: true }, { ...unread(1), read: true }];
        const { result, rerender } = renderHook(({ alerts }) => useNotificationUnreadCount({ alerts }), {
            initialProps: { alerts: [phrase, unread(1)] },
        });
        await waitFor(() => expect(result.current).toBe(0));

        rerender({ alerts: [phrase, unread(2)] });
        expect(result.current).toBe(1);
    });
});

describe('the bell for a wallet with an older recovery phrase', () => {
    // The real builder's output, as every shell hands it to the header.
    const built = (extra = {}) => buildWalletAlerts(
        { activeWallet: { id: 'w1', format: 'counterwallet-legacy' }, ...extra },
        { onMessaging: () => {}, onMigrateToBip39: () => {} },
    );

    beforeEach(() => {
        state.rows = [];
        state.messaging.listAlertInbox.mockReset();
        state.messaging.listAlertInbox.mockImplementation(async () => state.rows);
    });
    afterEach(cleanup);

    const count = async (alerts) => {
        const { result } = renderHook(() => useNotificationUnreadCount({ alerts }));
        await waitFor(() => expect(state.messaging.listAlertInbox).toHaveBeenCalled());
        await act(async () => {});
        return result.current;
    };

    it('shows nothing when nothing is stored yet, as after an import or an app update', async () => {
        expect(await count(built())).toBe(0);
    });

    it('still counts a stored notification', async () => {
        state.rows = [{ id: 'price-1', type: 'price', title: 'Price alert', message: 'm', at: 1, read: false }];
        expect(await count(built())).toBe(1);
    });

    it('still counts unread messages', async () => {
        expect(await count(built({ messagingUnread: 2 }))).toBe(1);
    });
});
