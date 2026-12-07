// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export const RECENT_ERRORS_LIMIT = 50;
const ERROR_MESSAGE_LIMIT = 500;

/**
 * @typedef {Object} DiagnosticError
 * @property {string} at
 * @property {string} kind
 * @property {string} message
 * @property {string} [phase]
 */

/**
 * @param {{ capacity?: number }} [opts]
 */
export function createErrorRingBuffer(opts = {}) {
    const capacity = Math.max(1, Math.floor(opts.capacity ?? RECENT_ERRORS_LIMIT));
    /** @type {DiagnosticError[]} */
    const entries = [];
    return {
        /**
         * @param {unknown} err
         * @param {string} [phase]
         */
        record(err, phase) {
            const message = err && err.message ? String(err.message) : String(err);
            const kind = err && err.name ? String(err.name) : 'Error';
            entries.push({
                at: new Date().toISOString(),
                kind,
                message: message.slice(0, ERROR_MESSAGE_LIMIT),
                ...(phase ? { phase } : {}),
            });
            while (entries.length > capacity) entries.shift();
        },
        /** @returns {DiagnosticError[]} */
        list() {
            return entries.slice();
        },
        clear() {
            entries.length = 0;
        },
    };
}

/**
 * @param {{ addEventListener?: Function, removeEventListener?: Function } | null | undefined} target
 * @param {{ record: (err: unknown, phase?: string) => void }} buffer
 * @returns {() => void}
 */
export function installShellErrorCapture(target, buffer) {
    if (!target || typeof target.addEventListener !== 'function' || !buffer) {
        return () => {};
    }
    const onError = (ev) => {
        try { buffer.record(ev?.error ?? ev?.message ?? 'Error', 'error'); } catch { /* never throw from a crash hook */ }
    };
    const onRejection = (ev) => {
        try { buffer.record(ev?.reason ?? 'unhandledrejection', 'unhandledrejection'); } catch { /* never throw from a crash hook */ }
    };
    target.addEventListener('error', onError);
    target.addEventListener('unhandledrejection', onRejection);
    return () => {
        target.removeEventListener?.('error', onError);
        target.removeEventListener?.('unhandledrejection', onRejection);
    };
}
