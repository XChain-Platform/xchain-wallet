// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Recovery for a lazy chunk that failed to load. JavaScript is only ever
// fetched at its bare URL with the page's integrity pin, and never executed
// here: a chunk that passes its pin is loaded by a guarded page reload, so a
// chunk whose bytes fail the pin can never run.
//
// Two kinds of importer share Vite's page-level preloadError event. A route
// screen renders under a RouteErrorBoundary, so its importer claims the
// failure and the boundary shows the in-app card. Any failure no importer
// claims (a locale dictionary, for one) ends on the full-page load error.

import { lazy } from 'react';
import { CHUNK_RETRY_DELAYS_MS } from './retryablePromise.js';

const CHUNK_RELOAD_KEY = 'xc:chunk-reload';
const CHUNK_RELOAD_WINDOW_MS = 60_000;
const waitFor = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs));

/** The failures noted in this task, waiting for a route importer to claim them. */
const unclaimedFailures = [];

/** Pull the failed chunk's URL out of whatever Vite reported. */
export function failedChunkUrl(error) {
    const candidates = [error?.url, error?.message, error?.stack, String(error || '')];
    for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const match = candidate.match(/(?:https?:\/\/|\/)[^\s"'`]+?\.(?:m?js|css)(?:\?[^\s"'`]*)?/i);
        if (match) return match[0].replace(/[),.;]+$/, '');
    }
    return null;
}

/** Return the page's integrity pin for a chunk, or fail closed on a missing pin. */
function chunkIntegrity(chunkUrl) {
    const map = document.querySelector('script[type="importmap"]');
    if (!map) return null;
    try {
        const integrity = JSON.parse(map.textContent || '{}').integrity || {};
        for (const [key, pin] of Object.entries(integrity)) {
            if (new URL(key, document.baseURI).href === chunkUrl) return pin;
        }
    } catch { /* reject malformed import maps below */ }
    throw new Error('Refusing to retry a JavaScript chunk without an integrity pin');
}

/** Refuse a second reload for the same chunk during one recovery window. */
function recentlyReloaded(chunkUrl) {
    try {
        const record = JSON.parse(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 'null');
        return record?.url === chunkUrl && Date.now() - record.time < CHUNK_RELOAD_WINDOW_MS;
    } catch {
        return true;
    }
}

/** Record a reload guard, returning false when storage is unavailable. */
function rememberReload(chunkUrl) {
    try {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, JSON.stringify({ url: chunkUrl, time: Date.now() }));
        return true;
    } catch {
        return false;
    }
}

/**
 * Resolve a reported failure to the same-origin bare URL it may be retried
 * at, with the integrity pin a JavaScript chunk must match.
 */
function pinnedChunkTarget(payload) {
    const chunkUrl = failedChunkUrl(payload);
    if (!chunkUrl) throw payload || new Error('Failed chunk URL unavailable');
    const bareUrl = new URL(chunkUrl, location.href);
    if (bareUrl.origin !== location.origin) {
        throw new Error('Refusing to retry a chunk from another origin');
    }
    bareUrl.search = '';
    bareUrl.hash = '';
    const isJavaScript = /\.m?js$/i.test(bareUrl.pathname);
    return { href: bareUrl.href, isJavaScript, integrity: isJavaScript ? chunkIntegrity(bareUrl.href) : null };
}

/**
 * Fetch a failed chunk once without executing it. JavaScript goes to its bare
 * URL with its pin, so the browser refuses bytes that do not match. A
 * stylesheet runs no code and is fetched under a fresh query.
 */
async function checkChunkOnce(target, attempt) {
    let response;
    if (target.isJavaScript) {
        const options = { cache: 'reload', credentials: 'same-origin' };
        if (target.integrity) options.integrity = target.integrity;
        response = await fetch(target.href, options);
    } else {
        const retryUrl = new URL(target.href);
        retryUrl.searchParams.set('xchain-preload-retry', String(attempt + 1));
        response = await fetch(retryUrl, { cache: 'no-store' });
    }
    if (!response.ok) throw new Error(`Chunk retry returned HTTP ${response.status}`);
}

/**
 * Check a failed chunk after each backoff and reload once it passes. Rejects
 * with the last failure when every attempt fails or no retry is allowed.
 */
export async function recoverFailedChunk(payload, { delays = CHUNK_RETRY_DELAYS_MS, wait = waitFor } = {}) {
    const target = pinnedChunkTarget(payload);
    if (recentlyReloaded(target.href)) throw new Error('Chunk reload already attempted');
    let lastError = payload;
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
        await wait(delays[attempt]);
        try {
            await checkChunkOnce(target, attempt);
            if (!rememberReload(target.href)) throw new Error('Chunk reload guard unavailable');
            location.reload();
            return;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

/**
 * Record a failure for the importer whose promise Vite is about to settle.
 * The importer runs in this task's microtasks, so an entry still unclaimed
 * when the next task starts belongs to no route screen and is dropped.
 */
export function noteChunkFailure(payload) {
    const failure = { payload, claimed: false, settled: false };
    unclaimedFailures.push(failure);
    setTimeout(() => {
        failure.settled = true;
        const index = unclaimedFailures.indexOf(failure);
        if (index >= 0) unclaimedFailures.splice(index, 1);
    }, 0);
    return failure;
}

/**
 * Resolve whether a route importer claimed a noted failure. A recovery that
 * fails before the importer has run waits one task for it.
 */
export async function chunkFailureClaimed(failure) {
    if (!failure.settled) await waitFor(0);
    return failure.claimed;
}

/**
 * Check a claimed route chunk once at its pinned URL and reload only when it
 * passes. A failing pin rejects, so the route card stays on screen.
 */
async function retryRouteChunk(failure) {
    const target = pinnedChunkTarget(failure?.payload);
    await checkChunkOnce(target, 0);
    if (recentlyReloaded(target.href) || !rememberReload(target.href)) {
        throw new Error('Chunk reload already attempted');
    }
    location.reload();
}

/**
 * Pass a route module through, or claim the failure behind a module Vite
 * resolved to undefined after the page handler refused its chunk. The thrown
 * error tells the route boundary this was a chunk load and carries the one
 * retry it may run.
 */
export function requireRouteModule(module) {
    if (module != null) return module;
    const claimed = unclaimedFailures.splice(0);
    for (const failure of claimed) failure.claimed = true;
    const failure = claimed.at(-1) || null;
    const error = new Error('Route chunk did not load');
    error.name = 'ChunkLoadError';
    error.retryLoad = () => retryRouteChunk(failure);
    throw error;
}

/** A lazy component from one named export of a module. */
export const lazyExport = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));

/**
 * A lazy route screen. A chunk the page refuses becomes a ChunkLoadError for
 * the screen's RouteErrorBoundary, which shows its in-app card.
 */
export const lazyRoute = (load, name) => lazyExport(() => load().then(requireRouteModule), name);
