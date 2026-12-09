// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
    parseProperty,
    splitStructured,
    splitVcards,
} from '../../../../../packages/core/src/shared/utils/vcard/vcardLines.js';

const fixtureNames = [
    'apple-3.0.vcf',
    'google-3.0.vcf',
    'outlook-2.1.vcf',
    'xchain-3.0.vcf',
    'generic-4.0.vcf',
];

function readFixture(name) {
    return readFileSync(`test/unit/fixtures/vcard/${name}`, 'utf8');
}

function parseFixture(name) {
    const source = readFixture(name);
    expect(source).toContain('\r\n');
    expect(source.replaceAll('\r\n', '')).not.toContain('\n');
    const cards = splitVcards(source);
    expect(cards).toHaveLength(1);
    return cards[0].map((line) => parseProperty(line));
}

function property(properties, name) {
    return properties.find((entry) => entry.name === name);
}

describe('vendor vCard fixtures', () => {
    it.each(fixtureNames)('uses CRLF and contains one parseable card in %s', (name) => {
        expect(parseFixture(name).length).toBeGreaterThan(0);
    });

    it('captures Apple grouping, image, and yearless birthday fields', async () => {
        const properties = parseFixture('apple-3.0.vcf');
        const address = property(properties, 'ADR');
        const label = properties.find((entry) => (
            entry.name === 'X-ABLABEL' && entry.group === address.group
        ));
        const photo = property(properties, 'PHOTO');
        const birthday = property(properties, 'BDAY');
        const jpeg = Buffer.from(photo.value, 'base64');
        const image = sharp(jpeg);
        const metadata = await image.metadata();
        const decoded = await image.raw().toBuffer({ resolveWithObject: true });

        expect(address).toMatchObject({ group: 'item1', params: { TYPE: ['HOME'] } });
        expect(label).toMatchObject({ group: 'item1', value: 'Shipping' });
        expect(property(properties, 'TEL').params).toEqual({ TYPE: ['pref', 'CELL'] });
        expect(photo.params).toEqual({ ENCODING: ['b'], TYPE: ['JPEG'] });
        expect(jpeg.length).toBeLessThan(2 * 1024);
        expect(metadata).toMatchObject({ format: 'jpeg', width: 1, height: 1 });
        expect(decoded.info).toMatchObject({ width: 1, height: 1, channels: 3 });
        expect(decoded.data).toHaveLength(3);
        expect(birthday).toMatchObject({
            params: { 'X-APPLE-OMIT-YEAR': ['1604'] },
            value: '1604-04-12',
        });
    });

    it('captures Google phone, email, and country fields', () => {
        const properties = parseFixture('google-3.0.vcf');
        const emails = properties.filter((entry) => entry.name === 'EMAIL');

        expect(property(properties, 'TEL').params).toEqual({ TYPE: ['CELL'] });
        expect(emails).toHaveLength(2);
        expect(emails.map((email) => email.params)).toEqual([
            { TYPE: ['HOME'] },
            { TYPE: ['WORK'] },
        ]);
        expect(emails.map((email) => email.value)).toEqual([
            'orin.vale@example.com',
            'orin.vale@example.org',
        ]);
        expect(property(properties, 'ADR').params).toEqual({ TYPE: ['HOME'] });
        expect(splitStructured(property(properties, 'ADR').value).at(-1)).toBe('United States');
    });

    it('captures Outlook bare parameters and decodes a soft-broken UTF-8 value', () => {
        const properties = parseFixture('outlook-2.1.vcf');
        const note = property(properties, 'NOTE');

        expect(readFixture('outlook-2.1.vcf')).toContain('planning=20=\r\nsession');
        expect(property(properties, 'TEL').params).toEqual({ TYPE: ['CELL', 'VOICE'] });
        expect(note.params).toEqual({ ENCODING: ['QUOTED-PRINTABLE'], CHARSET: ['UTF-8'] });
        expect(note.value).toBe('Café planning session');
    });

    it('captures XChain recipient and crypto address extensions', () => {
        const properties = parseFixture('xchain-3.0.vcf');
        const address = property(properties, 'ADR');

        expect(address).toMatchObject({ group: 'item1', params: { TYPE: ['x-shipping'] } });
        expect(property(properties, 'X-XCHAIN-RECIPIENT')).toMatchObject({
            group: address.group,
            value: 'Mara Copper',
        });
        expect(property(properties, 'X-XCHAIN-ADDRESS')).toMatchObject({
            params: { TYPE: ['bitcoin'] },
            value: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT;Cold storage',
        });
    });

    it('captures generic vCard 4.0 phone, data URI photo, and partial birthday fields', () => {
        const properties = parseFixture('generic-4.0.vcf');

        expect(property(properties, 'VERSION').value).toBe('4.0');
        expect(property(properties, 'TEL').params).toEqual({ TYPE: ['cell'] });
        expect(property(properties, 'ADR').params).toEqual({ TYPE: ['home'] });
        expect(property(properties, 'PHOTO').value).toMatch(/^data:image\/png;base64,/);
        expect(property(properties, 'BDAY').value).toBe('--0412');
    });
});
