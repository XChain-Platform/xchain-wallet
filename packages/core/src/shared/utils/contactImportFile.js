// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export const CONTACT_IMPORT_TYPES = Object.freeze([
    'application/json',
    'text/csv',
    '.json',
    '.csv',
    'text/vcard',
    'text/x-vcard',
    '.vcf',
]);

export const CONTACT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const CONTACT_VCARD_MAX_BYTES = 10 * 1024 * 1024;

export function contactImportKind(file) {
    if (!file) return null;

    const name = String(file.name ?? '').toLowerCase();
    const type = String(file.type ?? '').toLowerCase();

    if (name.endsWith('.vcf')) return 'vcard';
    if (name.endsWith('.json')) return 'json';
    if (name.endsWith('.csv')) return 'csv';

    if (type === 'text/vcard' || type === 'text/x-vcard') return 'vcard';
    if (type === 'application/json') return 'json';
    if (type === 'text/csv') return 'csv';

    return name || type ? null : 'unknown';
}

export function contactImportByteLimit(kind) {
    return kind === 'vcard' ? CONTACT_VCARD_MAX_BYTES : CONTACT_IMPORT_MAX_BYTES;
}
