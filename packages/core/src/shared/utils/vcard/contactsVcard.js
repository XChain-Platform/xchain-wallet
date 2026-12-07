// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanContactName } from '../../../schemas/contact.js';
import {
    CONTACT_PROFILE_LIMITS,
    cleanProfileText,
    isBirthday,
    isEmail,
    isPhone,
    isPostalAddress,
    isWebsite,
} from '../../../schemas/contactProfile.js';
import { detectAddressCoin, isValidAddressAnyNetwork } from '../addressValidation.js';
import { countryCodeFor } from '../countryCodes.js';
import { imageHeaderSize } from './vcardBytes.js';
import { emailLabelFrom, phoneLabelFrom, postalLabelFrom } from './vcardLabels.js';
import { parseProperty, splitStructured, splitVcards, unescapeText } from './vcardLines.js';

export const MAX_IMPORT_NAME_LENGTH = 200;
export const MAX_IMPORT_NOTES_LENGTH = 2_000;

const HANDLED = new Set(['BEGIN', 'END', 'VERSION', 'FN', 'N', 'ORG']);
const MAX_ENTRY_LABEL_LENGTH = 100;
const MAX_PHOTO_BYTES = 1024 * 1024;
const MAX_PHOTO_SIDE = 4096;
const PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function nameFrom(properties) {
    const text = (name) => properties.find((p) => p.name === name);
    const fn = cleanProfileText(unescapeText(text('FN')?.value ?? ''));
    if (fn) return fn;
    const parts = splitStructured(text('N')?.value ?? '');
    const fromN = cleanProfileText([parts[1], parts[2], parts[0]].filter(Boolean).join(' '));
    if (fromN) return fromN;
    const org = cleanProfileText(splitStructured(text('ORG')?.value ?? '')[0]);
    if (org) return org;
    return cleanProfileText(unescapeText(text('EMAIL')?.value ?? ''));
}

function labelOf(property, properties) {
    const group = property.group?.toLowerCase();
    const custom = group
        ? properties.find((p) => p.name === 'X-ABLABEL' && p.group?.toLowerCase() === group)
        : null;
    return [property.params.TYPE, custom?.value ?? ''];
}

function groupedValue(property, properties, name) {
    const group = property.group?.toLowerCase();
    return group
        ? properties.find((p) => p.name === name && p.group?.toLowerCase() === group)?.value
        : undefined;
}

function birthdayFrom(property) {
    const date = property.value.trim().split(/[T ]/, 1)[0];
    const match = /^(?:(\d{4})-?(\d{2})-?(\d{2})|--(\d{2})-?(\d{2}))$/.exec(date);
    if (!match) return null;
    const month = match[2] ?? match[4];
    const day = match[3] ?? match[5];
    const omitYear = property.params['X-APPLE-OMIT-YEAR'] !== undefined;
    const birthday = omitYear || !match[1] ? `--${month}-${day}` : `${match[1]}-${month}-${day}`;
    return isBirthday(birthday) ? birthday : null;
}

function photoFrom(property) {
    let type;
    let base64;
    const data = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.*)$/i.exec(property.value);
    if (data) {
        [, type, base64] = data;
    } else {
        const encoding = property.params.ENCODING?.some((value) => /^(?:b|base64)$/i.test(value));
        const declared = property.params.TYPE?.[0] ?? property.params.MEDIATYPE?.[0] ?? '';
        type = declared.toLowerCase().replace(/^jpg$/, 'jpeg');
        if (!type.startsWith('image/')) type = `image/${type}`;
        if (!encoding || !PHOTO_TYPES.has(type)) return null;
        base64 = property.value;
    }
    type = type.toLowerCase();
    base64 = base64.replace(/\s/g, '');
    if (!PHOTO_TYPES.has(type) || base64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) return null;
    let bytes;
    try {
        bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
    if (bytes.length > MAX_PHOTO_BYTES) return null;
    const dimensions = imageHeaderSize(bytes);
    if (!dimensions || dimensions.width > MAX_PHOTO_SIDE || dimensions.height > MAX_PHOTO_SIDE) return null;
    return { type, base64 };
}

function addressEntryFrom(property) {
    const chain = String(property.params.TYPE?.[0] ?? '').trim().toLowerCase();
    const [rawAddress, rawLabel = ''] = splitStructured(property.value);
    const address = rawAddress.trim();
    if (!['bitcoin', 'litecoin', 'dogecoin'].includes(chain) || !isValidAddressAnyNetwork(address)) return null;
    const detected = detectAddressCoin(address);
    if (detected && detected !== chain) return null;
    return { chain, address, label: cleanContactName(rawLabel) };
}

