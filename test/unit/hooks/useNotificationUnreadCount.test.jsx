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
});
