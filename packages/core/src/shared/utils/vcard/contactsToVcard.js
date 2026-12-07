// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { countryNameFor } from '../countryCodes.js';
import { emailTypeFor, phoneTypeFor, postalTypeFor } from './vcardLabels.js';
import { escapeText, property } from './vcardWrite.js';

const IMAGE_TYPES = { png: 'PNG', jpeg: 'JPEG', gif: 'GIF', webp: 'WEBP' };
const IMAGE_URL = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+=*)$/;
const APPLE_LABELS = { shipping: 'Shipping', billing: 'Billing' };

function typed(type) {
    return type ? { TYPE: type } : null;
}

function birthdayValue(birthday) {
    const text = String(birthday);
    return (text.startsWith('--') ? '--' : '') + text.replace(/-/g, '');
}

function postalLines(address, index) {
    const group = `item${index + 1}`;
    const country = address.country || (address.countryCode ? countryNameFor(address.countryCode) : '');
    const parts = [
        '', address.extended, address.street, address.locality,
        address.region, address.postalCode, country,
    ].map((part) => escapeText(part ?? '')).join(';');
    const lines = [property('ADR', typed(postalTypeFor(address.label)), parts, group)];
    if (APPLE_LABELS[address.label]) {
        lines.push(property('X-ABLabel', null, APPLE_LABELS[address.label], group));
    }
    if (address.recipient) {
        lines.push(property('X-XCHAIN-RECIPIENT', null, escapeText(address.recipient), group));
    }
    return lines;
}

function cardLines(contact, includeCryptoAddresses) {
    const name = escapeText(contact.name);
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', property('FN', null, name), property('N', null, `;${name};;;`)];
    for (const phone of contact.phones ?? []) {
        lines.push(property('TEL', typed(phoneTypeFor(phone.label)), escapeText(phone.value)));
    }
    for (const email of contact.emails ?? []) {
        lines.push(property('EMAIL', typed(emailTypeFor(email.label)), escapeText(email.value)));
    }
    (contact.postalAddresses ?? []).forEach((address, index) => {
        lines.push(...postalLines(address, index));
    });
    if (contact.website) lines.push(property('URL', null, escapeText(contact.website)));
    if (contact.birthday) lines.push(property('BDAY', null, birthdayValue(contact.birthday)));
    if (contact.notes) lines.push(property('NOTE', null, escapeText(contact.notes)));
    const image = IMAGE_URL.exec(contact.look?.image ?? '');
    if (image) {
        lines.push(property('PHOTO', { ENCODING: 'b', TYPE: IMAGE_TYPES[image[1]] }, image[2]));
    }
    if (includeCryptoAddresses) {
        for (const entry of contact.entries ?? []) {
            lines.push(property(
                'X-XCHAIN-ADDRESS',
                { TYPE: entry.chain },
                `${escapeText(entry.address)};${escapeText(entry.label)}`,
            ));
        }
    }
    lines.push('END:VCARD');
    return lines;
}

/**
 * @param {Array<Record<string, any>>} contacts
 * @param {{ includeCryptoAddresses?: boolean }} [options]
 * @returns {string}
 */
export function contactsToVcard(contacts, { includeCryptoAddresses = true } = {}) {
    return contacts
        .map((contact) => `${cardLines(contact, includeCryptoAddresses).join('\r\n')}\r\n`)
        .join('');
}
