// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { contactsToCsv } from './contactsCsv.js';
import { contactCardFileName } from './contactsFileSave.js';
import { contactsToVcard } from './vcard/contactsToVcard.js';

export function contactsExportFile(
    format,
    list,
    { includeCryptoAddresses = true, now = Date.now() } = {},
) {
    const contacts = Array.isArray(list) ? list : [];
    const date = new Date(now).toISOString().slice(0, 10);

    if (format === 'json') {
        return {
            fileName: `contacts-${date}.json`,
            text: JSON.stringify(contacts, null, 2),
            type: 'application/json',
        };
    }
    if (format === 'csv') {
        return {
            fileName: `contacts-${date}.csv`,
            text: contactsToCsv(contacts),
            type: 'text/csv;charset=utf-8',
        };
    }
    if (format === 'vcard') {
        return {
            fileName: contactCardFileName(null, now),
            text: contactsToVcard(contacts, { includeCryptoAddresses }),
            type: 'text/vcard',
        };
    }
    throw new RangeError(`Unsupported contacts export format: ${format}`);
}
