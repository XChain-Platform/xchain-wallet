// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from 'vitest';
import { contactsToVcard } from '../../../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';

const full = {
    name: 'Ada Lovelace',
    notes: 'Met, once\; twice',
    phones: [{ label: 'mobile', value: '+1 555 0100' }],
    emails: [{ label: 'work', value: 'ada@example.com' }],
    postalAddresses: [
        { label: 'home', street: '1 Main St', locality: 'Town', region: 'CA', postalCode: '90210', countryCode: 'US' },
        { label: 'shipping', recipient: 'Ada L', street: '2 Dock Rd', country: 'Canada' },
    ],
    website: 'https://example.com',
    birthday: '--04-12',
    entries: [
        { chain: 'bitcoin', address: 'addr1', label: 'Main' },
        { chain: 'litecoin', address: 'addr2', label: 'Spare\; one' },
    ],
    look: { image: 'data:image/png;base64,iVBORw0KGgo=' },
};

const lines = (text) => text.split('\r\n');

describe('contactsToVcard', () => {
    it('writes every field in order', () => {
        expect(lines(contactsToVcard([full]))).toEqual([
            'BEGIN:VCARD',
            'VERSION:3.0',
            'FN:Ada Lovelace',
            'N:;Ada Lovelace;;;',
            'TEL;TYPE=cell:+1 555 0100',
            'EMAIL;TYPE=work:ada@example.com',
            'item1.ADR;TYPE=home:;;1 Main St;Town;CA;90210;United States',
            'item2.ADR;TYPE=x-shipping:;;2 Dock Rd;;;;Canada',
            'item2.X-ABLabel:Shipping',
            'item2.X-XCHAIN-RECIPIENT:Ada L',
            'URL:https://example.com',
            'BDAY:--0412',
            'NOTE:Met\\, once\\; twice',
            'PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=',
            'X-XCHAIN-ADDRESS;TYPE=bitcoin:addr1;Main',
            'X-XCHAIN-ADDRESS;TYPE=litecoin:addr2;Spare\\; one',
            'END:VCARD',
            '',
        ]);
    });

    it('omits crypto addresses when the switch is off', () => {
        expect(contactsToVcard([full], { includeCryptoAddresses: false })).not.toContain('X-XCHAIN-ADDRESS');
    });

    it('writes only name, note and addresses for a contact with no profile', () => {
        const out = contactsToVcard([{ name: 'Bob', notes: 'hi', entries: [] }]);
        expect(lines(out)).toEqual([
            'BEGIN:VCARD', 'VERSION:3.0', 'FN:Bob', 'N:;Bob;;;', 'NOTE:hi', 'END:VCARD', '',
        ]);
    });

    it('writes one card per contact', () => {
        expect(contactsToVcard([full, full]).match(/BEGIN:VCARD/g)).toHaveLength(2);
    });
});
