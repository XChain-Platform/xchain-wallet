// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The popup wakes a stopped service worker when it starts the wallet import,
// so the worker's start runs alongside the wallet bundle instead of after it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const walletImported = vi.fn();
const MAIN = '../../../packages/extension/src/popup/main.jsx';
const BOOT = '../../../packages/extension/src/popup/boot.js';

function fakeChrome({ lastError, throws = false } = {}) {
    const sendMessage = vi.fn((message, callback) => {
        if (throws) throw new Error('Extension context invalidated.');
        runtime.lastError = lastError;
        callback(undefined);
        runtime.lastError = undefined;
    });
    const runtime = { sendMessage, lastError: undefined };
    return { runtime };
}

describe('boot.js', () => {
    let readyState;

    beforeEach(() => {
        vi.resetModules();
        walletImported.mockClear();
        // Each test evaluates a fresh boot.js and a fresh stand-in wallet entry.
        vi.doMock(MAIN, () => {
            walletImported();
            return {};
        });
        readyState = 'loading';
        vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
        globalThis.chrome = fakeChrome();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        delete globalThis.chrome;
    });

    it('wakes the worker after the load event, with the wallet import, never before', async () => {
        vi.useFakeTimers();
        await import(BOOT);

        expect(globalThis.chrome.runtime.sendMessage).not.toHaveBeenCalled();
        expect(walletImported).not.toHaveBeenCalled();

        readyState = 'complete';
        window.dispatchEvent(new Event('load'));
        expect(globalThis.chrome.runtime.sendMessage).not.toHaveBeenCalled();

        await vi.runAllTimersAsync();
        await vi.waitFor(() => expect(walletImported).toHaveBeenCalledTimes(1));
        expect(globalThis.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
        expect(globalThis.chrome.runtime.sendMessage.mock.calls[0][0]).toEqual({ type: 'session.status' });
    });

    it('wakes the worker at once when the page has already loaded', async () => {
        readyState = 'complete';
        await import(BOOT);

        expect(globalThis.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(walletImported).toHaveBeenCalledTimes(1));
    });

    it('reads lastError so a worker that cannot answer yet logs nothing', async () => {
        readyState = 'complete';
        let read = false;
        globalThis.chrome.runtime.sendMessage = vi.fn((message, callback) => {
            Object.defineProperty(globalThis.chrome.runtime, 'lastError', {
                configurable: true,
                get() { read = true; return { message: 'Could not establish connection.' }; },
            });
            callback(undefined);
        });
        await import(BOOT);

        expect(globalThis.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
        expect(read).toBe(true);
    });

    it.each([
        ['refuses the send', () => fakeChrome({ throws: true })],
        ['has no runtime', () => ({})],
        ['has no sendMessage', () => ({ runtime: {} })],
    ])('still loads the wallet when the extension %s', async (_name, makeChrome) => {
        readyState = 'complete';
        globalThis.chrome = makeChrome();
        await import(BOOT);

        await vi.waitFor(() => expect(walletImported).toHaveBeenCalledTimes(1));
    });
});
