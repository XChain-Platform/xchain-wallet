// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Yes/no fields of an action. The wallet accepts exactly 0 or 1 in one that is
// filled in.

import { readSignedActions } from './signedActionFields.js';

const SWEEP_FLAGS = Object.freeze(['BALANCES', 'OWNERSHIPS', 'ORDERS', 'SWAPS', 'DISPENSERS']);
const OWNERSHIP_FLAGS = Object.freeze(['GIVE_OWNERSHIP', 'GET_OWNERSHIP']);

/** The yes/no fields of each action that has any. */
export const YES_NO_FIELDS = Object.freeze({
    ADDRESS: Object.freeze(['REQUIRE_MEMO', 'UNBIND']),
    DISPENSER: OWNERSHIP_FLAGS,
    ISSUE: Object.freeze([
        'LOCK_MAX_SUPPLY', 'LOCK_MAX_MINT', 'LOCK_DESCRIPTION', 'LOCK_SLEEP',
        'LOCK_CALLBACK', 'LOCK_MINT', 'LOCK_MINT_SUPPLY', 'LOCK_BRIDGE', 'UNBIND',
    ]),
    ORDER: OWNERSHIP_FLAGS,
    SWAP: OWNERSHIP_FLAGS,
    SWEEP: SWEEP_FLAGS,
});

/** @param {unknown} action @returns {readonly string[]} */
export function yesNoFieldsOf(action) {
    const name = String(action ?? '').trim().toUpperCase();
    return Object.hasOwn(YES_NO_FIELDS, name) ? YES_NO_FIELDS[name] : [];
}

/** True for a field left out or empty, which takes the protocol's default. */
export function isAbsent(value) {
    return value === undefined || value === null || value === '';
}

/** True for exactly 0 or 1, as a number or as that one character. */
export function isPlainYesNo(value) {
    return value === 0 || value === 1 || value === '0' || value === '1';
}

/**
 * The first yes/no field in an action string, BATCH legs included, that holds
 * anything but 0, 1 or nothing. Null when there is none.
 *
 * @param {unknown} actionString
 * @returns {string|null}
 */
export function unclearFlagInActionString(actionString) {
    for (const { action, fields } of readSignedActions(actionString).actions) {
        const found = yesNoFieldsOf(action)
            .find((name) => !isAbsent(fields[name]) && !isPlainYesNo(fields[name]));
        if (found) return found;
    }
    return null;
}

/**
 * The same check for an action decoded out of a transaction, on the string and
 * on the values it was parsed into.
 *
 * @param {{ actionString?: unknown, action?: unknown, params?: object|null }|null|undefined} decoded
 * @returns {boolean}
 */
export function hasUnclearFlag(decoded) {
    if (!decoded) return false;
    if (unclearFlagInActionString(decoded.actionString)) return true;
    return yesNoFieldsOf(decoded.action).some((name) => {
        const value = decoded.params?.[name];
        return !isAbsent(value) && !isPlainYesNo(value);
    });
}

/**
 * A `psbt.parse` answer whose action has an unclear yes/no field, answered as
 * an action that could not be read. Every other answer is returned as it is.
 *
 * @template {{ action?: any, actionDecodeReason?: string|null }|null|undefined} T
 * @param {T} parsed
 * @returns {T}
 */
export function withReadableFlags(parsed) {
    if (!hasUnclearFlag(parsed?.action)) return parsed;
    return { ...parsed, action: null, actionDecodeReason: 'PARAM_INVALID' };
}
