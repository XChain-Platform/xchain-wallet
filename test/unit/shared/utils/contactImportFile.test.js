// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    CONTACT_IMPORT_MAX_BYTES,
    CONTACT_IMPORT_TYPES,
    CONTACT_VCARD_MAX_BYTES,
    contactImportByteLimit,
    contactImportKind,
} from '../../../../packages/core/src/shared/utils/contactImportFile.js';

describe('contactImportKind', () => {
    it.each([
        [{ name: 'a.vcf' }, 'vcard'],
        [{ name: 'A.VCF' }, 'vcard'],
        [{ type: 'text/vcard' }, 'vcard'],
        [{ type: 'text/x-vcard' }, 'vcard'],
        [{ name: 'a.json' }, 'json'],
        [{ name: 'a.csv' }, 'csv'],
        [{ type: 'application/json' }, 'json'],
        [{ type: 'text/csv' }, 'csv'],
    ])('classifies %o as %s', (file, kind) => {
        expect(contactImportKind(file)).toBe(kind);
    });

    it('lets a recognized extension decide before the type', () => {
        expect(contactImportKind({ name: 'a.vcf', type: 'application/json' })).toBe('vcard');
    });

    it('uses a recognized type when the extension is not recognized', () => {
        expect(contactImportKind({ name: 'a.txt', type: 'text/csv' })).toBe('csv');
    });

    it('returns unknown when both the name and type are absent', () => {
        expect(contactImportKind({})).toBe('unknown');
    });

    it.each([
        { name: 'a.txt' },
        { name: 'a.xlsx', type: 'application/vnd.ms-excel' },
        null,
    ])('rejects unsupported file metadata %o', (file) => {
        expect(contactImportKind(file)).toBeNull();
    });
});

describe('contactImportByteLimit', () => {
    it('uses the vCard limit for vCard files', () => {
        expect(contactImportByteLimit('vcard')).toBe(CONTACT_VCARD_MAX_BYTES);
        expect(CONTACT_VCARD_MAX_BYTES).toBe(10 * 1024 * 1024);
    });

    it('uses the standard limit for every other kind', () => {
        expect(contactImportByteLimit('json')).toBe(CONTACT_IMPORT_MAX_BYTES);
        expect(contactImportByteLimit('csv')).toBe(CONTACT_IMPORT_MAX_BYTES);
        expect(contactImportByteLimit('unknown')).toBe(CONTACT_IMPORT_MAX_BYTES);
        expect(contactImportByteLimit(null)).toBe(CONTACT_IMPORT_MAX_BYTES);
        expect(CONTACT_IMPORT_MAX_BYTES).toBe(2 * 1024 * 1024);
    });
});

describe('CONTACT_IMPORT_TYPES', () => {
    it('starts with the existing accept entries in order', () => {
        expect(CONTACT_IMPORT_TYPES.slice(0, 4)).toEqual([
            'application/json',
            'text/csv',
            '.json',
            '.csv',
        ]);
        expect(Object.isFrozen(CONTACT_IMPORT_TYPES)).toBe(true);
    });
});
