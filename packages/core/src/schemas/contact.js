// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Contact record (§11.3.4). Address-book entry. One contact may span
// multiple chains via the `entries` array.

import {
    check,
    checkEach,
    isIsoTimestamp,
    isNonEmptyString,
    isPlainObject,
    isString,
    result,
} from './validate.js';
import { randomUUID } from '../util/uuid.js';
import { BIDI_CONTROLS, CONTROLS, HIDDEN_MARKS } from '../shared/utils/textHardening.js';
import { normalizeContactProfile, validateContactProfile } from './contactProfile.js';

export const CURRENT_VERSION = 1;
export const VCARD_VERSION = '3.0';
export const WEB_CONTACT_PICKER_PROPERTIES = Object.freeze([
    'name', 'tel', 'email', 'address',
]);
export const NATIVE_CONTACT_PICKER_FIELDS = Object.freeze([
    'id',
    'displayName',
    'givenName',
    'middleName',
    'familyName',
    'phoneNumbers',
    'emailAddresses',
    'postalAddresses',
    'urlAddresses',
    'birthday',
    'note',
]);

// Characters that change how a name reads without being visible: control
// characters, zero-width characters, and the bidirectional embeddings,
// overrides and isolates. A name carrying them can display as a different name
// than the one stored, or sit beside a lookalike with no visible difference.
// The classes are the ones neutralizeControlText uses for display, so a stored
// name and a displayed one agree. The zero-width joiners U+200C and U+200D
// stay, since Persian and Indic names spell with them.
const NAME_ZERO_WIDTH = /[\u200B\u2060\uFEFF]/g;

/**
 * Contact name as it is stored and compared: invisible and control characters
 * removed (controls become spaces), runs of whitespace collapsed, ends trimmed.
 *
 * @param {unknown} name
 * @returns {string}
 */
