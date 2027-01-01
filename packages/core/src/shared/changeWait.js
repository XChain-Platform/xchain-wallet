// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The one wait for the change of the last transaction on screen in this window.
// The code that waits hands its dialog over here and MessagingProvider draws it,
// so every form shows it the same way and the first load carries no dialog.

/** @type {import('react').ReactNode} */
let shown = null;
const listeners = new Set();

function set(node) {
    shown = node;
    for (const listener of [...listeners]) listener();
}

/**
 * @param {import('react').ReactNode} node
 * @returns {() => void} takes this dialog away again, and only this one
 */
export function showChangeWait(node) {
    set(node);
    return () => { if (shown === node) set(null); };
}

export function currentChangeWait() {
    return shown;
}

export function subscribeChangeWait(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
