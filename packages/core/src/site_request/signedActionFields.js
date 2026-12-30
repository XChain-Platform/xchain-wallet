// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Reads the yes/no, ownership and receiver fields out of an action string, BATCH
// legs included. Values come back as written.
//
// Only the formats the approval screen words itself are listed. Each entry
// repeats the protocol's own field order; signedRequestFacts.test.js holds it to the SDK.

export const SIGNED_FIELD_FORMATS = Object.freeze({
    ADDRESS: {
        0: 'VERSION|FEE_PREFERENCE|REQUIRE_MEMO|DISPENSER_PREFERENCE|MEMO',
        1: 'VERSION|CONTROLLER|ACTION_CLASS|COOLDOWN_BLOCKS|UNBIND|MEMO',
    },
    DEPLOY: {
        0: 'VERSION|CODE_ENCODING|GAS_LIMIT|...CONSTRUCTOR_PARAMS',
        1: 'VERSION|CODE_ENCODING|GAS_LIMIT|CONSTRUCTOR_PARAMS|COOLDOWN_BLOCKS|SLASH_DESTINATION',
        2: 'VERSION|CODE_HASH|GAS_LIMIT|...CONSTRUCTOR_PARAMS',
        3: 'VERSION|CODE_HASH|GAS_LIMIT|CONSTRUCTOR_PARAMS|COOLDOWN_BLOCKS|SLASH_DESTINATION',
    },
    DISPENSER: {
        0: 'VERSION|GIVE_COIN|GIVE_TICK|GIVE_AMOUNT|GIVE_OWNERSHIP|GIVE_ESCROW|GET_COIN|GET_TICK|GET_AMOUNT|GET_ADDRESS|FIAT_CODE|FIAT_AMOUNT|ORACLE_ADDRESS|EXPIRATION|ALLOW_LIST|BLOCK_LIST|MEMO',
    },
    ISSUE: {
        0: 'VERSION|TICK|MAX_SUPPLY|MAX_MINT|DECIMALS|DESCRIPTION|MINT_SUPPLY|TRANSFER|TRANSFER_SUPPLY|LOCK_MAX_SUPPLY|LOCK_MAX_MINT|LOCK_DESCRIPTION|LOCK_SLEEP|LOCK_CALLBACK|CALLBACK_BLOCK|CALLBACK_TICK|CALLBACK_AMOUNT|ALLOW_LIST|BLOCK_LIST|MINT_ADDRESS_MAX|MINT_START_BLOCK|MINT_STOP_BLOCK|LOCK_MINT|LOCK_MINT_SUPPLY|MEMO',
        3: 'VERSION|TICK|LOCK_MAX_SUPPLY|LOCK_MAX_MINT|LOCK_DESCRIPTION|LOCK_SLEEP|LOCK_CALLBACK|LOCK_MINT|LOCK_MINT_SUPPLY|MEMO',
        6: 'VERSION|TICK|CONTROLLER|ACTION_CLASS|COOLDOWN_BLOCKS|UNBIND|MEMO',
        7: 'VERSION|TICK|BRIDGE_CHAINS|MIN_DEPTH|LOCK_BRIDGE|MEMO',
    },
    ORDER: {
        0: 'VERSION|GIVE_COIN|GIVE_TICK|GIVE_AMOUNT|GIVE_OWNERSHIP|GET_COIN|GET_TICK|GET_AMOUNT|GET_OWNERSHIP|GET_ADDRESS|EXPIRATION|ALLOW_LIST|BLOCK_LIST|MEMO',
    },
    SWAP: {
        0: 'VERSION|GIVE_COIN|GIVE_TICK|GIVE_AMOUNT|GIVE_OWNERSHIP|GET_COIN|GET_TICK|GET_AMOUNT|GET_OWNERSHIP|GET_ADDRESS|EXPIRATION|ALLOW_LIST|BLOCK_LIST|MEMO',
    },
    SWEEP: {
        0: 'VERSION|DESTINATION|BALANCES|OWNERSHIPS|ORDERS|SWAPS|DISPENSERS|MEMO',
    },
    VOTE: {
        0: 'VERSION|TICK|END_BLOCK|OPTIONS|MAX_SELECTIONS|TALLY_MODE|WEIGHT_MODE|QUORUM|MIN_VOTERS|MIN_VOTE_BALANCE|DECIDE_THRESHOLD|QUESTION|DEPOSIT|CALLBACK_CONTRACT|CALLBACK_METHOD|CALLBACK_PARAMS|CALLBACK_ON|GAS_ESCROW|CALLBACK_DELAY_BLOCKS',
    },
});

// The version as the network takes it: 0 for an empty one, else its integer.
function versionOf(segment) {
    const text = String(segment ?? '').trim().replace(/["']/g, '');
    if (text === '') return 0;
    const version = Number.parseInt(text);
    return Number.isInteger(version) ? version + 0 : null;
}

// An older ISSUE carries no version: its first value is the ticker.
function startsWithoutVersion(action, segment) {
    const text = String(segment ?? '').trim();
    return action === 'ISSUE' && text !== '' && (text.length > 2 || !Number.isFinite(Number(text)));
}

const SHORT_NAMES = Object.freeze({
    ADDR: 'ADDRESS', TRANSFER: 'SEND', DROP: 'AIRDROP', CAST: 'BROADCAST', MSG: 'MESSAGE',
});

// The action as the network dispatches it: capitals, short name expanded.
function actionNameOf(segment) {
    const name = String(segment ?? '').trim().toUpperCase();
    return Object.hasOwn(SHORT_NAMES, name) ? SHORT_NAMES[name] : name;
}

function readOne(text) {
    const segments = String(text).split('|');
    const action = actionNameOf(segments[0]);
    let values = segments.slice(1);
    if (startsWithoutVersion(action, values[0])) values = ['0', ...values];
    const version = versionOf(values[0]);
    const formats = Object.hasOwn(SIGNED_FIELD_FORMATS, action) ? SIGNED_FIELD_FORMATS[action] : null;
    const format = formats && Object.hasOwn(formats, String(version)) ? formats[version] : null;
    const fields = {};
    if (format) {
        format.split('|').forEach((name, index) => {
            if (name.startsWith('...')) fields[name.slice(3)] = values.slice(index);
            else if (name !== 'VERSION') fields[name] = values[index] ?? '';
        });
    }
    return { action, version, fields };
}

/**
 * Every action a string carries, in order: one entry, or one per BATCH leg.
 * `fields` is empty for a format that holds nothing listed above.
 *
 * @param {unknown} actionString
 * @returns {{ batch: boolean, actions: Array<{ action: string, version: number|null, fields: Record<string, string|string[]> }> }}
 */
export function readSignedActions(actionString) {
    if (typeof actionString !== 'string' || actionString.trim() === '') return { batch: false, actions: [] };
    const segments = actionString.split('|');
    if (actionNameOf(segments[0]) !== 'BATCH') return { batch: false, actions: [readOne(actionString)] };
    return {
        batch: true,
        actions: segments.slice(2).join('|').split(';').filter((leg) => leg.trim() !== '').map(readOne),
    };
}
