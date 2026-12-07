// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WatchStatusRows } from '../../../packages/core/src/shared/components/settings/WatchStatusRows.jsx';

function bridgeStub() {
    return {
        status: vi.fn(async () => ({ paired: true, installed: true, reachable: true })),
        sendSnapshot: vi.fn(async () => true),
    };
}

function nativeNotify({ permissionState, requestPermission = vi.fn(), schedule = vi.fn(async () => ({ scheduled: true })) }) {
    const plugin = { permissionState, requestPermission, schedule };
    vi.stubGlobal('Capacitor', {
        isNativePlatform: () => true,
        getPlatform: () => 'ios',
        Plugins: { XChainNotify: plugin },
    });
    return plugin;
}

async function sendTest(plugin) {
    const bridge = bridgeStub();
    const sendTestAlert = vi.fn(async () => true);
    render(<WatchStatusRows bridge={bridge} platform="ios" sendTestAlert={sendTestAlert} />);
    await waitFor(() => expect(bridge.status).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('button', { name: /^Send test alert/ }));
    await waitFor(() => expect(sendTestAlert).toHaveBeenCalledOnce());

    return { bridge, plugin, sendTestAlert };
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('WatchStatusRows test alert notification permission', () => {
    it('schedules when notification permission is granted', async () => {
        const plugin = nativeNotify({
            permissionState: vi.fn(async () => ({ state: 'granted' })),
        });

        await sendTest(plugin);

        expect(plugin.permissionState).toHaveBeenCalledOnce();
        expect(plugin.requestPermission).not.toHaveBeenCalled();
        expect(plugin.schedule).toHaveBeenCalledOnce();
        expect(screen.queryByText(/Notifications are off for XChain Wallet/i)).toBeNull();
    });

    it('requests undecided permission before scheduling', async () => {
        const plugin = nativeNotify({
            permissionState: vi.fn(async () => ({ state: 'prompt' })),
            requestPermission: vi.fn(async () => ({ state: 'granted' })),
        });

        await sendTest(plugin);

        expect(plugin.permissionState).toHaveBeenCalledOnce();
        expect(plugin.requestPermission).toHaveBeenCalledOnce();
        expect(plugin.schedule).toHaveBeenCalledOnce();
        expect(plugin.requestPermission.mock.invocationCallOrder[0])
            .toBeLessThan(plugin.schedule.mock.invocationCallOrder[0]);
    });

    it('shows an inline error without scheduling when permission is denied', async () => {
        const plugin = nativeNotify({
            permissionState: vi.fn(async () => ({ state: 'denied' })),
        });

        const { sendTestAlert } = await sendTest(plugin);

        expect(plugin.requestPermission).not.toHaveBeenCalled();
        expect(plugin.schedule).not.toHaveBeenCalled();
        expect(sendTestAlert).toHaveBeenCalledOnce();
        expect(screen.getByText(
            'Notifications are off for XChain Wallet. Open Settings, Preferences, Notifications and allow them to send the test alert.',
        )).toBeTruthy();
    });
});