function readCard(lines, card) {
    const properties = [];
    let dropped = 0;
    for (const line of lines) {
        try {
            properties.push(parseProperty(line));
        } catch {
            dropped += 1;
        }
    }

    const name = nameFrom(properties);
    if (!name) return { refusal: { card, reason: 'has no name' } };
    if (name.length > MAX_IMPORT_NAME_LENGTH) {
        return { refusal: { card, reason: `name is over ${MAX_IMPORT_NAME_LENGTH} characters` } };
    }

    const phones = [];
    const emails = [];
    const entries = [];
    const postalAddresses = [];
    const notes = [];
    let website = null;
    let birthday = null;
    let photo = null;
    let sawWebsite = false;
    let kept = 0;

    const addPoint = (list, key, label, value, valid) => {
        const item = { label, value: cleanProfileText(unescapeText(value)) };
        if (list.length < CONTACT_PROFILE_LIMITS[key] && valid(item)) {
            list.push(item);
            kept += 1;
        } else {
            dropped += 1;
        }
    };

    for (const property of properties) {
        if (HANDLED.has(property.name)) continue;
        if (property.name === 'TEL') {
            addPoint(phones, 'phones', phoneLabelFrom(...labelOf(property, properties)), property.value, isPhone);
        } else if (property.name === 'EMAIL') {
            addPoint(emails, 'emails', emailLabelFrom(...labelOf(property, properties)), property.value, isEmail);
        } else if (property.name === 'URL') {
            if (!sawWebsite) {
                sawWebsite = true;
                const value = cleanProfileText(unescapeText(property.value));
                if (isWebsite(value)) {
                    website = value;
                    kept += 1;
                } else {
                    dropped += 1;
                }
            } else {
                dropped += 1;
            }
        } else if (property.name === 'NOTE') {
            notes.push(unescapeText(property.value).trim());
        } else if (property.name === 'ADR') {
            const [postOfficeBox, extended, street, locality, region, postalCode, country] = splitStructured(property.value);
            const address = {
                label: postalLabelFrom(...labelOf(property, properties)),
                recipient: cleanProfileText(unescapeText(groupedValue(property, properties, 'X-XCHAIN-RECIPIENT') ?? '')),
                street: cleanProfileText(street),
                extended: cleanProfileText(extended),
                locality: cleanProfileText(locality),
                region: cleanProfileText(region),
                postalCode: cleanProfileText(postalCode),
                country: cleanProfileText(country),
            };
            for (const key of Object.keys(address)) if (!address[key] && key !== 'label') delete address[key];
            const countryCode = countryCodeFor(address.country);
            if (countryCode) address.countryCode = countryCode;
            if (postalAddresses.length < CONTACT_PROFILE_LIMITS.postalAddresses && isPostalAddress(address)) {
                postalAddresses.push(address);
                kept += 1;
                if (cleanProfileText(postOfficeBox)) dropped += 1;
            } else {
                dropped += 1;
            }
        } else if (property.name === 'BDAY') {
            const value = birthdayFrom(property);
            if (!birthday && value) {
                birthday = value;
                kept += 1;
            } else {
                dropped += 1;
            }
        } else if (property.name === 'PHOTO') {
            const value = photoFrom(property);
            if (!photo && value) {
                photo = value;
                kept += 1;
            } else {
                dropped += 1;
            }
        } else if (property.name === 'X-XCHAIN-ADDRESS') {
            const entry = addressEntryFrom(property);
            if (entry) {
                if (entry.label.length > MAX_ENTRY_LABEL_LENGTH) {
                    entry.label = '';
                    dropped += 1;
                }
                entries.push(entry);
                kept += 1;
            } else {
                dropped += 1;
            }
        } else if (property.name !== 'X-ABLABEL' && property.name !== 'X-XCHAIN-RECIPIENT') {
            dropped += 1;
        }
    }

    const joined = notes.filter(Boolean).join('\n');
    const noteKept = joined.length > 0 && joined.length <= MAX_IMPORT_NOTES_LENGTH;
    if (noteKept) kept += 1;
    else if (notes.length > 0) dropped += 1;

    return {
        candidate: {
            card,
            name,
            notes: noteKept ? joined : '',
            entries,
            phones,
            emails,
            website,
            birthday,
            postalAddresses,
            photo,
            kept,
            dropped,
        },
    };
}

/**
 * @param {string} text
 * @returns {{ candidates: object[], refused: { card: number, reason: string }[] }}
 */
export function contactsFromVcard(text) {
    const candidates = [];
    const refused = [];
    splitVcards(text).forEach((lines, index) => {
        const { candidate, refusal } = readCard(lines, index + 1);
        if (candidate) candidates.push(candidate);
        else refused.push(refusal);
    });
    return { candidates, refused };
}
