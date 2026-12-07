// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { cleanContactName } from '../schemas/contact.js';
import {
    isBirthday,
    isEmail,
    isPhone,
    isPostalAddress,
    isWebsite,
    normalizeContactProfile,
} from '../schemas/contactProfile.js';
import { getNativePlugin } from './nativeShell.js';
import { countryCodeFor } from './utils/countryCodes.js';
import { imageHeaderSize } from './utils/vcard/vcardBytes.js';
import { emailLabelFrom, phoneLabelFrom, postalLabelFrom } from './utils/vcard/vcardLabels.js';

export const CONTACTS_PLUGIN_NAME = 'XChainContacts';

export function contactPickerAvailable(env = globalThis) {
    return getNativePlugin(CONTACTS_PLUGIN_NAME, { env, method: 'pick' }) !== null;
}

export async function pickPhoneContact(env = globalThis) {
    const plugin = getNativePlugin(CONTACTS_PLUGIN_NAME, { env, method: 'pick' });
    if (!plugin) return null;
    const picked = await plugin.pick();
    if (!picked || picked.cancelled === true) return null;
    return {
        name: typeof picked.name === 'string' ? picked.name : '',
        phones: Array.isArray(picked.phones) ? picked.phones : [],
        emails: Array.isArray(picked.emails) ? picked.emails : [],
        postalAddresses: Array.isArray(picked.postalAddresses) ? picked.postalAddresses : [],
        urls: Array.isArray(picked.urls) ? picked.urls : [],
        birthday: picked.birthday ?? null,
        image: picked.image ?? null,
    };
}

const MAX_PHOTO_SIDE = 4096;
const MAX_PHOTO_BYTES = 1024 * 1024;
const PHOTO_TYPES = /^image\/(png|jpeg|gif|webp)$/;

function pad(value, width) {
    return String(value).padStart(width, '0');
}

function birthdayFrom(birthday) {
    if (!birthday || typeof birthday !== 'object') return undefined;
    const month = Number(birthday.month);
    const day = Number(birthday.day);
    if (!Number.isInteger(month) || !Number.isInteger(day)) return undefined;
    const year = Number(birthday.year);
    const tail = `${pad(month, 2)}-${pad(day, 2)}`;
    return Number.isInteger(year) && year > 0 ? `${pad(year, 4)}-${tail}` : `--${tail}`;
}

function photoFrom(image) {
    if (!image || typeof image.base64 !== 'string' || !PHOTO_TYPES.test(String(image.type).toLowerCase())) {
        return null;
    }
    let bytes;
    try {
        bytes = Uint8Array.from(atob(image.base64), (char) => char.charCodeAt(0));
    } catch {
        return null;
    }
    if (bytes.length > MAX_PHOTO_BYTES) return null;
    const dimensions = imageHeaderSize(bytes);
    if (!dimensions || dimensions.width > MAX_PHOTO_SIDE || dimensions.height > MAX_PHOTO_SIDE) return null;
    return { type: String(image.type).toLowerCase(), base64: image.base64 };
}

function pointsFrom(list, labelFrom) {
    return (Array.isArray(list) ? list : []).map((item) => ({
        label: labelFrom(item?.label, item?.label),
        value: item?.value,
    }));
}

function postalFrom(list) {
    return (Array.isArray(list) ? list : []).map((item) => {
        const address = { ...item, label: postalLabelFrom(item?.label, item?.label) };
        const code = String(item?.countryCode ?? '').trim().toUpperCase();
        const resolved = /^[A-Z]{2}$/.test(code) ? code : countryCodeFor(item?.country);
        delete address.countryCode;
        if (resolved) address.countryCode = resolved;
        return address;
    });
}

function websiteFrom(list) {
    return (Array.isArray(list) ? list : [])
        .map((item) => {
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object') return item.value;
            return undefined;
        })
        .find((value) => typeof value === 'string' && value.trim());
}

export function candidateFromPicked(picked) {
    const source = picked && typeof picked === 'object' ? picked : {};
    const normalized = normalizeContactProfile({
        phones: pointsFrom(source.phones, phoneLabelFrom),
        emails: pointsFrom(source.emails, emailLabelFrom),
        postalAddresses: postalFrom(source.postalAddresses),
        website: websiteFrom(source.urls),
        birthday: birthdayFrom(source.birthday),
    });
    const phones = (normalized.phones ?? []).filter(isPhone);
    const emails = (normalized.emails ?? []).filter(isEmail);
    const postalAddresses = (normalized.postalAddresses ?? []).filter(isPostalAddress);
    const website = isWebsite(normalized.website) ? normalized.website : undefined;
    const birthday = isBirthday(normalized.birthday) ? normalized.birthday : null;
    const photo = photoFrom(source.image);
    const name = cleanContactName(source.name) || emails[0]?.value || '';
    const kept = phones.length + emails.length + postalAddresses.length
        + (website ? 1 : 0) + (birthday ? 1 : 0) + (photo ? 1 : 0);
    const offered = [source.phones, source.emails, source.postalAddresses].reduce(
        (total, list) => total + (Array.isArray(list) ? list.length : 0),
        0,
    ) + (Array.isArray(source.urls) ? source.urls.length : 0) + (source.birthday ? 1 : 0) + (source.image ? 1 : 0);
    return {
        card: 1,
        name,
        notes: '',
        entries: [],
        phones,
        emails,
        website,
        birthday,
        postalAddresses,
        photo,
        kept,
        dropped: Math.max(0, offered - kept),
    };
}
