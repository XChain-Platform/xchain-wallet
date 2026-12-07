// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { connectSourcesWith } from './csp.js';

export const BOOT_CSP_SETTINGS_KEY = 'xchain-wallet:boot-csp-settings';
export const ENDPOINT_SAVE_PENDING_KEY = 'xchain-wallet:endpoint-save-pending';
export const ENDPOINT_SAVE_NOTICE_KEY = 'xchain-wallet:endpoint-save-notice';

const ENDPOINT_FIELDS = ['explorerUrl', 'encoderUrl', 'hubUrl'];
const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);

function localStorageIfAvailable() {
    try {
        return globalThis.localStorage;
    } catch {
        return null;
    }
}

function sessionStorageIfAvailable() {
    try {
        return globalThis.sessionStorage;
    } catch {
        return null;
    }
}

function parseStored(storage, key) {
    try {
        const raw = storage?.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function endpointOrigins(endpoint) {
    return ENDPOINT_FIELDS.flatMap((field) => {
        try {
            const url = new URL(endpoint?.[field]);
            return NETWORK_PROTOCOLS.has(url.protocol) ? [url.origin] : [];
        } catch {
            return [];
        }
    });
}

function sourceAllowsOrigin(source, origin, pageOrigin) {
    if (source === "'self'") return origin === pageOrigin;
    if (/^(?:https?|wss?):$/.test(source)) return origin.startsWith(source);
    return source === origin;
}

export function stageEndpointSaveCheck(
    { chainId, previous, changed },
    {
        storage = localStorageIfAvailable(),
        noticeStorage = sessionStorageIfAvailable(),
        pageOrigin = globalThis.location?.origin,
    } = {},
) {
    if (!chainId || !previous || !changed
        || typeof storage?.setItem !== 'function'
        || typeof noticeStorage?.setItem !== 'function') return false;
    const saved = parseStored(storage, BOOT_CSP_SETTINGS_KEY);
    const allowed = connectSourcesWith(customOriginsFromSettings(saved));
    const needsReload = endpointOrigins(changed).some((origin) => (
        !allowed.some((source) => sourceAllowsOrigin(source, origin, pageOrigin))
    ));
    if (!needsReload) return false;
    try {
        storage.setItem(ENDPOINT_SAVE_PENDING_KEY, JSON.stringify({ chainId, previous }));
        return true;
    } catch {
        return false;
    }
}

export function takeEndpointSaveNotice(
    chainId,
    noticeStorage = sessionStorageIfAvailable(),
) {
    const notice = parseStored(noticeStorage, ENDPOINT_SAVE_NOTICE_KEY);
    if (!notice || notice.chainId !== chainId || !Array.isArray(notice.failures)) return null;
    try { noticeStorage?.removeItem(ENDPOINT_SAVE_NOTICE_KEY); } catch { /* best-effort */ }
    return notice.failures;
}

export function clearEndpointSaveCheck(chainId, storage = localStorageIfAvailable()) {
    const pending = parseStored(storage, ENDPOINT_SAVE_PENDING_KEY);
    if (pending?.chainId !== chainId) return false;
    try {
        storage?.removeItem(ENDPOINT_SAVE_PENDING_KEY);
        return true;
    } catch {
        return false;
    }
}

export async function finishEndpointSaveCheck({
    settings,
    chain,
    update,
    check,
    storage = localStorageIfAvailable(),
    noticeStorage = sessionStorageIfAvailable(),
}) {
    const pending = parseStored(storage, ENDPOINT_SAVE_PENDING_KEY);
    if (!pending?.chainId || !pending.previous || typeof update !== 'function' || typeof check !== 'function') {
        return { status: 'none' };
    }
    const candidate = settings?.sdkEndpoints?.[pending.chainId];
    const descriptor = typeof chain === 'function' ? chain(pending.chainId) : chain;
    if (!candidate || !descriptor) return { status: 'pending' };
    const changed = Object.fromEntries(ENDPOINT_FIELDS.map((field) => [
        field,
        candidate[field] !== pending.previous[field] ? candidate[field] : undefined,
    ]));
    const checked = await check({ ...changed, chain: descriptor });
    if (checked.ok) {
        try { storage?.removeItem(ENDPOINT_SAVE_PENDING_KEY); } catch { /* best-effort */ }
        return { status: 'accepted' };
    }

    const notice = { chainId: pending.chainId, failures: checked.failures };
    try {
        noticeStorage?.setItem(ENDPOINT_SAVE_NOTICE_KEY, JSON.stringify(notice));
        storage?.removeItem(ENDPOINT_SAVE_PENDING_KEY);
        await update({ sdkEndpoints: { [pending.chainId]: pending.previous } });
    } catch (error) {
        try {
            storage?.setItem(ENDPOINT_SAVE_PENDING_KEY, JSON.stringify(pending));
            noticeStorage?.removeItem(ENDPOINT_SAVE_NOTICE_KEY);
        } catch { /* best-effort */ }
        throw error;
    }
    return { status: 'restored', failures: checked.failures };
}

/** @param {unknown} settings */
export function customOriginsFromSettings(settings) {
    const endpoints = settings && typeof settings === 'object'
        ? settings.sdkEndpoints
        : null;
    if (!endpoints || typeof endpoints !== 'object' || Array.isArray(endpoints)) return [];

    const origins = [];
    for (const endpoint of Object.values(endpoints)) {
        if (!endpoint || typeof endpoint !== 'object' || endpoint.custom !== true) continue;
        for (const field of ENDPOINT_FIELDS) {
            try {
                const url = new URL(endpoint[field]);
                if (NETWORK_PROTOCOLS.has(url.protocol)) origins.push(url.origin);
            } catch {
                // Invalid saved values cannot widen the policy.
            }
        }
    }
    return [...new Set(origins)];
}

/**
 * Persist only the settings field needed before the encrypted vault unlocks.
 * @param {unknown} settings
 * @param {{ setItem: (key: string, value: string) => void }} storage
 */
export function saveBootCspSettings(settings, storage = localStorageIfAvailable()) {
    try {
        storage.setItem(BOOT_CSP_SETTINGS_KEY, JSON.stringify({
            sdkEndpoints: settings && typeof settings === 'object'
                ? settings.sdkEndpoints
                : {},
        }));
        return true;
    } catch {
        return false;
    }
}

/**
 * Append the restrictive connection policy before the rest of the app loads.
 * @param {{
 *   documentRef?: Document,
 *   storage?: { getItem: (key: string) => string | null },
 * }} [options]
 */
export function appendBootCsp({
    documentRef = globalThis.document,
    storage = localStorageIfAvailable(),
} = {}) {
    if (!documentRef?.head || typeof documentRef.createElement !== 'function') return null;

    let settings = null;
    try {
        const saved = storage?.getItem(BOOT_CSP_SETTINGS_KEY);
        if (saved) settings = JSON.parse(saved);
    } catch {
        settings = null;
    }

    const meta = documentRef.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = `connect-src ${connectSourcesWith(customOriginsFromSettings(settings)).join(' ')}`;
    meta.dataset.xchainBootCsp = '';
    documentRef.head.append(meta);
    return meta;
}

appendBootCsp();
