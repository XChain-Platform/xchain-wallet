// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import {
    act, cleanup, renderHook, waitFor,
} from '@testing-library/react';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { useActionForm } from '../../../packages/core/src/shared/hooks/useActionForm.js';
import {
    advancedKey,
    armAdvanced,
    resetAdvancedStore,
    updateAdvanced,
} from '../../../packages/core/src/shared/components/formStandard/advancedOptions.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { useAutoLock } from '../../../packages/core/src/shared/hooks/useAutoLock.js';
import { useAutoLockPolicy } from '../../../packages/core/src/shared/hooks/useAutoLockPolicy.js';
import { useDispenserDestinationReview } from '../../../packages/core/src/shared/hooks/useDispenserDestination.js';
import { useLastView } from '../../../packages/core/src/shared/hooks/useLastView.js';
import { useViewportClamp } from '../../../packages/core/src/shared/hooks/useViewportClamp.js';
import {
    readLastViewRoute,
    takeInterruptedView,
} from '../../../packages/core/src/shared/utils/lastViewMemory.js';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = {
    id: 'address-1',
    address: 'bc1qsource0000000000000000000000000000000',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};

function messagingWrapper(messaging, shell = 'web') {
    return function Wrapper({ children }) {
        return (
            <MessagingContext.Provider value={{ messaging, shell }}>
                {children}
            </MessagingContext.Provider>
        );
    };
}

async function flushMicrotasks() {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    resetBackStackForTests();
    window.history.replaceState(null, '');
});

describe('useDispenserDestinationReview', () => {
    const destination = 'bc1qdispenser000000000000000000000000000';
    const row = {
        action_index: '7',
        address: destination,
        give_tick: 'DOGI',
        give_amount: '5',
        get_coin: 'BTC',
        get_amount: '0.01',
        current_status: 'open',
        escrow_remaining: '50',
    };

    it('keeps a known row partial when its detail read throws synchronously', async () => {
        vi.useFakeTimers();
        const messaging = {
            getDispensersForAddress: vi.fn().mockResolvedValue({ data: [row] }),
            getDispenserByActionIndex: vi.fn(() => { throw new Error('unsupported'); }),
        };
        const { result } = renderHook(() => useDispenserDestinationReview({
            messaging,
            chainId: CHAIN,
            payments: [{ dest: destination, sentTick: 'BTC', isNativePayment: true }],
            enabled: true,
        }));

        await act(async () => { await vi.advanceTimersByTimeAsync(400); });
        await flushMicrotasks();

        expect(result.current.dispensersByPayment[0]).toHaveLength(1);
        expect(result.current.dispensersByPayment[0][0].row).toMatchObject(row);
    });

    it('does not let a slower lookup replace a newer destination', async () => {
        vi.useFakeTimers();
        const pending = new Map();
        const getDispensersForAddress = vi.fn(({ address }) => new Promise((resolve) => {
            pending.set(address, resolve);
        }));
        const messaging = {
            getDispensersForAddress,
            getDispenserByActionIndex: vi.fn().mockResolvedValue(row),
        };
        const props = (to) => ({
            messaging,
            chainId: CHAIN,
            payments: [{ dest: to, sentTick: 'BTC', isNativePayment: true }],
            enabled: true,
        });
        const first = destination;
        const second = `${destination}2`;
        const { result, rerender } = renderHook(
            ({ to }) => useDispenserDestinationReview(props(to)),
            { initialProps: { to: first } },
        );
        await act(async () => { await vi.advanceTimersByTimeAsync(400); });
        rerender({ to: second });
        await act(async () => { await vi.advanceTimersByTimeAsync(400); });

        await act(async () => {
            pending.get(second)({ data: [{ ...row, action_index: '8', address: second }] });
            await Promise.resolve();
        });
        expect(result.current.dispensersByPayment[0][0].row.action_index).toBe('8');

        await act(async () => {
            pending.get(first)({ data: [row] });
            await Promise.resolve();
        });
        expect(result.current.dispensersByPayment[0][0].row.action_index).toBe('8');
    });

    it('does not let a tap read cross into another chain', async () => {
        vi.useFakeTimers();
        let resolveFresh;
        const fresh = new Promise((resolve) => { resolveFresh = resolve; });
        const messaging = {
            getDispensersForAddress: vi.fn(({ chainId, fresh: freshRead }) => {
                if (chainId === CHAIN && freshRead) return fresh;
                if (chainId === CHAIN) return Promise.resolve({ data: [row], total: 1 });
                return Promise.resolve({ data: [], total: 0 });
            }),
            getDispenserByActionIndex: vi.fn().mockResolvedValue(row),
        };
        const reviewProps = (chainId) => ({
            messaging,
            chainId,
            payments: [{ dest: destination, sentTick: 'BTC', isNativePayment: true }],
            enabled: true,
        });
        const values = {
            amounts: ['0.01'], payer: ADDRESS.address, ownAddresses: new Set(),
        };
        const hook = renderHook(
            ({ chainId }) => useDispenserDestinationReview(reviewProps(chainId)),
            { initialProps: { chainId: CHAIN } },
        );
        await act(async () => { await vi.advanceTimersByTimeAsync(400); });
        await flushMicrotasks();
        expect(hook.result.current.dispensersByPayment[0]).toHaveLength(1);

        const oldTap = hook.result.current.recheck(values);
        hook.rerender({ chainId: 'litecoin-mainnet' });
        await act(async () => { await vi.advanceTimersByTimeAsync(400); });
        await flushMicrotasks();
        expect(hook.result.current.dispensersByPayment[0]).toEqual([]);

        let changed;
        await act(async () => {
            resolveFresh({
                data: [{ ...row, current_status: 'empty', escrow_remaining: '0' }],
                total: 1,
            });
            changed = await oldTap;
        });
        expect(changed).toBe(false);
        expect(hook.result.current.dispensersByPayment[0]).toEqual([]);
    });
});

