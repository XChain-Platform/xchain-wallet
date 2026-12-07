// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import {
    EMAIL_LABELS,
    PHONE_LABELS,
    POSTAL_LABELS,
} from '../../../schemas/contactProfile.js';
import { addableKinds } from './contactProfileForm.js';

const LIST_SLOTS = Object.freeze({
    phone: 'phones',
    email: 'emails',
    postal: 'postalAddresses',
});

function nextKey(rows, kind) {
    const largest = rows.reduce((maximum, row) => {
        const match = typeof row?.key === 'string' ? /(\d+)$/.exec(row.key) : null;
        return match ? Math.max(maximum, Number(match[1])) : maximum;
    }, -1);
    return `${kind}-${largest + 1}`;
}

function emptyListRow(kind, key) {
    if (kind === 'phone') return { key, label: PHONE_LABELS[0], value: '' };
    if (kind === 'email') return { key, label: EMAIL_LABELS[0], value: '' };
    return {
        key,
        label: POSTAL_LABELS[0],
        recipient: '',
        street: '',
        extended: '',
        locality: '',
        region: '',
        postalCode: '',
        country: '',
        countryCode: '',
    };
}

export function addProfileRow(state, kind) {
    if (!addableKinds(state).includes(kind)) return { state, key: null };

    const slot = LIST_SLOTS[kind];
    if (slot) {
        const key = nextKey(state[slot], kind);
        return {
            state: { ...state, [slot]: [...state[slot], emptyListRow(kind, key)] },
            key,
        };
    }
    if (kind === 'website') {
        const key = 'website-0';
        return { state: { ...state, website: { key, value: '' } }, key };
    }
    if (kind === 'birthday') {
        const key = 'birthday-0';
        return {
            state: { ...state, birthday: { key, day: '', month: '', year: '' } },
            key,
        };
    }
    return { state, key: null };
}

export function removeProfileRow(state, kind, key) {
    const slot = LIST_SLOTS[kind];
    if (slot) {
        const index = state[slot].findIndex((row) => row.key === key);
        if (index === -1) return state;
        return {
            ...state,
            [slot]: state[slot].filter((row) => row.key !== key),
        };
    }
    if ((kind === 'website' || kind === 'birthday') && state[kind]?.key === key) {
        return { ...state, [kind]: null };
    }
    return state;
}

export function updateProfileRow(state, kind, key, patch) {
    const slot = LIST_SLOTS[kind];
    if (slot) {
        const index = state[slot].findIndex((row) => row.key === key);
        if (index === -1) return state;
        return {
            ...state,
            [slot]: state[slot].map((row, rowIndex) => (
                rowIndex === index ? { ...row, ...patch, key: row.key } : row
            )),
        };
    }
    if ((kind === 'website' || kind === 'birthday') && state[kind]?.key === key) {
        return {
            ...state,
            [kind]: { ...state[kind], ...patch, key: state[kind].key },
        };
    }
    return state;
}
