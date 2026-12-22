// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Rolling-limit coverage: when an account's recorded history starts, and when
// it first spans the limit's whole window. Until then the wallet cannot tell
// how much the agent already spent inside the window, so it refuses to sign.

const HOUR_MS = 3600 * 1000;

/** Preview reason for a request that waits only for the first full window. */
export const WINDOW_HISTORY_PENDING = 'WINDOW_HISTORY_PENDING';

/** Thrown while the recorded history is shorter than the rolling window. */
export class WindowHistoryPendingError extends Error {
    /** @param {number} readyAt  epoch-ms the first full window completes */
    constructor(readyAt) {
        super('window coverage does not span the configured duration');
        this.name = 'WindowHistoryPendingError';
        this.code = WINDOW_HISTORY_PENDING;
        this.readyAt = readyAt;
    }
}

/**
 * When approvals start again for a window load that failed only because the
 * first full window is still filling, or null for every other failure.
 *
 * @param {any} err
 * @returns {number | null}
 */
export function historyReadyAt(err) {
    for (const e of [err, err?.cause]) {
        if (e?.code === WINDOW_HISTORY_PENDING && Number.isFinite(e.readyAt)) return e.readyAt;
    }
    return null;
}

/**
 * The start of recorded history after a cap is removed or added. Never earlier
 * than a time already on the record: a clock set back for the edit would
 * otherwise backdate the history and clear the wait once it is put right.
 *
 * @param {{ coverageStart?: number | null, lastSeen?: number } | null | undefined} window
 * @param {number} now
 * @returns {number}
 */
export function restartedCoverageStart(window, now) {
    return Math.max(now, ...[window?.coverageStart, window?.lastSeen].filter(Number.isFinite));
}

/**
 * How long saving a rolling limit of `hours` would pause approvals, in ms:
 * one full window when the account has no limit now, the missing part when the
 * window gets longer, 0 when the edit pauses nothing.
 *
 * @param {{ policy?: any, window?: any } | null | undefined} account  the stored account
 * @param {number} hours
 * @param {number} now
 * @returns {number}
 */
export function savePauseMs(account, hours, now) {
    if (!account || !Number.isFinite(hours) || hours <= 0) return 0;
    const oldHours = account.policy?.maxPerWindow?.hours;
    const window = account.window;
    let start;
    if (!Number.isFinite(oldHours) || oldHours <= 0) {
        start = restartedCoverageStart(window, now);
    } else {
        // A limit whose window was never written has nothing to wait for.
        if (hours <= oldHours || !window) return 0;
        start = window.coverageStart === undefined ? now - oldHours * HOUR_MS : window.coverageStart;
        if (!Number.isFinite(start)) return 0;
    }
    return Math.max(0, start + hours * HOUR_MS - now);
}
