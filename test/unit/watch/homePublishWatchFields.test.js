// @vitest-environment jsdom
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { registry as registryLib } from '../../../packages/core/src/index.js';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { buildWatchSettings } from '../../../packages/core/src/watch/buildWatchSettings.js';

const mocks = vi.hoisted(() => ({
    publishHomeState: vi.fn(),
    buildWatchInbox: vi.fn(),
}));

const settings = {
    activeNetwork: 'mainnet',
    fiatCurrency: 'USD',
    privacy: {},
    watch: { enabled: false, showTotal: true },
};

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings, loading: false, error: null, update: vi.fn() }),
}));
vi.mock('../../../packages/core/src/watch/watchHost.js', () => ({
    publishHomeState: (...args) => mocks.publishHomeState(...args),
}));
vi.mock('../../../packages/core/src/watch/buildWatchInbox.js', () => ({
    buildWatchInbox: (...args) => mocks.buildWatchInbox(...args),
}));

globalThis.React = React;
const { HomeTabs } = await import('../../../packages/core/src/shared/components/HomeTabs.jsx');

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

beforeEach(() => {
    localStorage.setItem('xc:balancesHidden', '1');
    mocks.publishHomeState.mockReset();
    mocks.buildWatchInbox.mockReset().mockResolvedValue(inbox);
});

afterEach(() => {
    cleanup();
    localStorage.removeItem('xc:balancesHidden');
});

it('publishes disabled watch settings and hidden amounts from Home', async () => {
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
        { value: { shell: 'web', messaging: {} } },
        home,
    ));

    await vi.waitFor(() => expect(mocks.publishHomeState.mock.calls.at(-1)?.[0].inbox).toEqual(inbox));
    const published = mocks.publishHomeState.mock.calls.at(-1)[0];
    const captured = {
        ...published,
        settings: buildWatchSettings(published.settings),
    };

    expect(captured).toMatchObject({
        session: 'unlocked',
        walletName: 'Daily wallet',
        settings: { enabled: false, showTotal: true },
        hidden: true,
        activeByChain,
        inbox,
    });
});
