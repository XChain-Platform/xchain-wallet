// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { CONTACT_PROFILE_KEYS } from '../../../schemas/contactProfile.js';

function isNonEmptyProfileValue(value) {
    return (Array.isArray(value) || typeof value === 'string') && value.length > 0;
}

const PROFILE_FORM_PARTS = Object.freeze({
    phones: ['value'],
    emails: ['value'],
    postalAddresses: [
        'recipient', 'street', 'extended', 'locality', 'region', 'postalCode',
        'country', 'countryCode',
    ],
    website: ['value'],
    birthday: ['day', 'month', 'year'],
});

function cleanFormRow(row, parts, keepLabel) {
    const values = Object.fromEntries(parts.map((part) => [
        part, typeof row?.[part] === 'string' ? row[part].trim() : '',
    ]));
    if (Object.values(values).every((value) => value.length === 0)) return null;
    return keepLabel ? { label: row?.label, ...values } : values;
}

function cleanFormState(state = {}) {
    const list = (slot) => (Array.isArray(state?.[slot]) ? state[slot] : [])
        .map((row) => cleanFormRow(row, PROFILE_FORM_PARTS[slot], true))
        .filter(Boolean);
    return {
        phones: list('phones'),
        emails: list('emails'),
        postalAddresses: list('postalAddresses'),
        website: cleanFormRow(state?.website, PROFILE_FORM_PARTS.website, false),
        birthday: cleanFormRow(state?.birthday, PROFILE_FORM_PARTS.birthday, false),
    };
}

export function profileFormDirty(initialState, state) {
    const current = cleanFormState(state);
    if (initialState === null || initialState === undefined) {
        return Object.values(current).some((value) => (
            Array.isArray(value) ? value.length > 0 : value !== null
        ));
    }
    return JSON.stringify(cleanFormState(initialState)) !== JSON.stringify(current);
}

export function withFormProfile(record, profile) {
    const result = { ...record };
    for (const key of CONTACT_PROFILE_KEYS) delete result[key];
    for (const key of CONTACT_PROFILE_KEYS) {
        if (isNonEmptyProfileValue(profile?.[key])) result[key] = profile[key];
    }
    return result;
}

export function contactHasDetail(entries, profile) {
    if (Array.isArray(entries) && entries.some((entry) => (
        typeof entry?.address === 'string' && entry.address.trim().length > 0
    ))) return true;
    return CONTACT_PROFILE_KEYS.some((key) => isNonEmptyProfileValue(profile?.[key]));
}
