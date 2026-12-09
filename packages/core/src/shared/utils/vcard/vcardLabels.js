// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

function valuesFrom(types) {
    const values = Array.isArray(types) ? types : [types];
    return values.flatMap((value) => String(value ?? '').split(','))
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
}

function valueFrom(label) {
    const value = String(label ?? '').trim().toLowerCase();
    return value.match(/^_\$!<(.+)>!\$_$/)?.[1] ?? value;
}

function labelFrom(types, abLabel, mappings) {
    const custom = valueFrom(abLabel);
    if (custom) {
        return mappings.find(({ aliases }) => aliases.includes(custom))?.label ?? 'other';
    }
    const typeValues = valuesFrom(types);
    return mappings.find(({ aliases }) => aliases.some((alias) => typeValues.includes(alias)))?.label
        ?? 'other';
}

const PHONE_MAPPINGS = [
    {
        label: 'mobile', // i18n-ignore: stored label identifier
        aliases: [
            'cell',
            'iphone',
            'mobile',
            'cnlabelphonenumberiphone',
            'cnlabelphonenumbermobile',
        ],
    },
    { label: 'home', aliases: ['home', 'cnlabelhome'] }, // i18n-ignore: stored label identifier
    { label: 'work', aliases: ['work', 'cnlabelwork'] }, // i18n-ignore: stored label identifier
];

const EMAIL_MAPPINGS = [
    { label: 'home', aliases: ['home', 'cnlabelhome'] }, // i18n-ignore: stored label identifier
    { label: 'work', aliases: ['work', 'cnlabelwork'] }, // i18n-ignore: stored label identifier
];

const POSTAL_MAPPINGS = [
    { label: 'home', aliases: ['home', 'cnlabelhome'] }, // i18n-ignore: stored label identifier
    { label: 'shipping', aliases: ['x-shipping', 'shipping'] }, // i18n-ignore: stored label identifier
    { label: 'billing', aliases: ['x-billing', 'billing'] }, // i18n-ignore: stored label identifier
];

const PHONE_TYPES = new Map([['mobile', 'cell'], ['home', 'home'], ['work', 'work']]);
const EMAIL_TYPES = new Map([['home', 'home'], ['work', 'work']]);
const POSTAL_TYPES = new Map([
    ['home', 'home'],
    ['shipping', 'x-shipping'],
    ['billing', 'x-billing'],
]);

export function phoneLabelFrom(types, abLabel) {
    return labelFrom(types, abLabel, PHONE_MAPPINGS);
}

export function emailLabelFrom(types, abLabel) {
    return labelFrom(types, abLabel, EMAIL_MAPPINGS);
}

export function postalLabelFrom(types, abLabel) {
    return labelFrom(types, abLabel, POSTAL_MAPPINGS);
}

export function phoneTypeFor(label) {
    return PHONE_TYPES.get(valueFrom(label)) ?? null;
}

export function emailTypeFor(label) {
    return EMAIL_TYPES.get(valueFrom(label)) ?? null;
}

export function postalTypeFor(label) {
    return POSTAL_TYPES.get(valueFrom(label)) ?? null;
}
