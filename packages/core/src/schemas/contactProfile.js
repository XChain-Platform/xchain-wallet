// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { cleanContactName } from './contact.js';
import { isPlainObject } from './validate.js';

export const CONTACT_PROFILE_KEYS = Object.freeze([
    'postalAddresses', 'phones', 'emails', 'website', 'birthday',
]);

export const CONTACT_PROFILE_LIMITS = Object.freeze({
    postalAddresses: 10,
    phones: 10,
    emails: 10,
    recipient: 100,
    street: 200,
    extended: 200,
    locality: 100,
    region: 100,
    postalCode: 20,
    country: 100,
    phone: 40,
    email: 254,
    website: 500,
});

export const POSTAL_LABELS = Object.freeze(['home', 'shipping', 'billing', 'other']);
export const POSTAL_ADDRESS_LABELS = POSTAL_LABELS;
export const PHONE_LABELS = Object.freeze(['mobile', 'home', 'work', 'other']);
export const EMAIL_LABELS = Object.freeze(['home', 'work', 'other']);

const POSTAL_TEXT_KEYS = Object.freeze([
    'recipient', 'street', 'extended', 'locality', 'region', 'postalCode', 'country',
]);
const POSTAL_KEYS = new Set(['label', ...POSTAL_TEXT_KEYS, 'countryCode']);
const POINT_KEYS = new Set(['label', 'value']);
const PHONE_CHARS = /^[\d\s+().\-/#*,xpw]*$/i;
const BIRTHDAY = /^(?:(\d{4,})-|--)(\d{2})-(\d{2})$/;

export function cleanProfileText(value, cap = Infinity) {
    return cleanContactName(value).slice(0, cap);
}

function hasOnlyKeys(value, keys) {
    return Object.keys(value).every((key) => keys.has(key));
}

function hasValidLabel(value, labels) {
    return typeof value === 'string' && labels.includes(value);
}

function isCappedString(value, cap) {
    return typeof value === 'string' && value.length <= cap;
}

export function isPostalAddress(value) {
    if (!isPlainObject(value) || !hasOnlyKeys(value, POSTAL_KEYS)) return false;
    if (!hasValidLabel(value.label, POSTAL_ADDRESS_LABELS)) return false;
    if (POSTAL_TEXT_KEYS.some((key) => (
        value[key] !== undefined && !isCappedString(value[key], CONTACT_PROFILE_LIMITS[key])
    ))) return false;
    if (value.countryCode !== undefined && (
        typeof value.countryCode !== 'string' || !/^[A-Z]{2}$/.test(value.countryCode)
    )) return false;
    return POSTAL_TEXT_KEYS.some((key) => value[key]?.length > 0)
        || value.countryCode !== undefined;
}

export function isPhone(value) {
    if (!isPlainObject(value) || !hasOnlyKeys(value, POINT_KEYS)) return false;
    if (!hasValidLabel(value.label, PHONE_LABELS)
        || !isCappedString(value.value, CONTACT_PROFILE_LIMITS.phone)) return false;
    const withoutExt = value.value.replace(/ext/gi, '');
    return (value.value.match(/\d/g) ?? []).length >= 3 && PHONE_CHARS.test(withoutExt);
}

export function isEmail(value) {
    if (!isPlainObject(value) || !hasOnlyKeys(value, POINT_KEYS)) return false;
    if (!hasValidLabel(value.label, EMAIL_LABELS)
        || !isCappedString(value.value, CONTACT_PROFILE_LIMITS.email)
        || /\s/.test(value.value)) return false;
    const parts = value.value.split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
    const dot = parts[1].indexOf('.');
    return dot > 0 && dot < parts[1].length - 1;
}

export function isWebsite(value) {
    if (!isCappedString(value, CONTACT_PROFILE_LIMITS.website) || value.length === 0) return false;
    try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
        return false;
    }
}

export function isBirthday(value) {
    if (typeof value !== 'string') return false;
    const match = BIRTHDAY.exec(value);
    if (!match) return false;
    const year = match[1] === undefined ? 2000 : Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (match[1] !== undefined && year < 1900) return false;
    if (month < 1 || month > 12 || day < 1) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day <= days[month - 1];
}

function validateList(record, errors, key, predicate) {
    const value = record[key];
    if (value === undefined) return;
    if (!Array.isArray(value)) {
        errors.push(`${key}: malformed`);
        return;
    }
    if (value.length > CONTACT_PROFILE_LIMITS[key]) errors.push(`${key}: too many`);
    value.forEach((item, index) => {
        if (!predicate(item)) errors.push(`${key}[${index}]: malformed`);
    });
}

export function validateContactProfile(record, errors = []) {
    validateList(record, errors, 'postalAddresses', isPostalAddress);
    validateList(record, errors, 'phones', isPhone);
    validateList(record, errors, 'emails', isEmail);
    if (record.website !== undefined && !isWebsite(record.website)) errors.push('website: malformed');
    if (record.birthday !== undefined && !isBirthday(record.birthday)) errors.push('birthday: malformed');
    return errors;
}

function cleanOptional(value, cap) {
    const cleaned = cleanProfileText(value, cap);
    return cleaned ? cleaned : undefined;
}

function normalizePostalAddress(value) {
    if (!isPlainObject(value)) return null;
    const address = {};
    const label = cleanOptional(value.label, Infinity);
    if (label !== undefined) address.label = label;
    for (const key of POSTAL_TEXT_KEYS) {
        const cleaned = cleanOptional(value[key], CONTACT_PROFILE_LIMITS[key]);
        if (cleaned !== undefined) address[key] = cleaned;
    }
    const countryCode = cleanOptional(value.countryCode, Infinity)?.toUpperCase();
    if (countryCode !== undefined) address.countryCode = countryCode;
    return Object.keys(address).some((key) => key !== 'label') ? address : null;
}

function normalizePoint(value, cap) {
    if (!isPlainObject(value)) return null;
    const item = {};
    const label = cleanOptional(value.label, Infinity);
    const point = cleanOptional(value.value, cap);
    if (label !== undefined) item.label = label;
    if (point !== undefined) item.value = point;
    return point === undefined ? null : item;
}

export function normalizeContactProfile(record) {
    const normalized = { ...record };
    for (const key of CONTACT_PROFILE_KEYS) delete normalized[key];

    const postalAddresses = Array.isArray(record.postalAddresses)
        ? record.postalAddresses.map(normalizePostalAddress).filter(Boolean)
            .slice(0, CONTACT_PROFILE_LIMITS.postalAddresses)
        : [];
    const phones = Array.isArray(record.phones)
        ? record.phones.map((value) => normalizePoint(value, CONTACT_PROFILE_LIMITS.phone)).filter(Boolean)
            .slice(0, CONTACT_PROFILE_LIMITS.phones)
        : [];
    const emails = Array.isArray(record.emails)
        ? record.emails.map((value) => normalizePoint(value, CONTACT_PROFILE_LIMITS.email)).filter(Boolean)
            .slice(0, CONTACT_PROFILE_LIMITS.emails)
        : [];
    if (postalAddresses.length > 0) normalized.postalAddresses = postalAddresses;
    if (phones.length > 0) normalized.phones = phones;
    if (emails.length > 0) normalized.emails = emails;

    const website = cleanOptional(record.website, CONTACT_PROFILE_LIMITS.website);
    const birthday = cleanOptional(record.birthday, Infinity);
    if (website !== undefined) normalized.website = website;
    if (birthday !== undefined) normalized.birthday = birthday;
    return normalized;
}