describe('useActionForm', () => {
    function baseMessaging(overrides = {}) {
        return {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [ADDRESS] }),
            getActiveAddresses: vi.fn().mockResolvedValue({}),
            getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
            signerReady: vi.fn().mockResolvedValue({ ready: true }),
            updateSettings: vi.fn().mockResolvedValue({}),
            ...overrides,
        };
    }

    function renderActionForm(messaging) {
        return renderHook(() => useActionForm({
            walletId: 'wallet-1',
            action: 'MINT',
            submitMethods: { hw: 'mintHw', software: 'mintSoftware' },
            initialChainId: CHAIN,
        }), { wrapper: messagingWrapper(messaging) });
    }

    it('loads a source when optional host reads throw synchronously', async () => {
        const messaging = baseMessaging({
            getActiveAddresses: vi.fn(() => { throw new Error('unsupported'); }),
            getSettings: vi.fn(() => { throw new Error('locked'); }),
        });
        const { result } = renderActionForm(messaging);

        await waitFor(() => expect(result.current.fromAddress).toEqual(ADDRESS));
        expect(result.current.loadError).toBeNull();
    });

    it('surfaces a synchronous address read failure as a load error', async () => {
        const messaging = baseMessaging({
            getAddressesByChain: vi.fn(() => { throw new Error('host unavailable'); }),
        });
        const { result } = renderActionForm(messaging);

        await waitFor(() => expect(result.current.loadError).toBe('host unavailable'));
        expect(result.current.fromAddress).toBeNull();
    });

    it.each([
        ['watcher', 'hd', 'buildActionPsbtRequest'],
        ['full', 'trezor', 'mintHw'],
        ['full', 'hd', 'mintSoftware'],
    ])('dispatches %s mode with a %s source through %s', async (walletMode, source, method) => {
        const selected = { ...ADDRESS, source };
        publishWalletModes({ wallets: [{ id: 'wallet-1', walletMode }], activeWalletId: 'wallet-1' });
        const messaging = baseMessaging({
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [selected] }),
            getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: selected.id } }),
            getSettings: vi.fn().mockResolvedValue({}),
            buildActionPsbtRequest: vi.fn().mockResolvedValue({ psbt: 'aa' }),
            mintHw: vi.fn().mockResolvedValue({ txid: 'hw' }),
            mintSoftware: vi.fn().mockResolvedValue({ txid: 'software' }),
        });
        const { result } = renderActionForm(messaging);
        await waitFor(() => {
            expect(result.current.fromAddress).toEqual(selected);
            expect(result.current.isWatcherMode).toBe(walletMode === 'watcher');
        });

        await act(async () => {
            await result.current.submit({
                params: { tick: 'TEST' },
                password: 'secret',
                encoderOpts: { feeRate: 2 },
            });
        });

        expect(messaging[method]).toHaveBeenCalledTimes(1);
        if (method === 'buildActionPsbtRequest') {
            expect(messaging[method]).toHaveBeenCalledWith(expect.objectContaining({
                chainId: CHAIN,
                actionData: { action: 'MINT', params: { tick: 'TEST' } },
                encoderOpts: { feeRate: 2 },
            }));
        } else {
            expect(messaging[method]).toHaveBeenCalledWith(expect.objectContaining({
                walletId: 'wallet-1',
                chainId: CHAIN,
                from: expect.objectContaining({ addressId: ADDRESS.id }),
            }));
        }
    });

    it('adds the armed encoding to the watcher compose request once', async () => {
        publishWalletModes({ wallets: [{ id: 'wallet-1', walletMode: 'watcher' }], activeWalletId: 'wallet-1' });
        const messaging = baseMessaging({
            buildActionPsbtRequest: vi.fn().mockResolvedValue({ psbt: 'aa' }),
        });
        const { result } = renderActionForm(messaging);
        await waitFor(() => expect(result.current.fromAddress).toEqual(ADDRESS));
        const key = advancedKey({ formKey: 'mint-form', chainId: CHAIN, address: ADDRESS.address });
        updateAdvanced(key, {
            shown: { rbf: false, coins: false, change: false, encoding: true },
            encoding: 'P2WSH',
        });
        armAdvanced('mint-form');

        await act(async () => {
            await result.current.submit({ params: { tick: 'TEST' }, encoderOpts: { feeRate: 2 } });
        });

        expect(messaging.buildActionPsbtRequest).toHaveBeenCalledWith(expect.objectContaining({
            encoderOpts: { feeRate: 2, encoding: 'P2WSH' },
        }));
        resetAdvancedStore();
    });
});

