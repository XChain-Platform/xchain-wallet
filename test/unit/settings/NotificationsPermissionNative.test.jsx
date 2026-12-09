// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

let permission = 'default';
const permissionState = vi.fn(async () => ({ state: permission }));
const requestPermission = vi.fn(async () => ({ state: permission }));
const openSettings = vi.fn(async () => {});
const nativeNotify = { permissionState, requestPermission, openSettings };
const nativeCapacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'ios',
    Plugins: { XChainNotify: nativeNotify },
};

vi.stubGlobal('Notification', undefined);
vi.stubGlobal('Capacitor', nativeCapacitor);

const { createDefaultSettings } = await import('../../../packages/core/src/schemas/settings.js');
const { MessagingProvider } = await import('../../../packages/core/src/shared/MessagingProvider.jsx');
const {
    SEARCH_ROW_PAGES,
    SETTINGS_SEARCH_ROWS,
    Settings,
} = await import('../../../packages/core/src/shared/routes/Settings.jsx');

function messaging() {
    const settings = createDefaultSettings();
    const methods = {
        getSettings: vi.fn(async () => settings),
        updateSettings: vi.fn(async (patch) => ({ ...settings, ...patch })),
        listConnectedSites: vi.fn(async () => []),
        listBlockedOrigins: vi.fn(async () => []),
    };
    return new Proxy(methods, {
        get(target, property) {
            if (property in target) return target[property];
            if (typeof property !== 'string' || property === 'then') return undefined;
            target[property] = vi.fn(() => new Promise(() => {}));
            return target[property];
        },
    });
}

function renderNotifications() {
    return render(
        <MessagingProvider shell="web" messaging={messaging()}>
            <Settings
                onBack={() => {}}
                activeWallet={{ id: 'w1', name: 'Main' }}
                initialSubpageId="g-notifications"
            />
        </MessagingProvider>,
    );
}

beforeEach(() => {
    vi.stubGlobal('Notification', undefined);
    vi.stubGlobal('Capacitor', nativeCapacitor);
    nativeNotify.openSettings = openSettings;
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    permission = 'default';
});

describe('native notification permission row', () => {
    it('opens phone settings after denial and refreshes permission on foreground', async () => {
        renderNotifications();

        const toggle = await screen.findByRole('switch', { name: 'Notifications' });
        expect(screen.getByText('Needed for alerts on this phone and on your watch.')).toBeTruthy();
        permission = 'denied';
        fireEvent(document, new Event('visibilitychange'));
        await waitFor(() => expect(screen.getByText('Off in your phone settings. Turn this on to open them.')).toBeTruthy());
        expect(SETTINGS_SEARCH_ROWS.notifications[0].title).toBe('Notifications');
        expect(SEARCH_ROW_PAGES.notifications['Desktop notifications']).toBe('notifications-permission');
        expect(SEARCH_ROW_PAGES.notifications.Notifications).toBe('notifications-permission');

        fireEvent.click(toggle);

        await waitFor(() => expect(openSettings).toHaveBeenCalledOnce());
        expect(requestPermission).not.toHaveBeenCalled();
        expect(toggle.checked).toBe(false);

        permission = 'granted';
        fireEvent(document, new Event('visibilitychange'));

        await waitFor(() => expect(toggle.checked).toBe(true));
    });

    it('keeps the desktop title outside a native shell', async () => {
        vi.stubGlobal('Capacitor', undefined);
        vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn(async () => 'default') });

        renderNotifications();

        expect(await screen.findByRole('switch', { name: 'Desktop notifications' })).toBeTruthy();
        expect(screen.queryByRole('switch', { name: 'Notifications' })).toBeNull();
    });

    it('stays off with the phone hint when opening settings is unavailable', async () => {
        permission = 'denied';
        nativeNotify.openSettings = undefined;
        renderNotifications();

        const toggle = await screen.findByRole('switch', { name: 'Notifications' });
        await waitFor(() => expect(screen.getByText('Off in your phone settings. Turn this on to open them.')).toBeTruthy());
        fireEvent.click(toggle);

        expect(toggle.checked).toBe(false);
        expect(requestPermission).not.toHaveBeenCalled();
        expect(screen.getByText('Off in your phone settings. Turn this on to open them.')).toBeTruthy();
    });
});
