// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Browser Back follows route history while Android Back directly dispatches
// through the same overlay and route handlers as the visible controls.

import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act, waitFor } from '@testing-library/react';
import { PageHeader } from '../../../packages/core/src/ui/PageHeader.jsx';
import {
    isBareSentinel,
    registerBackHandler,
    resetBackStackForTests,
    setRouteHistoryManaged,
    takeSentinelForRoute,
    useNativeBackRoot,
} from '../../../packages/core/src/ui/backStack.js';

const settle = () => new Promise((resolve) => { setTimeout(resolve, 25); });
const armed = () => Boolean(window.history.state && window.history.state.xcBack);
let nativeBack;
let capacitorApp;
/** A system Back press: pop one history entry and let popstate land. */
async function pressBack() {
    const popped = new Promise((resolve) => {
        window.addEventListener('popstate', resolve, { once: true });
    });
    window.history.back();
    await popped;
}

function swipeBackFromIOS() {
    window.dispatchEvent(new Event('xchain:native-edge-back'));
}

function NativeBackRoot() {
    useNativeBackRoot();
    return null;
}

beforeEach(() => {
    resetBackStackForTests();
    window.history.replaceState(null, '');
    capacitorApp = {
        addListener: vi.fn((event, listener) => {
            expect(event).toBe('backButton');
            nativeBack = listener;
            return { remove: vi.fn() };
        }),
        minimizeApp: vi.fn().mockResolvedValue(undefined),
    };
    globalThis.Capacitor = { Plugins: { App: capacitorApp } };
});

afterEach(async () => {
    cleanup();
    await settle();
    resetBackStackForTests();
    delete globalThis.Capacitor;
    vi.restoreAllMocks();
});

function ConfirmStep() {
    const [draft, setDraft] = useState('12.50');
    const [confirming, setConfirming] = useState(false);
    return (
        <>
            <PageHeader
                title={confirming ? 'Confirm send' : 'Send'}
                onBack={() => setConfirming(false)}
            />
            {confirming ? (
                <output>Confirm {draft}</output>
            ) : (
                <>
                    <input aria-label="Amount" value={draft} onChange={(event) => setDraft(event.target.value)} />
                    <button type="button" onClick={() => setConfirming(true)}>Review</button>
                </>
            )}
        </>
    );
}

