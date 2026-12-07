// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { contactsFromVcard } from '../../../../../packages/core/src/shared/utils/vcard/contactsVcard.js';

const card = (...lines) => ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n');

describe('contactsFromVcard', () => {
    it('reads name, phone, email, first url and notes', () => {
        const { candidates, refused } = contactsFromVcard(card(
            'FN:Ada Lovelace',
            'TEL;TYPE=CELL:+1 555 010 1234',
            'item1.EMAIL:ada@example.com',
            'item1.X-ABLabel:_$!<Work>!$_',
            'URL:https://example.com',
            'URL:https://other.example.com',
            'NOTE:one',
            'NOTE:two\\nlines',
            'X-FOO:bar',
        ));
        expect(refused).toEqual([]);
        expect(candidates).toHaveLength(1);
        expect(candidates[0]).toMatchObject({
            card: 1,
            name: 'Ada Lovelace',
            notes: 'one\ntwo\nlines',
            entries: [],
            phones: [{ label: 'mobile', value: '+1 555 010 1234' }],
            emails: [{ label: 'work', value: 'ada@example.com' }],
            website: 'https://example.com',
            birthday: null,
            postalAddresses: [],
            photo: null,
            kept: 4,
            dropped: 2,
        });
    });

    it('does not keep a later url when the first url is invalid', () => {
        const { candidates } = contactsFromVcard(card(
            'FN:Ada Lovelace',
            'URL:not a website',
            'URL:https://example.com',
        ));
        expect(candidates[0]).toMatchObject({ website: null, kept: 0, dropped: 2 });
    });

    it('resolves the name from N, ORG, then the first email', () => {
        const { candidates } = contactsFromVcard([
            card('N:Lovelace;Ada;Augusta;;'),
            card('ORG:Analytical Engines;Sales'),
            card('EMAIL:who@example.com'),
        ].join('\r\n'));
        expect(candidates.map((c) => c.name)).toEqual([
            'Ada Augusta Lovelace', 'Analytical Engines', 'who@example.com',
        ]);
    });

    it('refuses a card with no name or a name over 200 characters, naming the card only', () => {
        const long = 'x'.repeat(201);
        const { candidates, refused } = contactsFromVcard([
            card('NOTE:secret'),
            card('FN:Fine'),
            card(`FN:${long}`),
        ].join('\r\n'));
        expect(candidates.map((c) => c.name)).toEqual(['Fine']);
        expect(refused).toEqual([
            { card: 1, reason: 'has no name' },
            { card: 3, reason: 'name is over 200 characters' },
        ]);
        expect(JSON.stringify(refused)).not.toContain(long);
        expect(JSON.stringify(refused)).not.toContain('secret');
    });

    it('drops, never truncates, notes over 2,000 characters and values over a cap', () => {
        const at = 'n'.repeat(2000);
        const over = 'n'.repeat(2001);
        const phones = Array.from({ length: 11 }, (_, i) => `TEL:555 010 ${1000 + i}`);
        const result = contactsFromVcard([
            card('FN:A', `NOTE:${at}`),
            card('FN:B', `NOTE:${over}`, `URL:https://example.com/${'p'.repeat(500)}`, ...phones),
        ].join('\r\n'));
        expect(result.candidates[0].notes).toBe(at);
        const b = result.candidates[1];
        expect(b.notes).toBe('');
        expect(b.website).toBeNull();
        expect(b.phones).toHaveLength(10);
        expect(b.dropped).toBe(3);
        expect(b.kept).toBe(10);
    });

    it('reads grouped Apple postal fields and every birthday spelling', () => {
        const { candidates } = contactsFromVcard([
            card(
                'FN:Ada Lovelace',
                'item1.ADR;TYPE=HOME:box 5;Floor 2;123 Main St;Boston;MA;02110;United States',
                'item1.X-ABLabel:_$!<Shipping>!$_',
                'item1.X-XCHAIN-RECIPIENT:Augusta Ada King',
                'BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-12',
            ),
            card('FN:Basic full', 'BDAY:19850412T000000Z'),
            card('FN:Basic partial', 'BDAY:--0412'),
            card('FN:Extended full', 'BDAY:1985-04-12'),
        ].join('\r\n'));
        expect(candidates[0]).toMatchObject({
            birthday: '--04-12',
            postalAddresses: [{
                label: 'shipping', recipient: 'Augusta Ada King', street: '123 Main St',
                extended: 'Floor 2', locality: 'Boston', region: 'MA', postalCode: '02110',
                country: 'United States', countryCode: 'US',
            }],
            kept: 2,
            dropped: 1,
        });
        expect(candidates.slice(1).map(({ birthday }) => birthday)).toEqual([
            '1985-04-12', '--04-12', '1985-04-12',
        ]);
    });

    it('keeps safe inline photos and drops URL and over-dimension photos', () => {
        const good = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
        const huge = 'iVBORw0KGgoAAAANSUhEUgAAdTAAAAAB';
        const { candidates } = contactsFromVcard(card(
            'FN:Ada Lovelace',
            'PHOTO:https://example.com/ada.jpg',
            `PHOTO;ENCODING=b;TYPE=PNG:${huge}`,
            `PHOTO:data:image/png;base64,${good}`,
        ));
        expect(candidates[0]).toMatchObject({
            photo: { type: 'image/png', base64: good },
            kept: 1,
            dropped: 2,
        });
    });

    it('validates crypto type, cleans bidi labels, and counts an overlong label', () => {
        const bitcoin = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
        const litecoin = 'LM2WMpR1Rp6j3Sa59cMXMs1SPzj9eXpGc1';
        const { candidates } = contactsFromVcard(card(
            'FN:Ada Lovelace',
            `X-XCHAIN-ADDRESS;TYPE=bitcoin:${litecoin};wrong coin`,
            `X-XCHAIN-ADDRESS;TYPE=bitcoin:${bitcoin};\u202EHome\u202C`,
            `X-XCHAIN-ADDRESS;TYPE=bitcoin:${bitcoin};${'x'.repeat(101)}`,
        ));
        expect(candidates[0]).toMatchObject({
            entries: [
                { chain: 'bitcoin', address: bitcoin, label: 'Home' },
                { chain: 'bitcoin', address: bitcoin, label: '' },
            ],
            kept: 2,
            dropped: 2,
        });
    });
});
