// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { validateContactProfile } from '../../packages/core/src/schemas/contactProfile.js';

export function markedProfile() {
    const profile = {
        phones: [
            { label: 'mobile', value: '+1 555 0137 4401' },
            { label: 'work', value: '+1 555 0137 4402' },
        ],
        emails: [
            { label: 'home', value: 'cfpmark-email-1@example.com' },
            { label: 'work', value: 'cfpmark-email-2@example.com' },
        ],
        postalAddresses: [
            {
                label: 'home',
                recipient: 'cfpmark-recipient-1',
                street: 'cfpmark-street-1',
                extended: 'cfpmark-extended-1',
                locality: 'cfpmark-locality-1',
                region: 'cfpmark-region-1',
                postalCode: 'cfpmark-postal-1',
                country: 'cfpmark-country-1',
            },
            {
                label: 'shipping',
                recipient: 'cfpmark-recipient-2',
                street: 'cfpmark-street-2',
                extended: 'cfpmark-extended-2',
                locality: 'cfpmark-locality-2',
                region: 'cfpmark-region-2',
                postalCode: 'cfpmark-postal-2',
                country: 'cfpmark-country-2',
            },
        ],
        website: 'https://cfpmark-site.example.org/',
        birthday: '1987-06-24',
    };
    const markers = [
        ...profile.phones.map(({ value }) => value),
        ...profile.emails.map(({ value }) => value),
        ...profile.postalAddresses.flatMap((address) => [
            address.recipient,
            address.street,
            address.extended,
            address.locality,
            address.region,
            address.postalCode,
            address.country,
        ]),
        profile.website,
        profile.birthday,
    ];
    const errors = validateContactProfile(profile);
    if (errors.length > 0) throw new Error(`Invalid marked profile: ${errors.join(', ')}`);

    return { profile, markers };
}

function storeText(value) {
    if (typeof value === 'string') return value;
    const type = Object.prototype.toString.call(value);
    if (type === '[object Uint8Array]') return new TextDecoder().decode(value);
    if (type === '[object ArrayBuffer]') return new TextDecoder().decode(new Uint8Array(value));
    return JSON.stringify(value);
}

export function findMarkerStores(stores, markers) {
    return Object.entries(stores)
        .filter(([, value]) => {
            const text = storeText(value);
            return typeof text === 'string' && markers.some((marker) => text.includes(marker));
        })
        .map(([name]) => name)
        .sort();
}