describe('back stack', () => {
    it('requires a second native Back press to minimize from Home', async () => {
        vi.spyOn(Date, 'now')
            .mockReturnValueOnce(10_000)
            .mockReturnValueOnce(11_000);
        render(<><NativeBackRoot /><PageHeader title="Home" /></>);
        await settle();
        expect(capacitorApp.addListener).toHaveBeenCalledTimes(1);

        nativeBack({ canGoBack: false });
        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
        nativeBack({ canGoBack: false });

        expect(capacitorApp.minimizeApp).toHaveBeenCalledTimes(1);
    });

    it('uses available app history before considering a Home exit', async () => {
        const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => {});
        render(<><NativeBackRoot /><PageHeader title="Home" /></>);
        await settle();

        nativeBack({ canGoBack: true });

        expect(historyBack).toHaveBeenCalledTimes(1);
        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('does not minimize when an empty handler stack is not the Home root', async () => {
        render(<PageHeader title="Unlock" />);
        await settle();

        nativeBack({ canGoBack: false });
        nativeBack({ canGoBack: false });

        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('expires the first Home Back press after the exit window', async () => {
        let now = 10_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        render(<><NativeBackRoot /><PageHeader title="Home" /></>);
        await settle();

        nativeBack({ canGoBack: false });
        now = 12_001;
        nativeBack({ canGoBack: false });

        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('preserves a confirm step draft when native Back returns to its form', async () => {
        setRouteHistoryManaged(true);
        const historyBack = vi.spyOn(window.history, 'back');
        render(<ConfirmStep />);
        fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '21.75' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review' }));
        expect(screen.getByText('Confirm 21.75')).toBeInTheDocument();

        act(() => swipeBackFromIOS());

        expect(screen.getByLabelText('Amount')).toHaveValue('21.75');
        expect(historyBack).not.toHaveBeenCalled();
    });

    it('routes an iOS edge swipe from a pushed screen to its parent', () => {
        function Routes() {
            const [route, setRoute] = useState('details');
            return route === 'details' ? (
                <PageHeader title="Details" onBack={() => setRoute('parent')} />
            ) : <PageHeader title="Parent" />;
        }
        render(<Routes />);

        act(() => swipeBackFromIOS());

        expect(screen.getByRole('heading', { name: 'Parent' })).toBeInTheDocument();
        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('ignores an iOS edge swipe on the lock screen', () => {
        const unlockedBack = vi.fn();
        const view = render(<PageHeader title="Details" onBack={unlockedBack} />);
        view.rerender(<PageHeader title="Unlock" />);

        swipeBackFromIOS();

        expect(screen.getByRole('heading', { name: 'Unlock' })).toBeInTheDocument();
        expect(unlockedBack).not.toHaveBeenCalled();
        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('ignores an iOS edge swipe while signing disables Back', () => {
        const onBack = vi.fn();
        render(<PageHeader title="Signing" onBack={onBack} backDisabled />);

        swipeBackFromIOS();

        expect(onBack).not.toHaveBeenCalled();
        expect(capacitorApp.minimizeApp).not.toHaveBeenCalled();
    });

    it('dispatches native Back to an overlay even when a route registers later', async () => {
        const route = vi.fn();
        const overlay = vi.fn();
        const offOverlay = registerBackHandler(overlay, 'overlay');
        const offRoute = registerBackHandler(route, 'route');

        nativeBack({ canGoBack: true });

        expect(overlay).toHaveBeenCalledTimes(1);
        expect(route).not.toHaveBeenCalled();
        offOverlay();
        offRoute();
    });

    it('leaves the history alone while nothing can go back', async () => {
        const push = vi.spyOn(window.history, 'pushState');
        render(<PageHeader title="Home" />);
        await settle();
        expect(push).not.toHaveBeenCalled();
        expect(armed()).toBe(false);
    });

    it('arms one sentinel when a screen has a back action, and Back runs it', async () => {
        const onBack = vi.fn();
        render(<PageHeader title="Receive" onBack={onBack} />);
        await settle();
        expect(armed()).toBe(true);

        await pressBack();
        expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('re-arms after a Back press when the screen can still go back', async () => {
        const onBack = vi.fn();
        render(<PageHeader title="Settings" onBack={onBack} />);
        await waitFor(() => expect(armed()).toBe(true));
        await pressBack();
        await waitFor(() => expect(armed()).toBe(true));
        await pressBack();
        expect(onBack).toHaveBeenCalledTimes(2);
    });

    it('removes the sentinel when the user gets home by an on-screen control', async () => {
        const onBack = vi.fn();
        const view = render(<PageHeader title="Receive" onBack={onBack} />);
        await settle();
        view.rerender(<PageHeader title="Home" />);
        await settle();
        expect(armed()).toBe(false);
        // Taking our own sentinel back out is not a Back press.
        expect(onBack).not.toHaveBeenCalled();
    });

    it('waits for its own Back to land before arming a sentinel for a new overlay', async () => {
        // A header menu closes and the command palette it opened registers
        // while the menu sentinel's Back is still in flight.
        setRouteHistoryManaged(true);
        const closeMenu = registerBackHandler(() => {});
        await settle();
        expect(armed()).toBe(true);
        closeMenu();
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        const closePalette = registerBackHandler(() => {});
        await settle();
        expect(window.history.state).toEqual({ xcBack: true });
        closePalette();
        await settle();
    });

    it('lets a route opened from an overlay take its sentinel instead of popping the route', async () => {
        setRouteHistoryManaged(true);
        window.history.replaceState({ xcRoute: { view: 'home' } }, '');
        const closePalette = registerBackHandler(() => {});
        await settle();
        expect(isBareSentinel(window.history.state)).toBe(true);
        // The palette runs History: the route snapshot replaces the sentinel slot.
        window.history.replaceState({ ...window.history.state, xcRoute: { view: 'history' } }, '');
        takeSentinelForRoute();
        closePalette();
        await settle();
        expect(window.history.state.xcRoute).toEqual({ view: 'history' });
    });

    it('never pops a route snapshot pushed over its sentinel', async () => {
        setRouteHistoryManaged(true);
        window.history.replaceState({ xcRoute: { view: 'home' } }, '');
        const closePalette = registerBackHandler(() => {});
        await settle();
        window.history.pushState({ xcBack: true, xcRoute: { view: 'history' } }, '');
        closePalette();
        await settle();
        expect(window.history.state.xcRoute).toEqual({ view: 'history' });
    });

    it('does not touch the history when one back screen replaces another', async () => {
        const first = vi.fn();
        const second = vi.fn();
        const view = render(<PageHeader key="a" title="Menu" onBack={first} />);
        await settle();
        const push = vi.spyOn(window.history, 'pushState');
        const back = vi.spyOn(window.history, 'back');
        view.rerender(<PageHeader key="b" title="Addresses" onBack={second} />);
        await settle();
        expect(push).not.toHaveBeenCalled();
        expect(back).not.toHaveBeenCalled();

        back.mockRestore();
        await pressBack();
        expect(second).toHaveBeenCalledTimes(1);
        expect(first).not.toHaveBeenCalled();
    });

    it('follows the newest onBack without re-registering on every render', async () => {
        const stale = vi.fn();
        const fresh = vi.fn();
        const view = render(<PageHeader title="Send" onBack={stale} />);
        await settle();
        const push = vi.spyOn(window.history, 'pushState');
        view.rerender(<PageHeader title="Send" onBack={fresh} />);
        await settle();
        expect(push).not.toHaveBeenCalled();
        await pressBack();
        expect(fresh).toHaveBeenCalledTimes(1);
        expect(stale).not.toHaveBeenCalled();
    });

    it('swallows a Back press while the back button is disabled', async () => {
        const onBack = vi.fn();
        render(<PageHeader title="Sending" onBack={onBack} backDisabled />);
        await settle();
        await pressBack();
        expect(onBack).not.toHaveBeenCalled();
        // Still armed: the next press is also ours, not an exit.
        await waitFor(() => expect(armed()).toBe(true));
    });

    it('runs the most recently registered handler', async () => {
        const under = vi.fn();
        const over = vi.fn();
        const offUnder = registerBackHandler(under);
        const offOver = registerBackHandler(over);
        await settle();
        await pressBack();
        expect(over).toHaveBeenCalledTimes(1);
        expect(under).not.toHaveBeenCalled();
        offOver();
        await settle();
        await pressBack();
        expect(under).toHaveBeenCalledTimes(1);
        offUnder();
    });

    it('sends Escape only to the top overlay', () => {
        const under = vi.fn();
        const over = vi.fn();
        const offUnder = registerBackHandler(under);
        const offOver = registerBackHandler(over);

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(over).toHaveBeenCalledTimes(1);
        expect(under).not.toHaveBeenCalled();

        offOver();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(under).toHaveBeenCalledTimes(1);
        offUnder();
    });

    it('does not turn Escape into route navigation', () => {
        const overlayBack = vi.fn();
        const routeBack = vi.fn();
        const unregisterOverlay = registerBackHandler(overlayBack);
        const unregister = registerBackHandler(routeBack, 'route');
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(overlayBack).toHaveBeenCalledTimes(1);
        expect(routeBack).not.toHaveBeenCalled();
        unregister();
        unregisterOverlay();
    });

    it('keeps the sentinel while a reload is starting so the reload is not superseded', async () => {
        const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => {});
        const unregister = registerBackHandler(() => {});
        await settle();
        expect(armed()).toBe(true);

        // A reload begins with beforeunload; the overlay that asked for it
        // unmounts in the same tick.
        window.dispatchEvent(new Event('beforeunload'));
        unregister();
        await settle();

        expect(historyBack).not.toHaveBeenCalled();
    });

    it('retires the sentinel once an unload that never completed has passed its grace', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => {});
            const unregister = registerBackHandler(() => {});
            await vi.advanceTimersByTimeAsync(10);
            expect(armed()).toBe(true);

            window.dispatchEvent(new Event('beforeunload'));
            unregister();
            await vi.advanceTimersByTimeAsync(10);
            expect(historyBack).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(2100);
            expect(historyBack).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
