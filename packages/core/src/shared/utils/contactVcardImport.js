// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CONTACT_VCARD_MAX_BYTES } from './contactImportFile.js';
import { planContactImport } from './contactImportPlan.js';
import { contactsFromVcard } from './vcard/contactsVcard.js';
import { decodeVcardBytes } from './vcard/vcardBytes.js';
import {
    MAX_VCARD_BYTES,
    MAX_VCARD_CARDS,
    VcardParseError,
} from './vcard/vcardLines.js';

function parseErrorResult(error) {
    const result = { error: error.code };
    if (error.code === 'TOO_MANY_CARDS') result.max = MAX_VCARD_CARDS;
    if (error.code === 'FILE_TOO_LARGE') result.max = MAX_VCARD_BYTES;
    return result;
}

export async function planVcardFile(file, existing) {
    if (Number.isFinite(file.size) && file.size > CONTACT_VCARD_MAX_BYTES) {
        return { error: 'FILE_TOO_LARGE', size: file.size, max: CONTACT_VCARD_MAX_BYTES };
    }

    const buffer = await file.arrayBuffer();
    let result;
    try {
        result = contactsFromVcard(decodeVcardBytes(new Uint8Array(buffer)));
    } catch (error) {
        if (error instanceof VcardParseError) return parseErrorResult(error);
        throw error;
    }

    const refused = result.refused.length;
    if (result.candidates.length === 0) return { error: 'NO_CONTACTS', refused };
    return {
        plan: planContactImport(Array.isArray(existing) ? existing : [], result.candidates),
        refused,
    };
}
