// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// A lazy route chunk that fails its integrity pin, driven through the real
// page-level preload handler in main.jsx, the real lazyRoute wrapper and the
// real route boundary inside the shell outlet.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShellRouteOutlet } from '../../../packages/core/src/shared/components/ShellRouteOutlet.jsx';
import { lazyRoute } from '../../../packages/web/src/chunkRecovery.js';

vi.mock('../../../packages/core/src/registry/index.js', () => ({ defaultRegistry: () => ({}) }));
vi.mock('../../../packages/core/src/registry/remote.js', () => ({
    syncChainRegistryFromHub: () => Promise.resolve({ ok: true }),
}));
vi.mock('../../../packages/web/src/App.jsx', () => ({ App: () => null }));
vi.mock('../../../packages/web/src/platform/webviewFloor.js', () => ({
    checkWebViewFloor: () => ({ usable: true, stale: false, missing: [], chromium: 130 }),
    floorFailureMessage: () => '',
    floorStaleMessage: () => '',
}));
vi.mock('../../../packages/web/src/storage/nativeVault.js', () => ({
    BROKEN_SHELL_MESSAGE: '',
    hasNativeVault: () => false,
    nativeShellIsBroken: () => false,
}));
vi.mock('../../../packages/web/src/storage/nativeKdfProvider.js', () => ({ installNativeKdfProvider: () => {} }));
vi.mock('../../../packages/web/src/platform/keyboardViewport.js', () => ({ installKeyboardViewport: () => {} }));
vi.mock('../../../packages/web/src/errorCapture.js', () => ({ installShellErrorCapture: () => {} }));

const PIN = 'sha384-pinned';
const LOAD_ERROR_TITLE = 'XChain Wallet could not finish loading';
const CARD_TITLE = "This screen couldn't be loaded";
let realLocation;
let reload;
let fetchMock;
let consoleError;
const preventExpectedError = (event) => event.preventDefault();

/** Vite's preload error hook: report the failure, and swallow it once a listener handled it. */
function handlePreloadError(error) {
    const event = new Event('vite:preloadError', { cancelable: true });
    event.payload = error;
    window.dispatchEvent(event);
    if (!event.defaultPrevented) throw error;
}

/**
 * Stand in for Vite's preload helper with its promise shape:
 * deps.then(() => baseModule().catch(handlePreloadError)), so the importer
 * settles as many microtasks after the event as it does in a real build.
 */
function refusedChunkImport(path, imports) {
    return () => Promise.resolve([]).then(() => {
        imports.push(path);
        const failed = Promise.reject(
            new TypeError(`Failed to fetch dynamically imported module: ${location.origin}${path}`),
        );
        return failed.catch(handlePreloadError);
    });
}

function Shell({ Screen }) {
    const [route, setRoute] = useState('history');
    return (
        <div>
            <nav aria-label="Wallet sections">Sidebar</nav>
            <ShellRouteOutlet routeKey={route} onHome={() => setRoute('home')}>
                {route === 'history' ? <Screen /> : <h1>Wallet Home</h1>}
            </ShellRouteOutlet>
        </div>
    );
}

function pinChunk(path) {
    document.head.innerHTML = '<script type="importmap">'
        + `{"integrity":{"${path}":"${PIN}"}}</script>`;
}

function loadErrorShown() {
    return document.getElementById('xchain-web-root').textContent.includes(LOAD_ERROR_TITLE);
}

beforeAll(async () => {
    document.body.innerHTML = '<div id="xchain-web-root"></div>';
    globalThis.Capacitor = { Plugins: { SplashScreen: { hide: () => Promise.resolve() } } };
    await import('../../../packages/web/src/main.jsx');
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    sessionStorage.clear();
    reload = vi.fn();
    realLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
    const { href, origin } = globalThis.location;
    Object.defineProperty(globalThis, 'location', { configurable: true, value: { href, origin, reload } });
    fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch: integrity mismatch'));
    vi.stubGlobal('fetch', fetchMock);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.addEventListener('error', preventExpectedError);
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    consoleError.mockRestore();
    window.removeEventListener('error', preventExpectedError);
    if (realLocation) Object.defineProperty(globalThis, 'location', realLocation);
});

