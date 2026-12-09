// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import {
    CONTACT_PROFILE_KEYS,
    CONTACT_PROFILE_LIMITS,
    cleanProfileText,
    isBirthday,
    isEmail,
    isPhone,
    isWebsite,
    normalizeContactProfile,
} from '../../../schemas/contactProfile.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';

export const PROFILE_KINDS = Object.freeze([
    'phone', 'email', 'postal', 'website', 'birthday',
]);

const POSTAL_FIELDS = Object.freeze([
    'label', 'recipient', 'street', 'extended', 'locality', 'region',
    'postalCode', 'country', 'countryCode',
]);

const POINT_FIELDS = Object.freeze(['label', 'value']);

const LIST_KINDS = Object.freeze({
    phone: Object.freeze({ slot: 'phones', fields: POINT_FIELDS }),
    email: Object.freeze({ slot: 'emails', fields: POINT_FIELDS }),
    postal: Object.freeze({ slot: 'postalAddresses', fields: POSTAL_FIELDS }),
});

const POSTAL_TEXT_FIELDS = Object.freeze([
    'recipient', 'street', 'extended', 'locality', 'region', 'postalCode', 'country',
]);

function stringPart(value) {
    return typeof value === 'string' ? value : '';
}

function unpad(value) {
    return value.replace(/^0+(?=\d)/, '');
}

function editableRows(rows, kind, fields) {
    if (!Array.isArray(rows)) return [];
    return rows.map((row, index) => Object.fromEntries([
        ['key', `${kind}-${index}`],
        ...fields.map((field) => [field, stringPart(row?.[field])]),
    ]));
}

function birthdayRow(value) {
    if (typeof value !== 'string') return null;
    const match = /^(?:(\d+)-|--)(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    return {
        key: 'birthday-0',
        day: unpad(match[3]),
        month: unpad(match[2]),
        year: match[1] === undefined ? '' : unpad(match[1]),
    };
}

export function profileFormState(contact = {}) {
    return {
        phones: editableRows(contact?.phones, 'phone', POINT_FIELDS),
        emails: editableRows(contact?.emails, 'email', POINT_FIELDS),
        postalAddresses: editableRows(contact?.postalAddresses, 'postal', POSTAL_FIELDS),
        website: typeof contact?.website === 'string'
            ? { key: 'website-0', value: contact.website }
            : null,
        birthday: birthdayRow(contact?.birthday),
    };
}

function recordRows(rows, fields) {
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => Object.fromEntries(fields
        .map((field) => [field, stringPart(row?.[field])])));
}

function birthdayValue(birthday) {
    const day = stringPart(birthday?.day).trim();
    const month = stringPart(birthday?.month).trim();
    if (!day || !month) return undefined;
    const year = stringPart(birthday?.year).trim();
    return `${year ? `${year.padStart(4, '0')}-` : '--'}${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function profileFromForm(state = {}) {
    const profile = {
        phones: recordRows(state?.phones, POINT_FIELDS),
        emails: recordRows(state?.emails, POINT_FIELDS),
        postalAddresses: recordRows(state?.postalAddresses, POSTAL_FIELDS),
        website: stringPart(state?.website?.value),
        birthday: birthdayValue(state?.birthday),
    };
    const normalized = normalizeContactProfile(profile);
    return Object.fromEntries(CONTACT_PROFILE_KEYS
        .filter((key) => Object.hasOwn(normalized, key))
        .map((key) => [key, normalized[key]]));
}

export function addableKinds(state = {}) {
    return PROFILE_KINDS.filter((kind) => {
        const list = LIST_KINDS[kind];
        if (!list) return state?.[kind] === null || state?.[kind] === undefined;
        const rows = Array.isArray(state?.[list.slot]) ? state[list.slot] : [];
        return rows.length < CONTACT_PROFILE_LIMITS[list.slot];
    });
}

function pointErrorCodes(errors, rows, kind, predicate) {
    if (!Array.isArray(rows)) return;
    rows.forEach((row, index) => {
        const value = cleanProfileText(row?.value);
        const max = CONTACT_PROFILE_LIMITS[kind];
        const field = `profile-${kind}-${index}`;
        if (value.length > max) {
            errors[field] = { code: 'tooLong', max };
        } else if (!predicate({ label: 'other', value })) { // i18n-ignore: profile label id, not copy
            errors[field] = { code: kind };
        }
    });
}

export function profileFormErrorCodes(state = {}, { year = new Date().getFullYear() } = {}) {
    const errors = {};
    pointErrorCodes(errors, state?.phones, 'phone', isPhone);
    pointErrorCodes(errors, state?.emails, 'email', isEmail);

    if (Array.isArray(state?.postalAddresses)) {
        state.postalAddresses.forEach((row, index) => {
            const values = POSTAL_TEXT_FIELDS.map((part) => [
                part, cleanProfileText(row?.[part]),
            ]);
            values.forEach(([part, value]) => {
                const max = CONTACT_PROFILE_LIMITS[part];
                if (value.length > max) {
                    errors[`profile-postal-${index}-${part}`] = { code: 'tooLong', max };
                }
            });
            if (values.every(([, value]) => value.length === 0)) {
                errors[`profile-postal-${index}-street`] = { code: 'postalEmpty' };
            }
        });
    }

    if (state?.website !== null && state?.website !== undefined) {
        const value = cleanProfileText(state.website?.value);
        const max = CONTACT_PROFILE_LIMITS.website;
        if (value.length > max) {
            errors['profile-website'] = { code: 'tooLong', max };
        } else if (!isWebsite(value)) {
            errors['profile-website'] = { code: 'website' };
        }
    }

    if (state?.birthday !== null && state?.birthday !== undefined) {
        const birthday = {
            day: cleanProfileText(state.birthday?.day),
            month: cleanProfileText(state.birthday?.month),
            year: cleanProfileText(state.birthday?.year),
        };
        const value = birthdayValue(birthday);
        if (!value || !isBirthday(value) || (birthday.year && Number(birthday.year) > year)) {
            errors['profile-birthday'] = { code: 'birthday' };
        }
    }

    return errors;
}

function profileErrorMessage(error) {
    if (error.code === 'phone') return t('contacts.profile.error.phone');
    if (error.code === 'email') return t('contacts.profile.error.email');
    if (error.code === 'website') return t('contacts.profile.error.website');
    if (error.code === 'birthday') return t('contacts.profile.error.birthday');
    if (error.code === 'postalEmpty') return t('contacts.profile.error.postalEmpty');
    return t('contacts.profile.error.tooLong', { max: error.max });
}

export function validateProfileForm(state = {}, options = {}) {
    return Object.fromEntries(Object.entries(profileFormErrorCodes(state, options))
        .map(([fieldId, error]) => [fieldId, profileErrorMessage(error)]));
}
