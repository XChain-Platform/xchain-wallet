// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const REFUSED_FIELDS = ['legs', 'prebuiltPsbt', 'utxos', 'customOutputs', 'encoding'];
const DROPPED_FIELDS = new Set(['fee', 'feePerKb', 'rbf']);

export function normalizeSiteActionField(field) {
    return String(field).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

// The names in `params` that are not valid field names of a request.
// `fieldNames` maps the names of a transfer onto its fields.
export function invalidSiteActionFields(params, fieldNames = {}) {
    const names = new Map();
    for (const name in params) {
        const field = normalizeSiteActionField(name);
        const key = Object.hasOwn(fieldNames, field) ? fieldNames[field] : field;
        names.set(key, [...(names.get(key) ?? []), name]);
    }
    return [...names.values()].filter((same) => same.length > 1).flat();
}

// Screened params under their UPPER_SNAKE names.
export function uniformSiteActionParams(params) {
    const uniform = Object.create(null);
    for (const name of Object.keys(params)) uniform[normalizeSiteActionField(name)] = params[name];
    return uniform;
}

export function screenSiteActionParams(params) {
    if (params === null || typeof params !== 'object') {
        return { ok: false, code: 'INVALID_PARAMS', fields: [] };
    }

    const available = [];
    for (const field in params) available.push(field);
    const fields = REFUSED_FIELDS.flatMap((refused) => {
        const normalized = normalizeSiteActionField(refused);
        const match = available.find((field) => normalizeSiteActionField(field) === normalized);
        return match === undefined ? [] : [match];
    });
    if (fields.length > 0) {
        return { ok: false, code: 'INVALID_PARAMS', fields };
    }
    const invalid = invalidSiteActionFields(params);
    if (invalid.length > 0) {
        return { ok: false, code: 'INVALID_PARAMS', fields: invalid, invalid: true };
    }

    const screened = Object.create(null);
    for (const key of Reflect.ownKeys(params)) {
        if (Object.prototype.propertyIsEnumerable.call(params, key)
            && !DROPPED_FIELDS.has(key)) {
            screened[key] = params[key];
        }
    }

    return { ok: true, params: screened };
}
