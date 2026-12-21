// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boot = vi.hoisted(() => ({
    installErrorCapture: vi.fn(),
    installFiatRateSource: vi.fn(),
    installReleaseFeedSource: vi.fn(),
    setShellCapabilities: vi.fn(),
    homeMounts: 0,
    autoLockOpts: null,
    togglePalette: vi.fn(),
    commandPaletteProps: null,
    headerProps: null,
    bottomTabBarProps: null,
    alertsRouteProps: null,
    marketsProps: null,
    messagingUnread: 0,
}));

vi.mock('../../../packages/desktop/renderer/errorCapture.js', () => ({
    installShellErrorCapture: boot.installErrorCapture,
}));
vi.mock('../../../packages/desktop/renderer/fiatRateSource.js', () => ({
    installDesktopFiatRateSource: boot.installFiatRateSource,
}));
vi.mock('../../../packages/desktop/renderer/releaseFeedSource.js', () => ({
    installDesktopReleaseFeedSource: boot.installReleaseFeedSource,
}));
vi.mock('@xchain-wallet/core/shared/shellCapabilities.js', () => ({
    setShellCapabilities: boot.setShellCapabilities,
}));
vi.mock('../../../packages/desktop/renderer/DesktopUpdateBanner.jsx', () => ({
    DesktopUpdateBanner: () => null,
}));

vi.mock('@xchain-wallet/core/shared/PrivacyBlurGate.jsx', () => ({ PrivacyBlurGate: () => null }));
vi.mock('@xchain-wallet/core/shared/LocaleSync.jsx', () => ({ LocaleSync: () => null }));
vi.mock('@xchain-wallet/core/shared/DisplayPrefsGate.jsx', () => ({ DisplayPrefsGate: () => null }));

vi.mock('@xchain-wallet/core/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({
        settings: { autolockMinutes: 0, walletMode: 'full' },
        loading: false,
        error: null,
        refresh: vi.fn(),
        update: vi.fn(),
    }),
}));
vi.mock('@xchain-wallet/core/shared/hooks/useAutoLockPolicy.js', () => ({
    useAutoLockPolicy: (opts) => {
        boot.autoLockOpts = opts;
        return { armed: false, idleMs: 0, minutes: 0, checkNow: vi.fn() };
    },
}));
vi.mock('@xchain-wallet/core/shared/hooks/useLastView.js', () => ({ useLastView: () => {} }));
vi.mock('@xchain-wallet/core/shared/hooks/useWalletMode.js', () => ({
    useWalletMode: () => ({
        walletMode: 'full',
        isFullMode: true,
        isWatcherMode: false,
        isSignerMode: false,
        walletModeKnown: true,
    }),
    useActiveWalletModeSource: () => {},
    notifyWalletModesChanged: () => {},
}));
vi.mock('@xchain-wallet/core/shared/hooks/useMessagingUnread.js', () => ({
    useMessagingUnread: () => boot.messagingUnread,
}));
vi.mock('@xchain-wallet/core/shared/hooks/useAccountList.js', () => ({ useAccountList: () => [] }));
vi.mock('@xchain-wallet/core/shared/hooks/useBtcAddressesPresent.js', () => ({
    useBtcAddressesPresent: () => false,
}));
vi.mock('@xchain-wallet/core/shared/hooks/useVmAddressesPresent.js', () => ({
    useVmAddressesPresent: () => false,
}));
vi.mock('@xchain-wallet/core/shared/hooks/useGovernanceAddressesPresent.js', () => ({
    useGovernanceAddressesPresent: () => false,
}));
vi.mock('@xchain-wallet/core/shared/keyboard/useKeyboardShortcuts.js', () => ({
    useKeyboardShortcuts: () => {},
}));
vi.mock('@xchain-wallet/core/shared/commandPalette/useCommandPalette.js', () => ({
    useCommandPalette: ({ navigate }) => ({
        open: false,
        navigationKey: 0,
        navigate,
        openPalette: vi.fn(),
        closePalette: vi.fn(),
        togglePalette: boot.togglePalette,
    }),
}));
vi.mock('@xchain-wallet/core/shared/commandPalette/CommandPalette.jsx', () => ({
    CommandPalette: (props) => {
        boot.commandPaletteProps = props;
        return null;
    },
}));
vi.mock('@xchain-wallet/core/shared/keyboard/ShortcutHelp.jsx', () => ({ ShortcutHelp: () => null }));
vi.mock('@xchain-wallet/core/shared/hooks/useCoinpayObligations.js', () => ({
    CoinpayObligationsProvider: ({ children }) => children,
    useSharedCoinpayObligations: () => ({ payableCount: 0 }),
}));
vi.mock('../../../packages/desktop/renderer/deepLinkRoute.js', () => ({ useDeepLinks: () => {} }));

