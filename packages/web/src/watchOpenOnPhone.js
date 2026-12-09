// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export const WATCH_OPEN_ON_PHONE_EVENT = 'xc:watch-open-on-phone';

export function dispatchWatchOpenOnPhone(target, route) {
    if (typeof target?.dispatchEvent !== 'function') return false;
    target.dispatchEvent(new CustomEvent(WATCH_OPEN_ON_PHONE_EVENT, { detail: { route } }));
    return true;
}

export function parseWatchRoute(route) {
    if (typeof route !== 'string') return null;

    const match = route.match(/^\/?(asset|alerts|request)\/(.+)$/);
    if (!match) return null;

    const [, segment, id] = match;
    const kind = segment === 'alerts' ? 'alert' : segment;
    return { kind, id };
}

export function listenWatchOpenOnPhone(target, onOpen) {
    if (typeof target?.addEventListener !== 'function' || typeof onOpen !== 'function') {
        return () => {};
    }
    const listener = (event) => {
        const parsed = parseWatchRoute(event.detail?.route);
        if (parsed !== null) onOpen(parsed);
    };
    target.addEventListener(WATCH_OPEN_ON_PHONE_EVENT, listener);
    return () => target.removeEventListener(WATCH_OPEN_ON_PHONE_EVENT, listener);
}
