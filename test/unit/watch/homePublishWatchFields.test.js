// @vitest-environment jsdom
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { registry as registryLib } from '../../../packages/core/src/index.js';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';

const mocks = vi.hoisted(() => ({
    publishedHomeState: vi.fn(),
    buildWatchInbox: vi.fn(),
}));

let settings;

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings, loading: false, error: null, update: vi.fn() }),
}));
vi.mock('../../../packages/core/src/watch/watchHost.js', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        publishHomeState: (state) => {
            mocks.publishedHomeState(state);
            return actual.publishHomeState(state);
        },
    };
});
vi.mock('../../../packages/core/src/watch/buildWatchInbox.js', () => ({
    buildWatchInbox: (...args) => mocks.buildWatchInbox(...args),
}));

globalThis.React = React;
const { HomeTabs } = await import('../../../packages/core/src/shared/components/HomeTabs.jsx');
const { startWatchHost, stopWatchHost } = await import('../../../packages/core/src/watch/watchHost.js');

const chainRegistry = registryLib.defaultRegistry();
const activeByChain = {
    'bitcoin-mainnet': { id: 'address-1', address: 'bc1qwatch' },
};
const inbox = [{
    id: 'notification:incoming-receipt:1',
    family: 'incomingReceipts',
    kind: 'incoming-receipt',
    title: 'Payment received',
    body: 'A payment arrived.',
    at: 1,
    read: false,
}];
const watchBridge = {
    isAvailable: vi.fn(async () => true),
    sendSnapshot: vi.fn(async () => true),
    sendImage: vi.fn(),
    sendDetail: vi.fn(),
    removeWatchData: vi.fn(),
};
const messaging = {
    getSessionStatus: vi.fn(async () => ({ state: 'locked' })),
};

beforeEach(() => {
    localStorage.setItem('xc:balancesHidden', '1');
    settings = {
        activeNetwork: 'mainnet',
        fiatCurrency: 'USD',
        privacy: {},
        watch: { enabled: false, showTotal: true },
    };
    mocks.publishedHomeState.mockReset();
    mocks.buildWatchInbox.mockReset().mockResolvedValue(inbox);
    watchBridge.sendSnapshot.mockReset();
    messaging.getSessionStatus.mockClear();
});

afterEach(() => {
    cleanup();
    stopWatchHost();
    localStorage.removeItem('xc:balancesHidden');
});

const renderHome = () => {
    const home = createElement(HomeTabs, {
        walletName: 'Daily wallet',
        chainRegistry,
        balances: {},
        activeByChain,
        balancesFetchedAt: 1000,
        walletId: 'wallet-1',
        accountId: 'account-1',
        networkFilter: 'all',
        tokenQuery: '',
        coinFamilies: [],
        pinnedKeys: new Set(),
        hiddenKeys: new Set(),
    });

    render(createElement(
        MessagingContext.Provider,
        { value: { shell: 'web', messaging } },
        home,
    ));
};

const startHost = () => startWatchHost({
    target: { Capacitor: { isNativePlatform: () => true } },
    bridge: watchBridge,
    now: () => 2000,
});

it('publishes disabled watch settings and hidden amounts from Home', async () => {
    renderHome();

    await vi.waitFor(() => expect(mocks.publishedHomeState.mock.calls.at(-1)?.[0].inbox).toEqual(inbox));
    const published = mocks.publishedHomeState.mock.calls.at(-1)[0];
    expect(published).toMatchObject({
        session: 'locked',
        walletName: 'Daily wallet',
        settings: { watch: { enabled: false, showTotal: true } },
        hidden: true,
        activeByChain,
        inbox,
    });
    expect(messaging.getSessionStatus).toHaveBeenCalled();

    await startHost();
    await vi.waitFor(() => expect(watchBridge.sendSnapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({
            session: 'locked',
            settings: { enabled: false, showTotal: true },
        }),
    ));
});

it('carries Home privacy and wallet fields into the watch snapshot', async () => {
    settings = {
        ...settings,
        watch: { enabled: true, showTotal: true },
    };
    renderHome();

    await vi.waitFor(() => expect(mocks.publishedHomeState.mock.calls.at(-1)?.[0].inbox).toEqual(inbox));
    await startHost();

    await vi.waitFor(() => expect(watchBridge.sendSnapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({
            session: 'locked',
            settings: { enabled: true, showTotal: true },
            hidden: true,
            walletName: 'Daily wallet',
            receive: [expect.objectContaining({
                chainId: 'bitcoin-mainnet',
                address: 'bc1q watc h',
            })],
            inbox,
        }),
    ));
});
