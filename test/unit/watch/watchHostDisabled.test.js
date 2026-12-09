// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import {
    publishHomeState,
    startWatchHost,
    stopWatchHost,
} from '../../../packages/core/src/watch/watchHost.js';

let settingsState;

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => settingsState,
}));

const { WatchSection } = await import(
    '../../../packages/core/src/shared/components/settings/WatchSection.jsx'
);

const nativeTarget = () => ({
    Capacitor: { isNativePlatform: () => true },
});

const bridge = () => ({
    isAvailable: vi.fn(async () => true),
    sendSnapshot: vi.fn(async () => true),
    sendImage: vi.fn(),
    sendDetail: vi.fn(),
    removeWatchData: vi.fn(),
});

const enabledState = () => ({
    rows: [{
        chainId: 'bitcoin-mainnet',
        tick: 'BTC',
        kind: 'native',
        displayName: 'Bitcoin',
        quantity: '1',
        pendingQuantity: '0',
        divisibility: 0,
        fiatRate: 20_000,
    }],
    activeByChain: {},
    inbox: [],
    settings: {
        activeNetwork: 'mainnet',
        watch: { enabled: true, showTotal: true, startIn: 'fiat' },
    },
});

describe('watch host disabled publishing', () => {
    afterEach(() => {
        cleanup();
        stopWatchHost();
    });

    it('publishes an empty disabled snapshot when Settings toggles off without Home mounted', async () => {
        const watchBridge = bridge();
        await startWatchHost({
            target: nativeTarget(),
            bridge: watchBridge,
            now: () => 1_700_000_000_000,
        });
        publishHomeState(enabledState());
        expect(watchBridge.sendSnapshot).toHaveBeenCalledOnce();
        expect(watchBridge.sendSnapshot.mock.calls[0][0].rows).toHaveLength(1);

        const update = vi.fn(async (patch) => ({ ...enabledState().settings, ...patch }));
        settingsState = {
            settings: enabledState().settings,
            loading: false,
            error: null,
            update,
        };
        render(React.createElement(WatchSection));
        const toggle = screen.getByRole('switch', { name: 'Show wallet on watch' });
        expect(toggle).toBeChecked();
        fireEvent.click(toggle);

        await waitFor(() => expect(watchBridge.sendSnapshot).toHaveBeenCalledTimes(2));
        expect(update).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledWith({ watch: { enabled: false } });
        expect(watchBridge.sendSnapshot.mock.calls[1][0]).toMatchObject({
            rows: [],
            hidden: false,
            walletName: '',
            totals: { fiatText: '', unitsText: 'Balances' },
            settings: { enabled: false },
        });
        expect(watchBridge.removeWatchData).not.toHaveBeenCalled();
    });

    it('does not publish the disabled state when saving the toggle fails', async () => {
        const watchBridge = bridge();
        await startWatchHost({ target: nativeTarget(), bridge: watchBridge });
        publishHomeState(enabledState());

        const failure = new Error('save failed');
        const update = vi.fn(async () => { throw failure; });
        settingsState = {
            settings: enabledState().settings,
            loading: false,
            error: null,
            update,
        };
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(React.createElement(WatchSection));
        fireEvent.click(screen.getByRole('switch', { name: 'Show wallet on watch' }));

        await waitFor(() => expect(consoleError).toHaveBeenCalledOnce());

        expect(update).toHaveBeenCalledWith({ watch: { enabled: false } });
        expect(watchBridge.sendSnapshot).toHaveBeenCalledOnce();
        expect(watchBridge.sendSnapshot.mock.calls[0][0].settings.enabled).toBe(true);
        consoleError.mockRestore();
    });
});