export function cleanContactName(name) {
    return String(name ?? '')
        .replace(CONTROLS, ' ')
        .replace(BIDI_CONTROLS, '')
        .replace(HIDDEN_MARKS, '')
        .replace(NAME_ZERO_WIDTH, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @typedef {Object} ContactEntry
 * @property {string} chain
 * @property {string} address
 * @property {string} label
 */

/**
 * @typedef {Object} Contact
 * @property {1} schemaVersion
 * @property {string} id
 * @property {string} name
 * @property {string} notes
 * @property {ContactEntry[]} entries
 * @property {string} avatarSeed
 * @property {ContactLook} [look]  absent on contacts saved before the look
 *   could be edited; they show the default (initials, a colour picked from
 *   avatarSeed, circle)
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {ContactPostalAddress} [postalAddress]
 * @property {Object[]} [postalAddresses]  profile addresses, see contactProfile.js
 * @property {ContactPoint[]} [phones]
 * @property {ContactPoint[]} [emails]
 * @property {string} [website]
 * @property {string} [birthday]
 */

/**
 * @typedef {Object} ContactPostalAddress
 * @property {string} [label]
 * @property {string} [street]
 * @property {string} [city]
 * @property {string} [region]
 * @property {string} [postalCode]
 * @property {string} [country]
 */

/**
 * @typedef {Object} ContactPoint
 * @property {string} value
 * @property {string} [label]
 */

/**
 * The contact's tile look, the same shape Edit Wallet and Edit Account store
 * (readWalletTile): a swatch colour, the tile shape and an uploaded image
 * scaled to 64x64. A missing colour keeps the seed-picked default colour.
 *
 * @typedef {Object} ContactLook
 * @property {string | null} [colour]  '#RRGGBB' from the TileLookFields swatches
 * @property {'circle' | 'rounded'} [shape]
 * @property {string | null} [image]   a data:image URL (TileLookFields scaleTo64)
 */

export const CONTACT_LOOK_SHAPES = Object.freeze(['circle', 'rounded']);
// A 64x64 PNG data URL is about 22 KB at most; the cap leaves headroom while
// keeping an imported backup from storing a large blob in every contact.
export const CONTACT_LOOK_IMAGE_MAX_LENGTH = 65_536;
const LOOK_COLOUR = /^#[0-9a-f]{6}$/i;
// Only an inline image: a remote URL in an <img> would be fetched on every
// render and tell that server when the inbox is opened.
const LOOK_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

/**
 * Whether `look` is a valid stored contact look (or absent).
 *
 * @param {unknown} look
 * @returns {boolean}
 */
export function isContactLook(look) {
    if (look === undefined) return true;
    if (!isPlainObject(look)) return false;
    const l = /** @type {Record<string, unknown>} */ (look);
    if (Object.keys(l).some((key) => key !== 'colour' && key !== 'shape' && key !== 'image')) return false;
    if (l.colour !== undefined && l.colour !== null && !(isString(l.colour) && LOOK_COLOUR.test(l.colour))) return false;
    if (l.shape !== undefined && !CONTACT_LOOK_SHAPES.includes(/** @type {any} */ (l.shape))) return false;
    if (l.image !== undefined && l.image !== null) {
        if (!isString(l.image) || l.image.length > CONTACT_LOOK_IMAGE_MAX_LENGTH || !LOOK_IMAGE.test(l.image)) return false;
    }
    return true;
}

/**
 * @param {Object} input
 * @param {string} input.name
 * @param {ContactEntry[]} input.entries  at least one entry required
 * @param {string} [input.notes]
 * @param {string} [input.avatarSeed]     defaults to first entry's address
 * @param {ContactPostalAddress} [input.postalAddress]
 * @param {Object[]} [input.postalAddresses]
 * @param {ContactPoint[]} [input.phones]
 * @param {ContactPoint[]} [input.emails]
 * @param {string} [input.website]
 * @param {string} [input.birthday]
 * @returns {Contact}
 */
export function createContact(input) {
    const now = new Date().toISOString();
    const entries = input.entries ?? [];
    const avatarSeed = input.avatarSeed ?? entries[0]?.address ?? '';
    return normalizeContactProfile({
        schemaVersion: CURRENT_VERSION,
        id: randomUUID(),
        name: input.name,
        notes: input.notes ?? '',
        entries,
        avatarSeed,
        createdAt: now,
        updatedAt: now,
        ...(input.postalAddress !== undefined ? { postalAddress: input.postalAddress } : {}),
        ...(input.postalAddresses !== undefined ? { postalAddresses: input.postalAddresses } : {}),
        ...(input.phones !== undefined ? { phones: input.phones } : {}),
        ...(input.emails !== undefined ? { emails: input.emails } : {}),
        ...(input.website !== undefined ? { website: input.website } : {}),
        ...(input.birthday !== undefined ? { birthday: input.birthday } : {}),
    });
}

const isContactEntry = (v) =>
    isPlainObject(v) &&
    isNonEmptyString(v.chain) &&
    isNonEmptyString(v.address) &&
    isString(v.label);

const POSTAL_ADDRESS_FIELDS = new Set([
    'label', 'street', 'city', 'region', 'postalCode', 'country',
]);
const BIRTHDAY = /^(?:\d{4}-\d{2}-\d{2}|--\d{2}-\d{2})$/;

const isContactPoint = (value) => (
    isPlainObject(value)
    && Object.keys(value).every((key) => key === 'value' || key === 'label')
    && isNonEmptyString(value.value)
    && (value.label === undefined || isString(value.label))
);

function isContactPostalAddress(value) {
    if (!isPlainObject(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0
        && keys.every((key) => POSTAL_ADDRESS_FIELDS.has(key) && isString(value[key]))
        && keys.some((key) => key !== 'label' && value[key].trim().length > 0);
}

function isBirthday(value) {
    if (!isString(value) || !BIRTHDAY.test(value)) return false;
    const date = value.startsWith('--') ? `2000-${value.slice(2)}` : value;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf())
        && parsed.toISOString().slice(0, 10) === date;
}

function profileValidationRecord(record) {
    const validationRecord = { ...record };
    for (const key of ['phones', 'emails']) {
        if (!Array.isArray(record[key])) continue;
        validationRecord[key] = record[key].map((item) => {
            if (!isPlainObject(item)
                || (item.label !== undefined && !isString(item.label))) return item;
            return { ...item, label: 'other' };
        });
    }
    return validationRecord;
}

export function validateContact(record) {
    const errors = [];
    if (!check(errors, 'contact', isPlainObject(record), 'must be an object'))
        return result(errors);
    const r = /** @type {Contact} */ (record);
    check(errors, 'schemaVersion', r.schemaVersion === CURRENT_VERSION, `must be ${CURRENT_VERSION}`);
    check(errors, 'id', isNonEmptyString(r.id), 'must be a non-empty string');
    check(errors, 'name', isNonEmptyString(r.name), 'must be a non-empty string');
    check(errors, 'notes', isString(r.notes), 'must be a string');
    checkEach(errors, 'entries', r.entries, isContactEntry, 'malformed');
    check(errors, 'avatarSeed', isString(r.avatarSeed), 'must be a string');
    check(errors, 'look', isContactLook(r.look), 'must be { colour, shape, image } with a #RRGGBB colour, circle or rounded, and an inline image');
    check(errors, 'createdAt', isIsoTimestamp(r.createdAt), 'must be an ISO timestamp');
    check(errors, 'updatedAt', isIsoTimestamp(r.updatedAt), 'must be an ISO timestamp');
    if (r.postalAddress !== undefined) {
        check(errors, 'postalAddress', isContactPostalAddress(r.postalAddress), 'must be a postal address');
    }
    validateContactProfile(profileValidationRecord(r), errors);
    if (r.phones !== undefined) {
        checkEach(errors, 'phones', r.phones, isContactPoint, 'malformed');
    }
    if (r.emails !== undefined) {
        checkEach(errors, 'emails', r.emails, isContactPoint, 'malformed');
    }
    if (r.website !== undefined) {
        check(errors, 'website', isNonEmptyString(r.website), 'must be a non-empty string');
    }
    if (r.birthday !== undefined) {
        check(errors, 'birthday', isBirthday(r.birthday), 'must be YYYY-MM-DD or --MM-DD');
    }
    return result(errors);
}

function vCardEscape(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n?|\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;');
}

function vCardUnescape(value) {
    return String(value ?? '').replace(/\\([nN,;\\])/g, (_, escaped) => (
        escaped.toLowerCase() === 'n' ? '\n' : escaped
    ));
}

function vCardParam(value) {
    return `"${String(value ?? '').replace(/\^/g, '^^').replace(/"/g, "^'").replace(/\r\n?|\n/g, '^n')}"`;
}

function vCardLine(name, value, params = []) {
    const prefix = params.length > 0 ? `${name};${params.join(';')}` : name;
    const line = `${prefix}:${value}`;
    const chunks = [];
    let rest = line;
    while (new TextEncoder().encode(rest).length > 75) {
        let cut = Math.min(73, rest.length);
        while (cut > 1 && new TextEncoder().encode(rest.slice(0, cut)).length > 73) cut -= 1;
        if (cut > 1 && /[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
        chunks.push(rest.slice(0, cut));
        rest = ` ${rest.slice(cut)}`;
    }
    chunks.push(rest);
    return chunks.join('\r\n');
}

export function contactToVCard(contact) {
    const validation = validateContact(contact);
    if (!validation.ok) throw new Error(`contactToVCard: ${validation.errors.join('; ')}`);
    const lines = [
        'BEGIN:VCARD',
        `VERSION:${VCARD_VERSION}`,
        vCardLine('FN', vCardEscape(contact.name)),
        vCardLine('UID', vCardEscape(contact.id)),
    ];
    if (contact.notes) lines.push(vCardLine('NOTE', vCardEscape(contact.notes)));
    if (contact.postalAddress) {
        const address = contact.postalAddress;
        const params = address.label ? [`TYPE=${vCardParam(address.label)}`] : [];
        lines.push(vCardLine('ADR', [
            '', '', address.street, address.city, address.region, address.postalCode, address.country,
        ].map(vCardEscape).join(';'), params));
    }
    for (const phone of contact.phones ?? []) {
        const params = phone.label ? [`TYPE=${vCardParam(phone.label)}`] : [];
        lines.push(vCardLine('TEL', vCardEscape(phone.value), params));
    }
    for (const email of contact.emails ?? []) {
        const params = email.label ? [`TYPE=${vCardParam(email.label)}`] : [];
        lines.push(vCardLine('EMAIL', vCardEscape(email.value), params));
    }
    if (contact.website) lines.push(vCardLine('URL', vCardEscape(contact.website)));
    if (contact.birthday) lines.push(vCardLine('BDAY', contact.birthday));
    for (const entry of contact.entries) {
        lines.push(vCardLine('X-XCHAIN-ADDRESS', vCardEscape(entry.address), [
            `CHAIN=${vCardParam(entry.chain)}`,
            `LABEL=${vCardParam(entry.label)}`,
        ]));
    }
    lines.push(vCardLine('REV', contact.updatedAt));
    lines.push(vCardLine('X-XCHAIN-CREATED', contact.createdAt));
    lines.push('END:VCARD');
    return `${lines.join('\r\n')}\r\n`;
}

export function contactsToVCard(contacts) {
    if (!Array.isArray(contacts)) throw new Error('contactsToVCard: contacts must be an array');
    return contacts.map(contactToVCard).join('');
}

function unfoldVCard(text) {
    const lines = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    const unfolded = [];
    for (const line of lines) {
        if (/^[ \t]/.test(line) && unfolded.length > 0) unfolded[unfolded.length - 1] += line.slice(1);
        else unfolded.push(line);
    }
    return unfolded;
}

function splitVCardValue(value, separator) {
    const parts = [];
    let current = '';
    let escaped = false;
    for (const char of value) {
        if (!escaped && char === separator) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
        if (char === '\\' && !escaped) escaped = true;
        else escaped = false;
    }
    parts.push(current);
    return parts;
}

function splitVCardHeader(value, separator) {
    const parts = [];
    let current = '';
    let quoted = false;
    for (const char of value) {
        if (char === '"') quoted = !quoted;
        if (char === separator && !quoted) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    parts.push(current);
    return parts;
}

function parseVCardProperty(line) {
    const headerAndValue = splitVCardHeader(line, ':');
    if (headerAndValue.length < 2 || !headerAndValue[0]) return null;
    const header = headerAndValue.shift();
    const [rawName, ...rawParams] = splitVCardHeader(header, ';');
    const params = {};
    for (const rawParam of rawParams) {
        const equals = rawParam.indexOf('=');
        if (equals < 1) continue;
        const key = rawParam.slice(0, equals).toUpperCase();
        let value = rawParam.slice(equals + 1);
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        params[key] = value.replace(/\^n/gi, '\n').replace(/\^'/g, '"').replace(/\^\^/g, '^');
    }
    return { name: rawName.split('.').at(-1).toUpperCase(), params, value: headerAndValue.join(':') };
}

function isoTimestamp(value, fallback) {
    return isIsoTimestamp(value) ? value : fallback;
}

function vCardBirthday(value) {
    const birthday = String(value ?? '').trim();
    if (/^\d{8}$/.test(birthday)) {
        return `${birthday.slice(0, 4)}-${birthday.slice(4, 6)}-${birthday.slice(6)}`;
    }
    if (/^--\d{4}$/.test(birthday)) {
        return `--${birthday.slice(2, 4)}-${birthday.slice(4)}`;
    }
    return birthday;
}

export function contactsFromVCard(text, options = {}) {
    const lines = unfoldVCard(text);
    const cards = [];
    let current = null;
    for (const rawLine of lines) {
        const marker = rawLine.trim().toUpperCase();
        if (marker === 'BEGIN:VCARD') {
            if (current) throw new Error('contactsFromVCard: nested VCARD');
            current = [];
        } else if (marker === 'END:VCARD') {
            if (!current) throw new Error('contactsFromVCard: END without BEGIN');
            cards.push(current);
            current = null;
        } else if (current && rawLine) {
            current.push(rawLine);
        }
    }
    if (current) throw new Error('contactsFromVCard: VCARD is not closed');
    if (cards.length === 0) throw new Error('contactsFromVCard: no VCARD records found');

    const now = options.now ?? new Date().toISOString();
    const makeId = options.makeId ?? randomUUID;
    return cards.map((linesInCard, cardIndex) => {
        const values = linesInCard.map(parseVCardProperty).filter(Boolean);
        const first = (name) => values.find((property) => property.name === name);
        const structuredName = splitVCardValue(first('N')?.value ?? '', ';').map(vCardUnescape);
        const name = cleanContactName(
            vCardUnescape(first('FN')?.value ?? '')
            || [structuredName[1], structuredName[2], structuredName[0]].filter(Boolean).join(' '),
        );
        if (!name) throw new Error(`contactsFromVCard: card ${cardIndex + 1} has no FN`);
        const entries = values.filter((property) => property.name === 'X-XCHAIN-ADDRESS').map((property) => ({
            chain: property.params.CHAIN ?? '',
            address: vCardUnescape(property.value),
            label: property.params.LABEL ?? '',
        })).filter((entry) => entry.chain && entry.address);
        const addressProperty = first('ADR');
        const addressParts = addressProperty ? splitVCardValue(addressProperty.value, ';').map(vCardUnescape) : [];
        const street = addressParts.slice(0, 3).filter(Boolean).join('\n');
        const postalAddress = addressProperty ? {
            ...(addressProperty.params.TYPE ? { label: addressProperty.params.TYPE } : {}),
            ...(street ? { street } : {}),
            ...(addressParts[3] ? { city: addressParts[3] } : {}),
            ...(addressParts[4] ? { region: addressParts[4] } : {}),
            ...(addressParts[5] ? { postalCode: addressParts[5] } : {}),
            ...(addressParts[6] ? { country: addressParts[6] } : {}),
        } : undefined;
        const points = (propertyName) => values.filter((property) => property.name === propertyName).map((property) => ({
            value: vCardUnescape(property.value),
            ...(property.params.TYPE ? { label: property.params.TYPE } : {}),
        }));
        const createdAt = isoTimestamp(first('X-XCHAIN-CREATED')?.value, now);
        const updatedAt = isoTimestamp(first('REV')?.value, createdAt);
        const phones = points('TEL');
        const emails = points('EMAIL');
        const website = vCardUnescape(first('URL')?.value ?? '').trim();
        const birthday = vCardBirthday(first('BDAY')?.value);
        const record = {
            schemaVersion: CURRENT_VERSION,
            id: vCardUnescape(first('UID')?.value ?? '') || makeId(),
            name,
            notes: vCardUnescape(first('NOTE')?.value ?? ''),
            entries,
            avatarSeed: entries[0]?.address ?? name,
            createdAt,
            updatedAt,
            ...(postalAddress && Object.keys(postalAddress).some((key) => key !== 'label') ? { postalAddress } : {}),
            ...(phones.length ? { phones } : {}),
            ...(emails.length ? { emails } : {}),
            ...(website ? { website } : {}),
            ...(birthday ? { birthday } : {}),
        };
        const validation = validateContact(record);
        if (!validation.ok) throw new Error(`contactsFromVCard: card ${cardIndex + 1}: ${validation.errors.join('; ')}`);
        return record;
    });
}

function nativeValues(source, keys) {
    for (const key of keys) {
        if (source?.[key] !== undefined && source[key] !== null) {
            return Array.isArray(source[key]) ? source[key] : [source[key]];
        }
    }
    return [];
}

function nativePoint(item, valueKeys) {
    if (isString(item)) return item.trim() ? { value: item.trim() } : null;
    if (!isPlainObject(item)) return null;
    const rawValue = valueKeys.map((key) => item[key]).find(isNonEmptyString);
    if (!rawValue) return null;
    const rawLabel = [item.label, item.type].find(isString);
    return { value: rawValue.trim(), ...(rawLabel?.trim() ? { label: rawLabel.trim() } : {}) };
}

function nativePostalAddress(item) {
    if (!isPlainObject(item)) return undefined;
    const address = {
        label: String(item.label ?? item.type ?? ''),
        street: String(
            item.street
            ?? item.streetAddress
            ?? item.addressLine?.join?.('\n')
            ?? item.addressLines?.join?.('\n')
            ?? '',
        ),
        city: String(item.city ?? item.locality ?? ''),
        region: String(item.region ?? item.state ?? item.administrativeArea ?? ''),
        postalCode: String(item.postalCode ?? item.zip ?? ''),
        country: String(item.country ?? item.countryName ?? ''),
    };
    for (const key of Object.keys(address)) if (!address[key]) delete address[key];
    return Object.keys(address).some((key) => key !== 'label') ? address : undefined;
}

function nativeBirthday(value) {
    if (isString(value)) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) {
        const date = new Date(value);
        return Number.isNaN(date.valueOf()) ? '' : date.toISOString().slice(0, 10);
    }
    if (!isPlainObject(value)) return '';
    const month = Number(value.month);
    const day = Number(value.day);
    if (!Number.isInteger(month) || !Number.isInteger(day)) return '';
    const suffix = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return Number.isInteger(Number(value.year)) && Number(value.year) > 0
        ? `${String(value.year).padStart(4, '0')}-${suffix}`
        : `--${suffix}`;
}

export function contactFromNativePicker(nativeContact, options = {}) {
    if (!isPlainObject(nativeContact)) throw new Error('contactFromNativePicker: contact must be an object');
    const names = nativeValues(nativeContact, ['name']);
    const structuredName = isPlainObject(nativeContact.name) ? nativeContact.name : {};
    const name = cleanContactName(
        (isString(names[0]) ? names[0] : '')
        || nativeContact.displayName
        || nativeContact.fullName
        || structuredName.display
        || structuredName.formatted
        || [
            nativeContact.givenName ?? structuredName.givenName ?? structuredName.given,
            nativeContact.middleName ?? structuredName.middleName ?? structuredName.middle,
            nativeContact.familyName ?? structuredName.familyName ?? structuredName.family,
        ]
            .filter(isNonEmptyString).join(' '),
    );
    if (!name) throw new Error('contactFromNativePicker: contact has no name');
    const phones = nativeValues(nativeContact, ['phones', 'phoneNumbers', 'tel'])
        .map((item) => nativePoint(item, ['value', 'number', 'phoneNumber'])).filter(Boolean);
    const emails = nativeValues(nativeContact, ['emails', 'emailAddresses', 'email'])
        .map((item) => nativePoint(item, ['value', 'address', 'email'])).filter(Boolean);
    const rawAddress = nativeValues(nativeContact, ['postalAddresses', 'addresses', 'address'])[0];
    const postalAddress = nativePostalAddress(rawAddress);
    const websites = nativeValues(nativeContact, ['websites', 'urlAddresses', 'urls', 'url', 'website']);
    const websitePoint = websites.map((item) => nativePoint(item, ['value', 'url', 'address'])).find(Boolean);
    const website = websitePoint?.value ?? (isString(websites[0]) ? websites[0].trim() : '');
    const birthday = nativeBirthday(nativeContact.birthday ?? nativeContact.birthdate);
    const now = options.now ?? new Date().toISOString();
    const record = {
        schemaVersion: CURRENT_VERSION,
        id: options.id ?? nativeContact.id ?? nativeContact.contactId ?? randomUUID(),
        name,
        notes: String(nativeContact.notes ?? nativeContact.note ?? ''),
        entries: Array.isArray(options.entries) ? options.entries : [],
        avatarSeed: options.avatarSeed ?? options.entries?.[0]?.address ?? name,
        createdAt: now,
        updatedAt: now,
        ...(postalAddress ? { postalAddress } : {}),
        ...(phones.length ? { phones } : {}),
        ...(emails.length ? { emails } : {}),
        ...(website ? { website } : {}),
        ...(birthday ? { birthday } : {}),
    };
    const validation = validateContact(record);
    if (!validation.ok) throw new Error(`contactFromNativePicker: ${validation.errors.join('; ')}`);
    return record;
}

export function contactsFromNativePicker(selection, options = {}) {
    const contacts = Array.isArray(selection) ? selection : [selection];
    return contacts.map((contact) => contactFromNativePicker(contact, options));
}

function nativePickerPlugin(plugin) {
    if (typeof plugin?.pickContacts === 'function' || typeof plugin?.pickContact === 'function') {
        return plugin;
    }
    return null;
}

function webPicker(env) {
    const picker = env?.navigator?.contacts;
    return typeof picker?.select === 'function' ? picker : null;
}

/**
 * Whether this runtime can open an OS-owned contact picker.
 *
 * @param {any} [env]
 * @param {Record<string, Function> | null} [nativePlugin]
 * @returns {boolean}
 */
export function hasNativeContactPicker(env = globalThis, nativePlugin = null) {
    return nativePickerPlugin(nativePlugin) !== null || webPicker(env) !== null;
}

function pickedContacts(result) {
    if (Array.isArray(result)) return result;
    if (Array.isArray(result?.contacts)) return result.contacts;
    if (result?.contact !== undefined) return result.contact ? [result.contact] : [];
    return result ? [result] : [];
}

async function selectNativeContacts({ env, nativePlugin, multiple, fields, properties }) {
    const plugin = nativePickerPlugin(nativePlugin);
    if (plugin) {
        if (multiple && typeof plugin.pickContacts === 'function') {
            return pickedContacts(await plugin.pickContacts({ fields, multiple: true }));
        }
        if (typeof plugin.pickContact === 'function') {
            return pickedContacts(await plugin.pickContact());
        }
        return pickedContacts(await plugin.pickContacts({ fields, multiple: false }));
    }

    const picker = webPicker(env);
    if (picker) {
        let supported = properties;
        if (typeof picker.getProperties === 'function') {
            const available = await picker.getProperties();
            if (Array.isArray(available)) {
                supported = properties.filter((property) => available.includes(property));
            }
        }
        if (!supported.includes('name')) {
            throw new Error('pickNativeContacts: the contact picker does not expose names');
        }
        return pickedContacts(await picker.select(supported, { multiple }));
    }

    throw new Error('pickNativeContacts: no native contact picker is available');
}

/**
 * Open the platform contact picker and convert every selection into a contact.
 * The function must be called directly from a user action on web platforms.
 *
 * @param {Object} [options]
 * @param {any} [options.env]
 * @param {Record<string, Function> | null} [options.nativePlugin]
 * @param {boolean} [options.multiple]
 * @param {string[]} [options.fields]
 * @param {string[]} [options.properties]
 * @param {ContactEntry[]} [options.entries]
 * @param {string} [options.avatarSeed]
 * @param {string} [options.now]
 * @returns {Promise<Contact[]>}
 */
export async function pickNativeContacts(options = {}) {
    const {
        env = globalThis,
        nativePlugin = null,
        multiple = true,
        fields = NATIVE_CONTACT_PICKER_FIELDS,
        properties = WEB_CONTACT_PICKER_PROPERTIES,
        ...contactOptions
    } = options;
    const selection = await selectNativeContacts({
        env,
        nativePlugin,
        multiple: Boolean(multiple),
        fields: [...fields],
        properties: [...properties],
    });
    return contactsFromNativePicker(selection, contactOptions);
}

/**
 * Open a single-selection platform contact picker.
 *
 * @param {Object} [options]
 * @returns {Promise<Contact | null>}
 */
export async function pickNativeContact(options = {}) {
    const contacts = await pickNativeContacts({ ...options, multiple: false });
    return contacts[0] ?? null;
}

export const contactFromNativeContact = contactFromNativePicker;
export const contactsFromNativeContacts = contactsFromNativePicker;
