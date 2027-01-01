// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Names the ownership an action moves and every address it pays, from the action
// string. A BATCH keeps its numbered list, with these words inside the
// step they belong to.

import { neutralizeControlText } from '../shared/utils/textHardening.js';
import { formatWithThousands } from '../shared/utils/amountFormat.js';
import { MAX_TICKER_LENGTH } from '../shared/utils/tickerGrammar.js';
import { withReceivers } from './receiverDescription.js';
import { readSignedActions } from './signedActionFields.js';

// The describer's warnings about a dispenser that gives no amount.
const DISPENSER_AMOUNT_WARNINGS = Object.freeze({
    'Per-fill amount is not positive.': 'GIVE_AMOUNT',
    'Amount for sale is not positive.': 'GIVE_ESCROW',
});
const UNREAD_STEP = /^(?:Command \d+ could not be decoded\b|Unknown command$)/;

const clean = (value) => neutralizeControlText(String(value ?? '').trim(), { maxLength: MAX_TICKER_LENGTH });
const isYes = (value) => Number(value) === 1;
// SWEEP moves ownerships unless its field says 0 (xchain-indexer actions/sweep/validate.js).
const isYesByDefault = (value) => clean(value) === '' || isYes(value);

function dispenserPrice(fields) {
    if (clean(fields.ORACLE_ADDRESS)) return `an oracle-priced ${clean(fields.FIAT_CODE) || 'fiat'} amount`;
    if (clean(fields.FIAT_AMOUNT)) return `${clean(fields.FIAT_AMOUNT)} ${clean(fields.FIAT_CODE)}`.trim();
    return `${clean(fields.GET_AMOUNT) || '?'} ${clean(fields.GET_TICK) || clean(fields.GET_COIN) || '?'}`;
}

function dispenserSentence(fields, described, { chain, isOwn }) {
    const payee = clean(fields.GET_ADDRESS);
    const paidTo = payee && !isOwn(payee) ? `, paid to ${payee}` : '';
    if (!isYes(fields.GIVE_OWNERSHIP)) return paidTo ? `${described || `Create dispenser${chain}`}${paidTo}` : null;
    // The described sentence carries resolved names and grouped amounts.
    const [, tick, price] = /: put .+ up for sale, \S+ (\S+) for (.+) each$/.exec(described) || [];
    return `Sell ownership of ${tick || clean(fields.GIVE_TICK) || '?'} for ${price || dispenserPrice(fields)}${chain}${paidTo}`;
}

function issueSentence(fields, described, { chain, source }) {
    const receiver = clean(fields.TRANSFER);
    if (!receiver) return null;
    const kept = receiver === source;
    // A new token of the address that issues it needs no word on its owner.
    if (kept ? described.startsWith('Create token ') : described.startsWith('Transfer ownership of ')) return described;
    const tick = clean(fields.TICK) || '?';
    const base = kept
        ? `Keep ownership of ${tick} at your own address`
        : `Transfer ownership of ${tick} to ${receiver}`;
    const alone = Object.entries(fields)
        .every(([name, value]) => name === 'TICK' || name === 'TRANSFER' || name === 'MEMO' || clean(value) === '');
    if (alone) return `${base}${chain}`;
    const supply = clean(fields.MAX_SUPPLY);
    if (supply) return `${base}, with max supply ${formatWithThousands(supply) || supply}${chain}`;
    return `${base} and change its settings${chain}`;
}

function tradeSentence(action, fields, described, { chain }) {
    const [, terms] = /: (give ownership of .+)$/.exec(described) || [];
    const price = isYes(fields.GET_OWNERSHIP)
        ? `ownership of ${clean(fields.GET_TICK) || '?'}`
        : `${clean(fields.GET_AMOUNT) || '?'} ${clean(fields.GET_TICK) || clean(fields.GET_COIN) || '?'}`;
    return `Create ${action.toLowerCase()}${chain}: ${terms || `give ownership of ${clean(fields.GIVE_TICK) || '?'} for ${price}`}`;
}

/**
 * The sentence for one action, or null to keep the described one.
 */
function actionSentence({ action, version, fields }, described, context) {
    if (action === 'DISPENSER' && version === 0) return dispenserSentence(fields, described, context);
    if (action === 'ISSUE') return issueSentence(fields, described, context);
    if ((action === 'ORDER' || action === 'SWAP') && isYes(fields.GIVE_OWNERSHIP)) {
        return tradeSentence(action, fields, described, context);
    }
    if (action === 'SWEEP' && isYesByDefault(fields.OWNERSHIPS)) {
        return described.startsWith('Sweep ') && /\bownerships\b/.test(described)
            ? described
            : `Sweep ownerships of every token${context.chain} to ${clean(fields.DESTINATION)}`;
    }
    return null;
}

const sameRows = (a, b) => a.length === b.length && a.every((row, index) => row === b[index]);

