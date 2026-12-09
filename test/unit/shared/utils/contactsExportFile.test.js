// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { contactsToCsv } from '../../../../packages/core/src/shared/utils/contactsCsv.js';
import { contactsExportFile } from '../../../../packages/core/src/shared/utils/contactsExportFile.js';

const NOW = Date.UTC(2026, 11, 1, 23, 30);
const CONTACTS = [{
    name: 'Ada Lovelace',
    entries: [{ chain: 'bitcoin', address: 'bc1qexample', label: 'Main' }],
}];

describe('contactsExportFile', () => {
    it('answers the dated file name and media type for each format', () => {
        expect(contactsExportFile('json', CONTACTS, { now: NOW })).toMatchObject({
            fileName: 'contacts-2026-12-01.json',
            type: 'application/json',
        });
        expect(contactsExportFile('csv', CONTACTS, { now: NOW })).toMatchObject({
            fileName: 'contacts-2026-12-01.csv',
            type: 'text/csv;charset=utf-8',
        });
        expect(contactsExportFile('vcard', CONTACTS, { now: NOW })).toMatchObject({
            fileName: 'contacts-2026-12-01.vcf',
            type: 'text/vcard',
        });
    });

    it('serializes JSON and treats a non-array list as empty', () => {
        expect(JSON.parse(contactsExportFile('json', CONTACTS, { now: NOW }).text))
            .toEqual(CONTACTS);
        expect(JSON.parse(contactsExportFile('json', null, { now: NOW }).text)).toEqual([]);
    });

    it('delegates CSV serialization', () => {
        expect(contactsExportFile('csv', CONTACTS, { now: NOW }).text)
            .toBe(contactsToCsv(CONTACTS));
    });

    it('includes crypto addresses by default and can omit them', () => {
        expect(contactsExportFile('vcard', CONTACTS, { now: NOW }).text)
            .toContain('X-XCHAIN-ADDRESS');
        expect(contactsExportFile('vcard', CONTACTS, {
            includeCryptoAddresses: false,
            now: NOW,
        }).text).not.toContain('X-XCHAIN-ADDRESS');
    });

    it('rejects an unsupported format', () => {
        expect(() => contactsExportFile('xml', CONTACTS, { now: NOW })).toThrow(RangeError);
    });
});
