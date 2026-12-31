// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Reads a composed action string with the SDK's own parser, for the approval
// screen.

import { parse } from 'xchain-sdk/src/decoder/parse.js';
import FormatSelector from 'xchain-sdk/src/protocol/format_selector.js';

// A market action names each side's coin, and that side's ticker is empty when
// it is the coin itself (the SDK's market_coin_fields.js).
const COIN_OF_TICK = Object.freeze({ GIVE_TICK: 'GIVE_COIN', GET_TICK: 'GET_COIN' });
const FILLED_COINS = Object.values(COIN_OF_TICK);

const NOT_THESE_FIELDS = 'the action does not have the given fields';

const isEmpty = (value) => value === undefined || value === null || value === ''
    || (Array.isArray(value) && value.length === 0);

/**
 * The string the SDK composes for a single SEND or a SWEEP, whose only cast
 * field is AMOUNT.
 *
 * @param {'SEND' | 'SWEEP'} action
 * @param {Record<string, unknown>} fields   UPPER_SNAKE names
 * @returns {string}
 */
export function composeTransferString(action, fields) {
    const cast = { ...fields };
    if (cast.AMOUNT !== undefined) cast.AMOUNT = wireNumber(cast.AMOUNT);
    return FormatSelector.serialize(action, FormatSelector.select(action, cast).version, cast);
}

/**
 * The parsed action. Throws when the string, or any command of a BATCH, can't be read.
 *
 * @param {string} actionString
 */
export function readActionString(actionString) {
    const read = parse(actionString, { validate: false });
    const failed = read.ok ? read.commands?.find((command) => !command.ok) : read;
    if (failed) throw Object.assign(new Error(`the action could not be read (${failed.code})`), { code: failed.code });
    return read;
}

/**
 * Throws unless the parsed action is `action` with exactly `fields`
 * (UPPER_SNAKE names).
 *
 * @param {ReturnType<typeof readActionString>} read
 * @param {string} action
 * @param {Record<string, unknown>} fields
 */
export function assertReadsAs(read, action, fields) {
    if (read?.action !== action) throw new Error(NOT_THESE_FIELDS);
    const params = read.params;
    const differs = [
        ...Object.keys(fields).filter((name) => !isEmpty(fields[name]) && !(name === 'VERSION'
            ? Number(fields[name]) === read.version
            : sameValue(name, fields[name], params))),
        ...Object.keys(params).filter((name) => !isEmpty(params[name]) && isEmpty(fields[name])
            && !FILLED_COINS.includes(name)),
    ];
    if (differs.length > 0) throw new Error(NOT_THESE_FIELDS);
}

/**
 * The parsed action in the shape the describers and the approval screen read:
 * its version, the fields it carries, and a BATCH's commands one by one.
 *
 * @param {ReturnType<typeof readActionString>} read
 * @returns {Record<string, any>}
 */
export function shownActionParams(read) {
    return {
        VERSION: String(read.version),
        ...Object.fromEntries(Object.entries(read.params).filter(([, value]) => !isEmpty(value))),
        ...(read.commands
            ? { COMMANDS: read.commands.map((command) => ({ action: command.action, params: shownActionParams(command) })) }
            : {}),
    };
}

function sameValue(name, value, params) {
    const read = params[name];
    // A rest field spends one wire segment per item.
    if (Array.isArray(read)) return segments([value].flat()) === segments(read);
    const text = String(value).trim();
    if (text === String(read ?? '').trim()) return true;
    if (Array.isArray(value)) return JSON.stringify(value) === read;
    if (isEmpty(read)) return COIN_OF_TICK[name] !== undefined && text.toUpperCase() === params[COIN_OF_TICK[name]];
    if (FILLED_COINS.includes(name)) return text.toUpperCase() === read;
    return wireNumber(value) === read;
}

// The SDK's canonical spelling of a number (utils/utility/number_format.js
// wireNumberString), without the math library behind it: no exponent, no needless
// zeros. Any other text is returned as it is.
function wireNumber(value) {
    const text = String(value).trim();
    const match = /^(-?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d{1,3}))?$/i.exec(text);
    if (!match) return String(value);
    const [, sign, whole = '', decimals = '', bare = '', exponent = '0'] = match;
    let digits = whole + decimals + bare;
    let point = whole.length + Number(exponent);
    if (point < 0) {
        digits = '0'.repeat(-point) + digits;
        point = 0;
    }
    digits = digits.padEnd(point, '0');
    let end = digits.length;
    while (end > point && digits[end - 1] === '0') end -= 1;
    const integer = String(BigInt(digits.slice(0, point) || '0'));
    return sign + integer + (end > point ? `.${digits.slice(point, end)}` : '');
}

function segments(items) {
    return items.map((item) => String(item ?? '')).join('|')
        .split('|').map((part) => part.trim()).join('|')
        .replace(/\|+$/, '');
}
