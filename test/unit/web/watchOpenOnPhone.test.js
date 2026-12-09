// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

import {
    WATCH_OPEN_ON_PHONE_EVENT,
    listenWatchOpenOnPhone,
    parseWatchRoute,
} from '../../../packages/web/src/watchOpenOnPhone.js';

describe('parseWatchRoute', () => {
    it.each([
        ['/asset/BTC:XCHAIN', { kind: 'asset', id: 'BTC:XCHAIN' }],
        ['asset/BTC:XCHAIN', { kind: 'asset', id: 'BTC:XCHAIN' }],
        ['/alerts/notification:tx-confirmed:send-01', { kind: 'alert', id: 'notification:tx-confirmed:send-01' }],
        ['alerts/notification:tx-confirmed:send-01', { kind: 'alert', id: 'notification:tx-confirmed:send-01' }],
        ['/request/request-01', { kind: 'request', id: 'request-01' }],
        ['request/request-01', { kind: 'request', id: 'request-01' }],
    ])('parses %s', (route, expected) => {
        expect(parseWatchRoute(route)).toEqual(expected);
    });

    it.each(['/settings/x', '/asset/', '', 42, undefined])('rejects %s', (route) => {
        expect(parseWatchRoute(route)).toBeNull();
    });
});

describe('listenWatchOpenOnPhone', () => {
    it('delivers each valid route once and stops after removal', () => {
        const target = new EventTarget();
        const onOpen = vi.fn();
        const stop = listenWatchOpenOnPhone(target, onOpen);
        const dispatch = (detail) => target.dispatchEvent(new CustomEvent(WATCH_OPEN_ON_PHONE_EVENT, { detail }));

        dispatch({ route: '/asset/BTC:XCHAIN' });
        dispatch({ route: '/alerts/notification:tx-confirmed:send-01' });
        dispatch({ route: '/settings/x' });
        dispatch(undefined);
        expect(onOpen).toHaveBeenCalledTimes(2);
        expect(onOpen).toHaveBeenNthCalledWith(1, { kind: 'asset', id: 'BTC:XCHAIN' });
        expect(onOpen).toHaveBeenNthCalledWith(2, { kind: 'alert', id: 'notification:tx-confirmed:send-01' });

        stop();
        dispatch({ route: '/request/request-01' });
        expect(onOpen).toHaveBeenCalledTimes(2);
    });
});
