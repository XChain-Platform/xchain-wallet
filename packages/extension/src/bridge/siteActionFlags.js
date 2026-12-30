// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The yes/no fields of a site's action request.

import {
    isAbsent,
    isPlainYesNo,
    unclearFlagInActionString,
    yesNoFieldsOf,
} from '../../../core/src/site_request/yesNoFields.js';
import { normalizeSiteActionField } from './siteActionParams.js';

// The transfer form of SWEEP accepts true, false, 0, 1 and the text '1'.
const isTransferYesNo = (value) => typeof value === 'boolean'
    || value === 0 || value === 1 || value === '1';

/**
 * The first yes/no field of a site request that is not exactly 0 or 1, or null.
 * A field left out or empty keeps its default. A BATCH is read leg by leg.
 *
 * @param {string} actionName
 * @param {object} params
 * @param {{ transferForm?: boolean }} [opts]  transferForm: the SWEEP the wallet composes itself
 * @returns {string|null}
 */
export function unclearFlagInParams(actionName, params, { transferForm = false } = {}) {
    if (params === null || typeof params !== 'object') return null;
    if (String(actionName).trim().toUpperCase() === 'BATCH') {
        for (const text of Object.values(params).flat(Infinity)) {
            const found = typeof text === 'string' ? unclearFlagInActionString(`BATCH|0|${text}`) : null;
            if (found) return found;
        }
        return null;
    }
    const flags = yesNoFieldsOf(actionName);
    if (flags.length === 0) return null;
    const accepts = transferForm
        ? (value) => value === undefined || value === null || isTransferYesNo(value)
        : (value) => isAbsent(value) || isPlainYesNo(value);
    for (const key in params) {
        if (flags.includes(normalizeSiteActionField(key)) && !accepts(params[key])) return key;
    }
    return null;
}
