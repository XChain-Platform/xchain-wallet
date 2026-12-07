// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
    dispatchWatchOpenOnPhone,
    listenWatchOpenOnPhone,
} from '../../../packages/web/src/watchOpenOnPhone.js';

describe('watch open on phone event', () => {
    it('opens a request through its phone route and notifies the active listener', () => {
        const target = new EventTarget();
        const openRequest = vi.fn();
        const stop = listenWatchOpenOnPhone(target, (parsed) => {
            if (parsed.kind === 'request') openRequest(parsed.id);
        });

        expect(dispatchWatchOpenOnPhone(target, '/request/request-01')).toBe(true);
        expect(openRequest).toHaveBeenCalledOnce();
        expect(openRequest).toHaveBeenCalledWith('request-01');

        stop();
        dispatchWatchOpenOnPhone(target, '/asset/bitcoin-mainnet:BTC');
        expect(openRequest).toHaveBeenCalledOnce();
    });

    it('does not call the request route for other or invalid routes', () => {
        const target = new EventTarget();
        const openRequest = vi.fn();

        listenWatchOpenOnPhone(target, (parsed) => {
            if (parsed.kind === 'request') openRequest(parsed.id);
        });
        dispatchWatchOpenOnPhone(target, '/asset/bitcoin-mainnet:BTC');
        dispatchWatchOpenOnPhone(target, '/settings/watch');
        expect(openRequest).not.toHaveBeenCalled();
    });

    it('ignores invalid targets and handlers', () => {
        const target = new EventTarget();
        const navigate = vi.fn();
        listenWatchOpenOnPhone(target, navigate);

        expect(dispatchWatchOpenOnPhone(null, '/request/request-01')).toBe(false);
        expect(listenWatchOpenOnPhone(null, navigate)).toBeTypeOf('function');
        expect(listenWatchOpenOnPhone(target, null)).toBeTypeOf('function');
        dispatchWatchOpenOnPhone(target, '/settings/watch');
        expect(navigate).not.toHaveBeenCalled();
    });
});

describe('phone watch intent wiring', () => {
    const source = readFileSync(resolve(process.cwd(), 'packages/web/src/hostBridge.js'), 'utf8');

    it('installs the listener and clears a dismissed pending request', () => {
        expect(source).toContain('listenWatchOpenOnPhone(globalThis, ({ kind, id }) => {');
        expect(source).toContain("notificationService?._handleDeliveryAction({ id, action: 'openOnPhone' });");
        expect(source).toContain('{ clearPendingRequest, resendWatchArtwork, startWatchHost }');
        expect(source).toMatch(/markRead: \(id\) => \{\s+clearPendingRequest\(id\);/);
    });

    it('sends the watch its icons again when its app reports in or asks for a refresh', () => {
        expect(source).toContain('onWatchState: () => resendWatchArtwork(),');
        expect(source).toMatch(/refresh: \(\) => \{\n[^\n]*HOME_BALANCES_PUBLISHED_EVENT[^\n]*\n\s+resendWatchArtwork\(\);/);
    });
});
