// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { contactsToVcard } from '../../packages/core/src/shared/utils/vcard/contactsToVcard.js';

const contact = {
    name: 'Ada Lovelace',
    phones: [{ label: 'mobile', value: '+1 202 555 0100' }],
    emails: [{ label: 'work', value: 'ada@example.com' }],
    postalAddresses: [
        {
            label: 'home',
            street: '1 Main St',
            locality: 'Town',
            region: 'CA',
            postalCode: '90210',
            countryCode: 'US',
        },
        {
            label: 'shipping',
            recipient: 'Ada L',
            street: '2 Dock Rd',
            locality: 'Port',
            region: 'ON',
            postalCode: 'K1A 0B1',
            country: 'Canada',
        },
    ],
    entries: [{ chain: 'bitcoin', address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', label: 'Main' }],
};

process.stdout.write(contactsToVcard([contact], { includeCryptoAddresses: true }));
