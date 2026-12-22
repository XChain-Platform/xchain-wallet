// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The words for a rolling limit whose first full window is still filling.

import { WINDOW_HISTORY_PENDING, savePauseMs } from '../../cosigner/windowCoverage.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/coSigner.js';

/**
 * A wait as the lock screen writes one: minutes, then hours and minutes, then
 * days and hours from two days. Rounded up, so it never promises too early.
 *
 * @param {number} ms
 * @returns {string}
 */
export function pauseDuration(ms) {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    if (minutes < 60) return t('coSigner.pause.minutes', { count: minutes });
    if (minutes < 48 * 60) {
        const first = t('coSigner.pause.hours', { count: Math.floor(minutes / 60) });
        const rest = minutes % 60;
        return rest > 0 ? t('coSigner.pause.pair', { first, second: t('coSigner.pause.minutes', { count: rest }) }) : first;
    }
    const hours = Math.ceil(minutes / 60);
    const first = t('coSigner.pause.days', { count: Math.floor(hours / 24) });
    const rest = hours % 24;
    return rest > 0 ? t('coSigner.pause.pair', { first, second: t('coSigner.pause.hours', { count: rest }) }) : first;
}

/**
 * Why a request cannot be approved yet and when it can, or null when the
 * preview was not refused for that reason.
 *
 * @param {{ policyReason?: string | null, windowReadyAt?: number | null } | null | undefined} preview
 * @param {number} [now]
 * @returns {string | null}
 */
export function coSignPauseText(preview, now = Date.now()) {
    if (preview?.policyReason !== WINDOW_HISTORY_PENDING || !Number.isFinite(preview.windowReadyAt)) return null;
    return t('coSigner.pause.why', { time: pauseDuration(preview.windowReadyAt - now) });
}

/**
 * The Edit rules line shown before a save that pauses approvals, or null.
 *
 * @param {object | null | undefined} account  the stored account; none while a new one is being made
 * @param {{ windowEnabled?: boolean, windowHours?: string }} draft
 * @param {number} [now]
 * @returns {string | null}
 */
export function savePauseText(account, draft, now = Date.now()) {
    const ms = draft?.windowEnabled ? savePauseMs(account, Number(draft.windowHours), now) : 0;
    return ms > 0 ? t('coSigner.pause.beforeSave', { time: pauseDuration(ms) }) : null;
}
