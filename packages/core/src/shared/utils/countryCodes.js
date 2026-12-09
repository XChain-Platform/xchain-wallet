// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const EXCLUDED_CODES = new Set([
    'EU', 'EZ', 'UN', 'QO', 'ZZ', 'XA', 'XB',
    'AC', 'CP', 'CQ', 'DG', 'EA', 'IC', 'TA',
    'AN', 'BU', 'CS', 'DD', 'DY', 'FX', 'HV', 'NH', 'RH', 'SU', 'TP', 'UK', 'VD', 'YD', 'YU', 'ZR',
]);
const DISPLAY_NAMES = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

function searchKey(value) {
    return String(value ?? '').trim().normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en');
}

const options = [];
for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
        const value = String.fromCharCode(first, second);
        const label = DISPLAY_NAMES.of(value);
        if (label && !EXCLUDED_CODES.has(value)) options.push(Object.freeze({ value, label }));
    }
}

export const COUNTRY_OPTIONS = Object.freeze(
    options.sort((left, right) => left.label.localeCompare(right.label, 'en')),
);

const BY_CODE = new Map(COUNTRY_OPTIONS.map(({ value, label }) => [value, label]));
const BY_TEXT = new Map(COUNTRY_OPTIONS.flatMap(({ value, label }) => [
    [searchKey(value), value],
    [searchKey(label), value],
]));
for (const alias of ['USA', 'U.S.']) BY_TEXT.set(searchKey(alias), 'US');
for (const alias of ['UK', 'U.K.']) BY_TEXT.set(searchKey(alias), 'GB');

export function countryCodeFor(text) {
    return BY_TEXT.get(searchKey(text)) || null;
}

export function countryNameFor(code) {
    return BY_CODE.get(String(code ?? '').trim().toUpperCase()) || null;
}