function describeBatch(decoded, legs, context) {
    const lines = String(decoded.summary || '').split('\n');
    const [, chain = ''] = /^Batch of (?:\d+ )?actions?( on .+?)?:?$/.exec(lines[0]) || [];
    const details = Array.isArray(decoded.details) ? decoded.details.slice() : [];
    let changed = false;
    legs.forEach((leg, index) => {
        const number = index + 1;
        const row = details.findIndex((detail) => detail?.label === `Step ${number}`);
        if (row < 0) return;
        const described = String(details[row].value || '');
        const next = details.findIndex((detail, at) => at > row && /^Step \d+$/.test(String(detail?.label)));
        const rows = details.slice(row + 1, next < 0 ? details.length : next);
        const stated = withReceivers(leg, actionSentence(leg, described, { ...context, chain }) || described, rows, {
            source: context.source, indent: '  ',
        });
        if (!sameRows(stated.rows, rows)) {
            changed = true;
            details.splice(row + 1, rows.length, ...stated.rows);
        }
        const { sentence } = stated;
        if (sentence === described) return;
        changed = true;
        details[row] = { ...details[row], value: sentence };
        const line = lines.findIndex((text) => text.startsWith(`${number}. `));
        if (line > 0) lines[line] = `${number}. ${sentence}`;
    });
    return changed ? { ...decoded, summary: lines.join('\n'), details } : decoded;
}

const isPositive = (value) => Number(clean(value)) > 0;

// An ownership sale has no amount to give, so a warning about one stays only
// when another dispenser of the same request is the reason for it.
function withoutSaleWarnings(decoded, actions) {
    const creates = actions.filter(({ action, version }) => action === 'DISPENSER' && version === 0);
    if (!Array.isArray(decoded.warnings) || !creates.some(({ fields }) => isYes(fields.GIVE_OWNERSHIP))) return decoded;
    const untrue = (warning) => Object.hasOwn(DISPENSER_AMOUNT_WARNINGS, warning) && creates.every(({ fields }) => (
        isYes(fields.GIVE_OWNERSHIP) || isPositive(fields[DISPENSER_AMOUNT_WARNINGS[warning]])
    ));
    const warnings = decoded.warnings.filter((warning) => !untrue(warning));
    return warnings.length === decoded.warnings.length ? decoded : { ...decoded, warnings };
}

/**
 * The decoded description with the ownership it moves and every other payee
 * stated. A description that already says it all is returned as it is.
 *
 * @template {{ summary?: string, details?: Array<{ label: string, value: string }>, warnings?: string[] }|null|undefined} T
 * @param {T} decoded
 * @param {unknown} actionString  the action string that is signed
 * @param {{ source?: string|null, ownAddresses?: Iterable<string>|null }} [wallet]  the address that acts, and the wallet's addresses
 * @returns {T}
 */
export function withOwnershipDescription(decoded, actionString, { source = null, ownAddresses = null } = {}) {
    if (!decoded) return decoded;
    const { batch, actions } = readSignedActions(actionString);
    if (actions.length === 0) return decoded;
    const own = new Set([source, ...(ownAddresses || [])].filter(Boolean));
    const context = { source, isOwn: (address) => own.has(address) };
    const described = withoutSaleWarnings(decoded, actions);
    if (batch) return describeBatch(described, actions, context);
    const lines = String(described.summary || '').split('\n');
    const [, chain = ''] = /^(?:Create dispenser|Configure token \S+|Transfer ownership of \S+ to \S+|Create token \S+(?: with max supply \S+)?)( on .+?)?(?:: put .+ up for sale, .+)?$/
        .exec(lines[0]) || [];
    const worded = ['DISPENSER', 'ISSUE'].includes(actions[0].action)
        ? actionSentence(actions[0], lines[0], { ...context, chain })
        : null;
    const details = Array.isArray(described.details) ? described.details : [];
    const { sentence, rows } = withReceivers(actions[0], worded || lines[0], details, { source });
    if (sentence === lines[0] && sameRows(rows, details)) return described;
    return { ...described, summary: [sentence, ...lines.slice(1)].join('\n'), details: rows };
}

/**
 * True when a BATCH's description has one readable row for every step of the
 * string, and for no other.
 *
 * @param {{ details?: Array<{ label: string, value: string }> }|null|undefined} decoded
 * @param {unknown} actionString  the action string that is signed
 * @returns {boolean}
 */
export function namesEveryBatchStep(decoded, actionString) {
    const { batch, actions } = readSignedActions(actionString);
    const steps = (Array.isArray(decoded?.details) ? decoded.details : [])
        .filter((detail) => /^Step \d+$/.test(String(detail?.label)));
    return batch && actions.length > 0 && steps.length === actions.length
        && steps.every((step, index) => step.label === `Step ${index + 1}`
            && Boolean(clean(step.value)) && !UNREAD_STEP.test(clean(step.value)));
}