describe('route chunk that fails its integrity pin', () => {
    it('shows the route card inside the shell, fetches only the pinned URL and never reloads', async () => {
        const path = '/assets/History-a1.js';
        pinChunk(path);
        const imports = [];
        const History = lazyRoute(refusedChunkImport(path, imports), 'History');
        render(<Shell Screen={History} />);
        await act(() => vi.advanceTimersByTimeAsync(7000));

        expect(screen.getByRole('heading', { name: CARD_TITLE })).toBeTruthy();
        expect(screen.getByText("Part of the wallet didn't load correctly. Try again or go to Home.")).toBeTruthy();
        expect(screen.getByRole('navigation', { name: 'Wallet sections' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Go to Home' })).toBeTruthy();
        expect(imports).toEqual([path]);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        for (const [url, options] of fetchMock.mock.calls) {
            expect(url).toBe(`${location.origin}${path}`);
            expect(options).toEqual({ cache: 'reload', credentials: 'same-origin', integrity: PIN });
        }
        expect(reload).not.toHaveBeenCalled();
        expect(loadErrorShown()).toBe(false);
    });

    it('re-fetches only the pinned URL on Try Again and keeps the same card when the pin still fails', async () => {
        const path = '/assets/History-a2.js';
        pinChunk(path);
        const imports = [];
        const History = lazyRoute(refusedChunkImport(path, imports), 'History');
        render(<Shell Screen={History} />);
        await act(() => vi.advanceTimersByTimeAsync(7000));
        fetchMock.mockClear();

        for (let round = 1; round <= 2; round += 1) {
            fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
            await act(() => vi.advanceTimersByTimeAsync(10));
            expect(fetchMock).toHaveBeenCalledTimes(round);
            expect(fetchMock).toHaveBeenLastCalledWith(
                `${location.origin}${path}`,
                { cache: 'reload', credentials: 'same-origin', integrity: PIN },
            );
            expect(screen.getByRole('heading', { name: CARD_TITLE })).toBeTruthy();
            expect(screen.getByRole('button', { name: 'Try Again' }).disabled).toBe(false);
        }
        expect(imports).toEqual([path]);
        expect(reload).not.toHaveBeenCalled();
        expect(loadErrorShown()).toBe(false);
    });

    it('goes Home from the card without reloading', async () => {
        const path = '/assets/History-a3.js';
        pinChunk(path);
        const History = lazyRoute(refusedChunkImport(path, []), 'History');
        render(<Shell Screen={History} />);
        await act(() => vi.advanceTimersByTimeAsync(7000));

        fireEvent.click(screen.getByRole('button', { name: 'Go to Home' }));
        expect(screen.getByRole('heading', { name: 'Wallet Home' })).toBeTruthy();
        expect(screen.queryByRole('heading', { name: CARD_TITLE })).toBeNull();
        expect(reload).not.toHaveBeenCalled();
    });

    it('reloads once from Try Again only after the pinned chunk passes', async () => {
        const path = '/assets/History-a4.js';
        pinChunk(path);
        const History = lazyRoute(refusedChunkImport(path, []), 'History');
        render(<Shell Screen={History} />);
        await act(() => vi.advanceTimersByTimeAsync(7000));
        fetchMock.mockReset();
        fetchMock.mockResolvedValue({ ok: true, status: 200 });

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await act(() => vi.advanceTimersByTimeAsync(10));
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(reload).toHaveBeenCalledOnce();

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await act(() => vi.advanceTimersByTimeAsync(10));
        expect(reload).toHaveBeenCalledOnce();
    });

    it('imports no chunk under a computed URL anywhere in the recovery path', () => {
        for (const file of ['packages/web/src/main.jsx', 'packages/web/src/chunkRecovery.js']) {
            const source = readFileSync(resolve(file), 'utf8');
            expect(source).not.toMatch(/import\(\s*\/\*\s*@vite-ignore/);
            expect(source).not.toMatch(/import\(\s*[a-zA-Z_$][\w$.]*\s*\)/);
        }
    });

    it('keeps the card, without fetching or reloading, when this chunk was already reloaded once', async () => {
        const path = '/assets/History-a5.js';
        pinChunk(path);
        sessionStorage.setItem('xc:chunk-reload', JSON.stringify({ url: `${location.origin}${path}`, time: Date.now() }));
        const History = lazyRoute(refusedChunkImport(path, []), 'History');
        render(<Shell Screen={History} />);
        await act(() => vi.advanceTimersByTimeAsync(100));

        expect(screen.getByRole('heading', { name: CARD_TITLE })).toBeTruthy();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(loadErrorShown()).toBe(false);
    });

    // Runs after the route cases: an unclaimed failure ends the page, as it always has.
    it('still ends an unclaimed chunk, such as a locale, on the full-page load error', async () => {
        const path = '/assets/index-es.js';
        pinChunk(path);
        const loadLocale = refusedChunkImport(path, []);
        const settled = loadLocale().then((module) => module);
        await act(() => vi.advanceTimersByTimeAsync(7000));

        await expect(settled).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(fetchMock.mock.calls.every(([url]) => url === `${location.origin}${path}`)).toBe(true);
        expect(reload).not.toHaveBeenCalled();
        expect(loadErrorShown()).toBe(true);
    });

    // A fresh page: the previous case left its handler on the full-page error.
    it('ends an unclaimed chunk that cannot be retried on the full-page load error at once', async () => {
        document.body.innerHTML = '<div id="xchain-web-root"></div>';
        vi.resetModules();
        await import('../../../packages/web/src/main.jsx');
        await act(() => vi.advanceTimersByTimeAsync(10));
        const path = '/assets/index-ru.js';
        pinChunk(path);
        sessionStorage.setItem('xc:chunk-reload', JSON.stringify({ url: `${location.origin}${path}`, time: Date.now() }));
        await refusedChunkImport(path, [])();
        await act(() => vi.advanceTimersByTimeAsync(100));

        expect(fetchMock).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(loadErrorShown()).toBe(true);
    });
});
