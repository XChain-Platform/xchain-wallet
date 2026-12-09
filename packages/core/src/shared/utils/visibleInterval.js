// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/**
 * Run an interval only while the document is visible.
 *
 * Browser visibility and Capacitor pause/resume events both feed the same
 * paused state, so native app backgrounding is covered even when a WebView
 * leaves document.visibilityState unchanged.
 * The callback runs once on resume by default so a screen catches up without
 * waiting for a complete interval.
 *
 * @param {() => void} callback
 * @param {number} delayMs
 * @param {{ document?: Document | null, runOnVisible?: boolean, onHidden?: () => void }} [options]
 * @returns {() => void}
 */
export function startVisibleInterval(callback, delayMs, options = {}) {
    const doc = options.document === undefined
        ? (typeof document === 'undefined' ? null : document)
        : options.document;
    const runOnVisible = options.runOnVisible !== false;
    let timer = null;
    let mobilePaused = false;
    let paused = doc?.visibilityState === 'hidden';

    const clear = () => {
        if (timer === null) return;
        clearInterval(timer);
        timer = null;
    };
    const start = () => {
        if (timer !== null) return;
        timer = setInterval(() => {
            if (doc?.visibilityState === 'hidden') {
                clear();
                return;
            }
            callback();
        }, delayMs);
    };
    const pause = () => {
        const wasPaused = paused;
        paused = true;
        clear();
        if (!wasPaused) options.onHidden?.();
    };
    const resume = () => {
        if (mobilePaused || doc?.visibilityState === 'hidden') return;
        paused = false;
        if (runOnVisible) callback();
        start();
    };
    const sync = () => {
        if (doc?.visibilityState === 'hidden') {
            pause();
            return;
        }
        resume();
    };
    const onPause = () => {
        mobilePaused = true;
        pause();
    };
    const onResume = () => {
        mobilePaused = false;
        resume();
    };

    if (!paused) start();
    doc?.addEventListener?.('visibilitychange', sync);
    doc?.addEventListener?.('pause', onPause);
    doc?.addEventListener?.('resume', onResume);

    return () => {
        paused = true;
        clear();
        doc?.removeEventListener?.('visibilitychange', sync);
        doc?.removeEventListener?.('pause', onPause);
        doc?.removeEventListener?.('resume', onResume);
    };
}

/**
 * Run a serialized async poll while the page or native app is visible.
 * Returning false ends the loop. The first read is immediate by default.
 *
 * @param {() => unknown | Promise<unknown>} callback
 * @param {number | (() => number)} delayMs
 * @param {{ document?: Document | null, runImmediately?: boolean, onHidden?: () => void }} [options]
 * @returns {() => void}
 */
export function startVisiblePoll(callback, delayMs, options = {}) {
    const doc = options.document === undefined
        ? (typeof document === 'undefined' ? null : document)
        : options.document;
    let timer = null;
    let running = false;
    let stopped = false;
    let mobilePaused = false;
    let paused = doc?.visibilityState === 'hidden';

    const clear = () => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
    };
    const visible = () => !paused && !mobilePaused && doc?.visibilityState !== 'hidden';
    const schedule = () => {
        if (stopped || !visible() || timer !== null || running) return;
        const delay = typeof delayMs === 'function' ? delayMs() : delayMs;
        timer = setTimeout(() => {
            timer = null;
            void run();
        }, delay);
    };
    const run = async () => {
        if (stopped || !visible() || running) return;
        running = true;
        let keepGoing = true;
        try {
            keepGoing = await callback() !== false;
        } finally {
            running = false;
            if (keepGoing) schedule();
            else stopped = true;
        }
    };
    const pause = () => {
        const wasPaused = paused;
        paused = true;
        clear();
        if (!wasPaused) options.onHidden?.();
    };
    const resume = () => {
        if (mobilePaused || doc?.visibilityState === 'hidden') return;
        const wasPaused = paused;
        paused = false;
        if (wasPaused) void run();
        else schedule();
    };
    const sync = () => {
        if (doc?.visibilityState === 'hidden') {
            pause();
            return;
        }
        resume();
    };
    const onPause = () => {
        mobilePaused = true;
        pause();
    };
    const onResume = () => {
        mobilePaused = false;
        resume();
    };

    doc?.addEventListener?.('visibilitychange', sync);
    doc?.addEventListener?.('pause', onPause);
    doc?.addEventListener?.('resume', onResume);
    if (!paused && options.runImmediately !== false) void run();
    else if (!paused) schedule();

    return () => {
        stopped = true;
        paused = true;
        clear();
        doc?.removeEventListener?.('visibilitychange', sync);
        doc?.removeEventListener?.('pause', onPause);
        doc?.removeEventListener?.('resume', onResume);
    };
}