describe('useLastView', () => {
    function args(overrides = {}) {
        return {
            walletId: 'wallet-1',
            currentView: 'home',
            onResume: vi.fn(),
            onResumeParams: vi.fn(),
            ...overrides,
        };
    }

    it('ignores unsupported routes from browser history', () => {
        const options = args();
        renderHook(() => useLastView(options));

        act(() => {
            window.dispatchEvent(new PopStateEvent('popstate', {
                state: { xcRoute: { walletId: 'wallet-1', view: 'wallet-secrets', params: null } },
            }));
        });
        expect(options.onResume).not.toHaveBeenCalled();

        act(() => {
            window.dispatchEvent(new PopStateEvent('popstate', {
                state: { xcRoute: { walletId: 'wallet-1', view: 'history', params: null } },
            }));
        });
        expect(options.onResumeParams).toHaveBeenCalledWith('history', null);
        expect(options.onResume).toHaveBeenCalledWith('history', { source: 'history' });
    });

    it('lands an open transaction route on Home with no interruption note after the session ends', () => {
        const onResume = vi.fn();
        localStorage.setItem('xchain.broadcastQueue', '{"entries":["signed-send"]}');
        const { rerender } = renderHook(
            ({ currentView, sessionActive }) => useLastView(args({ currentView, onResume, sessionActive })),
            { initialProps: { currentView: 'home', sessionActive: true } },
        );

        rerender({ currentView: 'history', sessionActive: true });
        expect(readLastViewRoute('wallet-1')).toEqual({ view: 'history', params: null });
        rerender({ currentView: 'send', sessionActive: true });
        expect(readLastViewRoute('wallet-1')).toBeNull();

        // The session ends while Send shows its form or its result, then an unlock.
        rerender({ currentView: 'home', sessionActive: false });
        rerender({ currentView: 'home', sessionActive: true });
        expect(readLastViewRoute('wallet-1')).toBeNull();
        expect(takeInterruptedView('wallet-1')).toBeNull();
        expect(localStorage.getItem('xchain.broadcastQueue'))
            .toBe('{"entries":["signed-send"]}');

        rerender({ currentView: 'cross-chain-swap', sessionActive: true });
        expect(readLastViewRoute('wallet-1')).toBeNull();
        expect(takeInterruptedView('wallet-1')).toBeNull();
    });
});

describe('useViewportClamp', () => {
    it('measures on open, remeasures on resize, and clears its shift on close', () => {
        Object.defineProperty(document.documentElement, 'clientWidth', {
            configurable: true,
            value: 320,
        });
        let renderedLeft = -20;
        const element = {
            getBoundingClientRect: vi.fn(() => ({ left: renderedLeft, width: 100 })),
        };
        const { result, rerender } = renderHook(
            ({ open }) => useViewportClamp(open),
            { initialProps: { open: false } },
        );
        result.current.ref.current = element;

        rerender({ open: true });
        expect(result.current.style).toEqual({ transform: 'translateX(32px)' });

        renderedLeft = 12;
        act(() => { window.dispatchEvent(new Event('resize')); });
        expect(result.current.style).toEqual({ transform: 'translateX(32px)' });

        rerender({ open: false });
        expect(result.current.style).toBeUndefined();
    });
});

describe('useAutoLock', () => {
    it('uses the latest callback and becomes inert when disabled', async () => {
        vi.useFakeTimers();
        const first = vi.fn();
        const latest = vi.fn();
        const { result, rerender } = renderHook(
            ({ onLock, enabled }) => useAutoLock(onLock, { idleMs: 1000, tickMs: 100, enabled }),
            { initialProps: { onLock: first, enabled: true } },
        );

        rerender({ onLock: latest, enabled: true });
        await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
        expect(first).not.toHaveBeenCalled();
        expect(latest).toHaveBeenCalledTimes(1);

        rerender({ onLock: latest, enabled: false });
        await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
        expect(latest).toHaveBeenCalledTimes(1);
        expect(result.current()).toBe(false);
    });
});

describe('useAutoLockPolicy', () => {
    it('keeps the foreground policy armed when backstop reporting throws synchronously', async () => {
        vi.useFakeTimers();
        const messaging = {
            getSettings: vi.fn().mockResolvedValue({ autolockMinutes: 5 }),
            lockWallet: vi.fn().mockResolvedValue({ locked: true }),
            reportAutoLock: vi.fn(() => { throw new Error('unsupported'); }),
        };
        const { result } = renderHook(() => useAutoLockPolicy({
            sessionState: 'unlocked',
            activeWalletId: 'wallet-1',
        }), { wrapper: messagingWrapper(messaging, 'popup') });

        await flushMicrotasks();
        expect(result.current).toMatchObject({
            armed: true,
            idleMs: 5 * 60 * 1000,
            minutes: 5,
        });
        expect(messaging.reportAutoLock).toHaveBeenCalled();
    });
});
