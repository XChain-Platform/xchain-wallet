// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Describes a dispenser's tokens as for sale, never as locked.

const ACTIONS = new Set(['DISPENSER', 'BATCH']);

const CREATE = /^((?:\d+\. )?Create dispenser(?: on [^:]+)?): lock (.+?), give (.+?) per (.+)$/gm;

const LABELS = new Map([
    ['Escrow (locked)', 'Amount for sale'],
    ['Refill escrow by', 'More for sale'],
]);

const WARNINGS = [
    [
        'Cancelling a dispenser returns the remaining escrow to the owner',
        'Cancelling a dispenser returns what is still for sale to the owner',
    ],
    ['Escrow amount is not positive.', 'Amount for sale is not positive.'],
    [
        'Escrow is smaller than a single fill, so the dispenser will never dispense.',
        'Less is for sale than one fill, so the dispenser will never dispense.',
    ],
];

const sentence = (text) => text.replace(CREATE, '$1: put $2 up for sale, $3 for $4 each');

const warning = (text) => WARNINGS.reduce((out, [from, to]) => out.replace(from, to), text);

function row(detail) {
    const label = String(detail?.label ?? '');
    if (LABELS.has(label.trim())) return { ...detail, label: label.replace(label.trim(), LABELS.get(label.trim())) };
    if (/^Step \d+$/.test(label)) return { ...detail, value: sentence(String(detail.value ?? '')) };
    return detail;
}

/**
 * Reword the SDK's dispenser description. Only the sentences and row names the
 * SDK writes are touched; a memo or any other entered value passes unchanged.
 *
 * @param {object | null} decoded
 * @param {{ action?: string } | null} parsed
 * @returns {object | null}
 */
export function withDispenserSaleDescriptions(decoded, parsed) {
    if (!decoded || !ACTIONS.has(String(parsed?.action || '').toUpperCase())) return decoded;
    return {
        ...decoded,
        ...(typeof decoded.summary === 'string' && { summary: sentence(decoded.summary) }),
        ...(Array.isArray(decoded.details) && { details: decoded.details.map(row) }),
        ...(Array.isArray(decoded.warnings) && { warnings: decoded.warnings.map((text) => warning(String(text))) }),
    };
}

/**
 * Reword a dispenser check's diagnostic, the only checks that name an escrow.
 *
 * @param {string} message
 * @returns {string}
 */
export function dispenserFindingWords(message) {
    return message
        .replace('does not cover the escrow (', 'does not cover the amount for sale (')
        .replace('which cannot hold escrow;', 'which cannot hold a token top-up;');
}
