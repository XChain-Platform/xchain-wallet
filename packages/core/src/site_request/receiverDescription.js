// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// States who receives what an action gives, in its sentence and in its rows.

import { ADDRESS_LABEL } from '../shared/utils/confirmStandardModel.js';
import { neutralizeControlText } from '../shared/utils/textHardening.js';

const OTHER_RECEIVER_LABEL = /^(?:address|oracle address|slash destination)$/i;
const OTHER_WHOLE_LABEL = /^(?:step \d+|recipient \d+|sample|(?:constructor )?argument \d+|(?:constructor |callback )?arguments|(?:new )?signing public key)$/i;

// Row labels of an ORDER or SWAP that names its receiver.
const OTHER_PAYEE_LABELS = Object.freeze({ Get: 'Buyer pays', 'Receive address': 'Paid to' });

// Names what a contract starts with, the contract a poll calls and pays, and the
// terms a token is created with, each in a row of its own.
const MORE_ROWS = Object.freeze({
    DEPLOY: Object.freeze([['CONSTRUCTOR_PARAMS', 'Constructor arguments']]),
    ISSUE: Object.freeze([
        ['CALLBACK_BLOCK', 'Callback at block'],
        ['CALLBACK_TICK', 'Callback token'],
        ['CALLBACK_AMOUNT', 'Callback amount'],
        ['ALLOW_LIST', 'Allow list'],
        ['BLOCK_LIST', 'Block list'],
    ]),
    VOTE: Object.freeze([
        ['DEPOSIT', 'Deposit'],
        ['CALLBACK_CONTRACT', 'Callback contract'],
        ['CALLBACK_METHOD', 'Callback method'],
        ['CALLBACK_PARAMS', 'Callback arguments'],
        ['GAS_ESCROW', 'Gas escrow'],
    ]),
});

// The versions whose sentence can end on an address.
const ADDRESS_SENTENCES = Object.freeze({
    DISPENSER: [0], ISSUE: [0], LIST: [3], MESSAGE: [0, 1, 2, 3], MINT: [0], ORDER: [0],
    SEND: [0, 1, 2, 3], SWAP: [0], SWEEP: [0], VOTE: [3], XBRIDGE: [0, 1, 3, 4],
});

const textOf = (value) => neutralizeControlText([value].flat().join(', ').trim());
const labelOf = (row) => String(row?.label ?? '').trim();
const indexWords = (index) => `address index ${index}, which this wallet can't resolve`;

const isReceiverLabel = (label) => ADDRESS_LABEL.test(label) || OTHER_RECEIVER_LABEL.test(label);

/**
 * True for a row that names a receiver, a key or what a contract is called
 * with. The approval screen shows such a row whole.
 *
 * @param {unknown} label
 * @returns {boolean}
 */
export function isShownWhole(label) {
    const text = String(label ?? '').trim();
    return isReceiverLabel(text) || OTHER_WHOLE_LABEL.test(text);
}

// An address can be written as its number on the network (^55). The sentence
// says in words that it is one.
function withIndexWordsInSentence(sentence, { action, version }) {
    if (!Object.hasOwn(ADDRESS_SENTENCES, action) || !ADDRESS_SENTENCES[action].includes(version)) return sentence;
    return sentence.replace(
        /\b(to|for|address) (?:\^|address id )(\d+)(?=$|[\s,])/g,
        (_match, before, index) => `${before} ${indexWords(index)}`,
    );
}

function withIndexWords(row, action, listsAddresses) {
    const label = labelOf(row);
    const value = String(row.value ?? '');
    let next = value;
    if (isReceiverLabel(label)) {
        next = value.replace(/^(?:\^|address id )(\d+)$/, (_match, index) => indexWords(index));
    } else if (/^Recipient \d+$/.test(label)) {
        next = value.replace(/^(\S+ \S+ to )\^(\d+)(?=$| )/, (_match, before, index) => before + indexWords(index));
    } else if (label === 'Sample' && action === 'LIST' && listsAddresses) {
        next = value.split(', ').map((item) => item.replace(/^\^(\d+)$/, 'address index $1')).join(', ');
    }
    return next === value ? row : { ...row, value: next };
}

function missingRows({ action, fields }, rows, indent) {
    const shown = new Set(rows.map((row) => labelOf(row).replace(/^(Constructor argument) \d+$/, '$1s')));
    return (Object.hasOwn(MORE_ROWS, action) ? MORE_ROWS[action] : [])
        .map(([field, label]) => ({ label, value: textOf(fields[field] ?? '') }))
        .filter(({ label, value }) => value !== '' && !shown.has(label))
        .map(({ label, value }) => ({ label: indent + label, value: label === 'Callback contract' ? `#${value}` : value }));
}

/**
 * One action's sentence and rows, with every receiver stated in full.
 *
 * @param {{ action: string, version: number|null, fields: Record<string, any> }} signed
 * @param {string} sentence
 * @param {Array<{ label: string, value: string }>} rows
 * @param {{ source?: string|null, indent?: string }} [context]  the address that signs, and what each row label of this action starts with
 * @returns {{ sentence: string, rows: Array<{ label: string, value: string }> }}
 */
export function withReceivers(signed, sentence, rows, { source = null, indent = '' } = {}) {
    const { action, version, fields } = signed;
    const trade = (action === 'ORDER' || action === 'SWAP') && version === 0;
    const payee = trade ? textOf(fields.GET_ADDRESS ?? '') : '';
    const paysOther = payee !== '' && payee !== source;
    const named = paysOther
        ? rows.map((row) => (Object.hasOwn(OTHER_PAYEE_LABELS, labelOf(row))
            ? { ...row, label: String(row.label).replace(labelOf(row), OTHER_PAYEE_LABELS[labelOf(row)]) }
            : row))
        : rows;
    const listsAddresses = rows.some((row) => labelOf(row) === 'Type' && row.value === 'Address');
    return {
        sentence: withIndexWordsInSentence(paysOther ? `${sentence}, paid to ${payee}` : sentence, signed),
        rows: [...named, ...missingRows(signed, rows, indent)].map((row) => withIndexWords(row, action, listsAddresses)),
    };
}