// Count Home mounts so a test can tell a remount from a re-render.
vi.mock('@xchain-wallet/core/shared/routes/Home.jsx', async () => {
    const { useEffect } = await import('react');
    return {
        Home: () => {
            useEffect(() => { boot.homeMounts += 1; }, []);
            return <h1>Home screen</h1>;
        },
    };
});
vi.mock('@xchain-wallet/core/shared/routes/Settings.jsx', () => ({
    Settings: () => <h1>Settings screen</h1>,
}));
vi.mock('@xchain-wallet/core/shared/routes/AlertsRoute.jsx', () => ({
    AlertsRoute: (props) => {
        boot.alertsRouteProps = props;
        return (
            <section>
                <h1>Alerts screen</h1>
                <button type="button" onClick={props.onBack}>Back from alerts</button>
            </section>
        );
    },
}));
vi.mock('@xchain-wallet/core/shared/routes/ContactsList.jsx', () => ({
    ContactsList: ({ onBack }) => (
        <section>
            <h1>Contacts screen</h1>
            <button type="button" onClick={onBack}>Back from contacts</button>
        </section>
    ),
}));
vi.mock('@xchain-wallet/core/shared/routes/DispensersList.jsx', () => ({
    DispensersList: ({ onOpenDispenser, onBack, selectedDispenser, renderDispenserPage }) => (
        renderDispenserPage && selectedDispenser
            ? renderDispenserPage(selectedDispenser, { measureRef: () => {} })
            : (
                <section>
                    <h1>Dispensers screen</h1>
                    <button type="button" onClick={() => onOpenDispenser('bitcoin-mainnet', '7')}>Open dispenser</button>
                    <button type="button" onClick={onBack}>Back from dispensers</button>
                </section>
            )
    ),
}));
vi.mock('@xchain-wallet/core/shared/routes/DispenserDetail.jsx', () => ({
    DispenserDetail: ({ onBack }) => (
        <section>
            <h1>Dispenser detail screen</h1>
            <button type="button" onClick={onBack}>Back from dispenser detail</button>
        </section>
    ),
}));
vi.mock('@xchain-wallet/core/shared/routes/MarketsList.jsx', () => ({
    MarketsList: (props) => {
        boot.marketsProps = props;
        return (
            <section>
                <h1>Markets screen</h1>
                <button type="button" onClick={props.onChangeAsset}>Change market asset</button>
            </section>
        );
    },
}));
vi.mock('@xchain-wallet/core/shared/routes/ReceivePicker.jsx', () => ({
    ReceivePicker: ({ onSelect }) => (
        <section>
            <h1>Asset picker screen</h1>
            <button
                type="button"
                onClick={() => onSelect({
                    chainId: 'bitcoin-mainnet',
                    tick: 'CUSTOM',
                    displayName: 'Custom asset',
                    kind: 'token',
                })}
            >
                Choose custom asset
            </button>
        </section>
    ),
}));
vi.mock('@xchain-wallet/core/shared/components/AppHeader.jsx', () => ({
    AppHeader: (props) => {
        boot.headerProps = props;
        return null;
    },
}));
vi.mock('@xchain-wallet/core/shared/components/BottomTabBar.jsx', () => ({
    BottomTabBar: (props) => {
        boot.bottomTabBarProps = props;
        return null;
    },
}));
vi.mock('@xchain-wallet/core/shared/components/QueuedBroadcastBanner.jsx', () => ({
    QueuedBroadcastBanner: () => null,
}));
vi.mock('@xchain-wallet/core/shared/components/ReachabilityBanner.jsx', () => ({
    ReachabilityBanner: () => null,
}));

import { App } from '../../../packages/desktop/renderer/App.jsx';
import { serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { VaultIncompleteError } from '../../../packages/core/src/storage/backend.js';

function createPreloadBridge() {
    let sessionState = 'locked';
    const failures = new Map();
    const sendMessage = vi.fn(async ({ type, request }) => {
        if (failures.has(type)) throw failures.get(type);
        if (type === 'session.status') {
            return {
                ok: true,
                result: {
                    hasWallet: true,
                    hasSession: sessionState === 'unlocked',
                    state: sessionState,
                },
            };
        }
        if (type === 'wallet.unlock') {
            sessionState = 'unlocked';
            return { ok: true, result: {} };
        }
        if (type === 'wallet.list') {
            return { ok: true, result: [{ id: 'wallet-1', name: 'Primary wallet' }] };
        }
        if (type === 'account.list') {
            expect(request).toEqual({ walletId: 'wallet-1' });
            return { ok: true, result: [{ id: 'account-1', index: 0, name: 'Main' }] };
        }
        if (type === 'wallet.lock') {
            sessionState = 'locked';
            return { ok: true, result: {} };
        }
        throw new Error(`unexpected renderer IPC call: ${type}`);
    });

    return { failures, sendMessage };
}

async function importRenderer() {
    await import('../../../packages/desktop/renderer/main.jsx');
}

beforeEach(() => {
    vi.clearAllMocks();
    boot.commandPaletteProps = null;
    boot.headerProps = null;
    boot.bottomTabBarProps = null;
    boot.alertsRouteProps = null;
    boot.marketsProps = null;
    boot.messagingUnread = 0;
    localStorage.clear();
    document.body.innerHTML = '<div id="xchain-desktop-root"></div>';
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    window.xchainWalletRegistry = {
        getRemoteDescriptors: vi.fn().mockResolvedValue({ ok: true, descriptors: [] }),
    };
    window.xchainWalletWindow = { onStateChange: vi.fn(() => vi.fn()) };
});

afterEach(() => {
    delete window.xchainWalletBridge;
    delete window.xchainWalletRegistry;
    delete window.xchainWalletWindow;
});

describe('desktop renderer shell', () => {
    it('boots, unlocks into Home, opens Settings, and locks through the preload bridge', async () => {
        const bridge = createPreloadBridge();
        window.xchainWalletBridge = bridge;

        await importRenderer();

        expect(await screen.findByRole('form', { name: 'Unlock wallet' })).toBeInTheDocument();
        expect(boot.installErrorCapture).toHaveBeenCalledOnce();
        expect(boot.installFiatRateSource).toHaveBeenCalledOnce();
        expect(boot.setShellCapabilities).toHaveBeenCalledWith({ socksProxy: true });
        expect(bridge.sendMessage).toHaveBeenCalledWith({ type: 'session.status', request: undefined });

        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Home screen' })).toBeInTheDocument();
        });
        expect(bridge.sendMessage).toHaveBeenCalledWith({
            type: 'wallet.unlock',
            request: { password: 'correct horse' },
        });
        await waitFor(() => {
            expect(bridge.sendMessage).toHaveBeenCalledWith({ type: 'wallet.list', request: undefined });
            expect(bridge.sendMessage).toHaveBeenCalledWith({
                type: 'account.list',
                request: { walletId: 'wallet-1' },
            });
        });

        await waitFor(() => {
            expect(boot.headerProps?.activeWallet).toEqual({ id: 'wallet-1', name: 'Primary wallet' });
        });
        expect(boot.headerProps).toMatchObject({
            onMenuToggle: boot.togglePalette,
            menuOpen: false,
            isWatcherMode: false,
        });
        expect(boot.headerProps).not.toHaveProperty('onCommandPalette');
        expect(boot.headerProps).not.toHaveProperty('activeNetwork');
        expect(boot.bottomTabBarProps).toMatchObject({
            currentView: 'home',
            isSignerMode: false,
        });
        expect(boot.bottomTabBarProps).not.toHaveProperty('badges');
        expect(boot.bottomTabBarProps).not.toHaveProperty('onLock');
        expect(boot.commandPaletteProps.menu).toMatchObject({
            currentView: 'home',
            gates: {
                isSignerMode: false,
                hasDexSurface: true,
                hasVmAddress: false,
                hasBtcAddress: false,
            },
        });
        expect(boot.commandPaletteProps.menu.onLock).toBeTypeOf('function');

        act(() => { boot.headerProps.onMenuToggle(); });
        expect(boot.togglePalette).toHaveBeenCalledOnce();

        const homeMenu = boot.commandPaletteProps.menu;
        act(() => { homeMenu.onSelect('alerts'); });
        expect(await screen.findByRole('heading', { name: 'Alerts screen' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back from alerts' }));
        expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
        expect(await screen.findByRole('heading', { name: 'Settings screen' })).toBeInTheDocument();

        // A menu pick is a root page (G06): the history starts over on
        // Contacts, so Back from it lands on Home, not on Settings.
        const settingsMenu = boot.commandPaletteProps.menu;
        act(() => { settingsMenu.onSelect('contacts'); });
        expect(await screen.findByRole('heading', { name: 'Contacts screen' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back from contacts' }));
        expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Lock wallet' }));
        expect(await screen.findByRole('form', { name: 'Unlock wallet' })).toBeInTheDocument();
        expect(bridge.sendMessage).toHaveBeenCalledWith({ type: 'wallet.lock', request: undefined });
    });

    it('passes derived unread-message alerts to the Alerts route', async () => {
        boot.messagingUnread = 3;
        window.xchainWalletBridge = createPreloadBridge();
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('heading', { name: 'Home screen' });

        act(() => { boot.commandPaletteProps.menu.onSelect('alerts'); });
        await screen.findByRole('heading', { name: 'Alerts screen' });

        expect(boot.alertsRouteProps.alerts).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'unread-messages' }),
        ]));
        expect(boot.commandPaletteProps.menu.messagingUnread).toBe(3);
    });

    it('keeps a chosen DEX asset when the Markets row is selected again later', async () => {
        window.xchainWalletBridge = createPreloadBridge();
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('heading', { name: 'Home screen' });

        act(() => { boot.commandPaletteProps.menu.onSelect('markets'); });
        await screen.findByRole('heading', { name: 'Markets screen' });
        fireEvent.click(screen.getByRole('button', { name: 'Change market asset' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Choose custom asset' }));
        await screen.findByRole('heading', { name: 'Markets screen' });
        expect(boot.marketsProps.selectedAsset).toMatchObject({ tick: 'CUSTOM' });

        act(() => { boot.commandPaletteProps.menu.onSelect('home'); });
        await screen.findByRole('heading', { name: 'Home screen' });
        act(() => { boot.commandPaletteProps.menu.onSelect('markets'); });
        await screen.findByRole('heading', { name: 'Markets screen' });

        expect(boot.marketsProps.selectedAsset).toMatchObject({ tick: 'CUSTOM' });
    });

    it('walks Back through a drilldown, and starts over when Dispensers is picked from the menu again', async () => {
        window.xchainWalletBridge = createPreloadBridge();
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('heading', { name: 'Home screen' });

        act(() => { boot.commandPaletteProps.menu.onSelect('dispensers-list'); });
        await screen.findByRole('heading', { name: 'Dispensers screen' });
        // A row on the list is a push: Back returns to the list.
        fireEvent.click(screen.getByRole('button', { name: 'Open dispenser' }));
        await screen.findByRole('heading', { name: 'Dispenser detail screen' });
        fireEvent.click(screen.getByRole('button', { name: /^Back from dispenser detail/ }));
        await screen.findByRole('heading', { name: 'Dispensers screen' });

        // Picking Dispensers from the menu over a drilldown is a root (G06):
        // the history starts over, so Back lands on Home.
        fireEvent.click(screen.getByRole('button', { name: 'Open dispenser' }));
        await screen.findByRole('heading', { name: 'Dispenser detail screen' });
        act(() => { boot.commandPaletteProps.menu.onSelect('dispensers-list'); });
        await screen.findByRole('heading', { name: 'Dispensers screen' });
        fireEvent.click(screen.getByRole('button', { name: 'Back from dispensers' }));

        expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument();
    });

    it('starts over on a menu pick and ignores a repeat pick of the root on screen', async () => {
        window.xchainWalletBridge = createPreloadBridge();
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('heading', { name: 'Home screen' });

        act(() => { boot.commandPaletteProps.menu.onSelect('settings'); });
        await screen.findByRole('heading', { name: 'Settings screen' });
        act(() => { boot.commandPaletteProps.menu.onSelect('contacts'); });
        await screen.findByRole('heading', { name: 'Contacts screen' });
        act(() => { boot.commandPaletteProps.menu.onSelect('contacts'); });
        expect(screen.getByRole('heading', { name: 'Contacts screen' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back from contacts' }));

        expect(await screen.findByRole('heading', { name: 'Home screen' })).toBeInTheDocument();
    });

    it('leaves the unlocked screen at once when auto-lock fires, before main answers', async () => {
        const bridge = createPreloadBridge();
        window.xchainWalletBridge = bridge;
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('heading', { name: 'Home screen' });

        const hung = bridge.sendMessage.getMockImplementation();
        bridge.sendMessage.mockImplementation((msg) => (msg.type === 'wallet.lock' ? new Promise(() => {}) : hung(msg)));
        await act(async () => { void boot.autoLockOpts.lock(); });

        expect(screen.getByRole('form', { name: 'Unlock wallet' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Home screen' })).toBeNull();
        expect(bridge.sendMessage).toHaveBeenCalledWith({ type: 'wallet.lock', request: undefined });
    });

    it('explains a refused auto-lock arm on the locked screen', async () => {
        window.xchainWalletBridge = createPreloadBridge();
        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });

        act(() => { boot.autoLockOpts.onArmRefused(); });

        expect(await screen.findByText(
            "The wallet locked because its auto-lock timer couldn't be saved.",
        )).toBeInTheDocument();
    });

    it('keeps the locked screen usable when the preload IPC call rejects', async () => {
        const bridge = createPreloadBridge();
        bridge.failures.set('wallet.unlock', new Error('IPC channel unavailable'));
        window.xchainWalletBridge = bridge;

        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });

        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));

        // The failure is reported in plain copy; the raw IPC text stays off screen.
        expect(await screen.findByText("Couldn't unlock the wallet. Close and reopen the app, then try again.")).toBeInTheDocument();
        expect(screen.queryByText('IPC channel unavailable')).toBeNull();
        expect(screen.getByRole('form', { name: 'Unlock wallet' })).toBeInTheDocument();
        // The failed attempt clears the typed password; typing again re-enables submit.
        expect(screen.getByLabelText('Password')).toBeEnabled();
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
        expect(screen.getByRole('button', { name: 'Unlock Wallet' })).toBeEnabled();
        expect(bridge.sendMessage).toHaveBeenCalledWith({
            type: 'wallet.unlock',
            request: { password: 'secret' },
        });
    });

    it('opens the vault-unavailable screen when the unlock finds the vault gone', async () => {
        const sendMessage = vi.fn(async ({ type }) => {
            if (type === 'session.status') {
                return { ok: true, result: { hasWallet: true, hasSession: false, state: 'locked' } };
            }
            if (type === 'wallet.unlock') return serializeError(new VaultIncompleteError());
            throw new Error(`unexpected renderer IPC call: ${type}`);
        });
        window.xchainWalletBridge = { sendMessage };

        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'not-my-password' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));

        expect(await screen.findByRole('heading', { name: "Your wallet couldn't be opened" })).toBeInTheDocument();
        expect(screen.queryByText("Couldn't unlock the wallet. Close and reopen the app, then try again.")).toBeNull();
        expect(screen.queryByRole('form', { name: 'Unlock wallet' })).toBeNull();
    });

    it('keeps the wrong-password message when the vault is present', async () => {
        const sendMessage = vi.fn(async ({ type }) => {
            if (type === 'session.status') {
                return { ok: true, result: { hasWallet: true, hasSession: false, state: 'locked' } };
            }
            if (type === 'wallet.unlock') {
                return serializeError(Object.assign(new Error('invalid password'), { name: 'InvalidPasswordError' }));
            }
            throw new Error(`unexpected renderer IPC call: ${type}`);
        });
        window.xchainWalletBridge = { sendMessage };

        render(<App />);
        await screen.findByRole('form', { name: 'Unlock wallet' });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'not-my-password' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));

        expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
        expect(screen.getByRole('form', { name: 'Unlock wallet' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: "Your wallet couldn't be opened" })).toBeNull();
    });

    it('applies an active-wallet event received while the wallet list is loading', async () => {
        let resolveWalletList;
        const walletList = new Promise((resolve) => { resolveWalletList = resolve; });
        const sendMessage = vi.fn(async ({ type, request }) => {
            if (type === 'session.status') {
                return { ok: true, result: { state: 'unlocked', hasWallet: true, hasSession: true } };
            }
            if (type === 'wallet.list') return walletList;
            if (type === 'account.list') {
                return { ok: true, result: [{ id: `${request.walletId}-account`, index: 0 }] };
            }
            throw new Error(`unexpected renderer IPC call: ${type}`);
        });
        window.xchainWalletBridge = { sendMessage };

        render(<App />);
        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith({ type: 'wallet.list', request: undefined });
        });

        const onStateChange = window.xchainWalletWindow.onStateChange.mock.calls[0][0];
        onStateChange({ kind: 'active-wallet', walletId: 'wallet-2' });
        await act(async () => {
            resolveWalletList({
                ok: true,
                result: [
                    { id: 'wallet-1', name: 'Primary wallet' },
                    { id: 'wallet-2', name: 'Second wallet' },
                ],
            });
            await walletList;
        });

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith({
                type: 'account.list',
                request: { walletId: 'wallet-2' },
            });
        });
    });

    it('re-reads the wallet list when a sibling window adds a wallet, then follows its selection', async () => {
        let wallets = [{ id: 'wallet-1', name: 'Primary wallet' }];
        const sendMessage = vi.fn(async ({ type, request }) => {
            if (type === 'session.status') {
                return { ok: true, result: { state: 'unlocked', hasWallet: true, hasSession: true } };
            }
            if (type === 'wallet.list') return { ok: true, result: wallets };
            if (type === 'account.list') return { ok: true, result: [{ id: `${request.walletId}-account`, index: 0 }] };
            throw new Error(`unexpected renderer IPC call: ${type}`);
        });
        window.xchainWalletBridge = { sendMessage };

        render(<App />);
        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith({ type: 'account.list', request: { walletId: 'wallet-1' } });
        });
        const listCalls = () => sendMessage.mock.calls.filter(([m]) => m.type === 'wallet.list').length;
        const before = listCalls();
        const onStateChange = window.xchainWalletWindow.onStateChange.mock.calls[0][0];

        // The sibling restored a wallet, then made it active there.
        wallets = [...wallets, { id: 'wallet-2', name: 'Restored wallet' }];
        act(() => {
            onStateChange({ kind: 'wallets', change: 'added' });
            onStateChange({ kind: 'active-wallet', walletId: 'wallet-2' });
        });

        await waitFor(() => { expect(listCalls()).toBe(before + 1); });
        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith({ type: 'account.list', request: { walletId: 'wallet-2' } });
        });
    });

    it('folds a sibling window settings change into this window and remounts on a network change', async () => {
        const sendMessage = vi.fn(async ({ type, request }) => {
            if (type === 'session.status') {
                return { ok: true, result: { state: 'unlocked', hasWallet: true, hasSession: true } };
            }
            if (type === 'wallet.list') return { ok: true, result: [{ id: 'wallet-1', name: 'Primary wallet' }] };
            if (type === 'account.list') return { ok: true, result: [{ id: `${request.walletId}-account`, index: 0 }] };
            throw new Error(`unexpected renderer IPC call: ${type}`);
        });
        window.xchainWalletBridge = { sendMessage };
        const seen = [];
        const onSettings = (event) => { seen.push(event.detail); };
        window.addEventListener('xc:settings-changed', onSettings);
        try {
            render(<App />);
            await waitFor(() => {
                expect(sendMessage).toHaveBeenCalledWith({ type: 'account.list', request: { walletId: 'wallet-1' } });
            });
            await screen.findByRole('heading', { name: 'Home screen' });
            await act(async () => {});
            const mountsBefore = boot.homeMounts;
            const onStateChange = window.xchainWalletWindow.onStateChange.mock.calls[0][0];

            const themed = { theme: 'dark', activeNetwork: 'mainnet' };
            act(() => { onStateChange({ kind: 'settings', settings: themed }); });
            expect(seen).toEqual([themed]);
            expect(boot.homeMounts).toBe(mountsBefore);

            const moved = { theme: 'dark', activeNetwork: 'testnet' };
            act(() => { onStateChange({ kind: 'network', settings: moved }); });
            expect(seen).toEqual([themed, moved]);
            await waitFor(() => { expect(boot.homeMounts).toBe(mountsBefore + 1); });

            act(() => { onStateChange({ kind: 'settings', settings: [moved] }); });
            expect(seen).toHaveLength(2);
        } finally {
            window.removeEventListener('xc:settings-changed', onSettings);
        }
    });
});
