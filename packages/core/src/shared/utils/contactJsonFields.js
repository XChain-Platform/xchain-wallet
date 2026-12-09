// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { CONTACT_PROFILE_KEYS } from '../../schemas/contactProfile.js';
import { isPlainObject } from '../../schemas/validate.js';

export const CONTACT_JSON_FIELDS = Object.freeze([
    'schemaVersion', 'id', 'name', 'notes', 'entries', 'avatarSeed', 'look', 'createdAt', 'updatedAt',
    ...CONTACT_PROFILE_KEYS,
]);

const CONTACT_JSON_FIELD_SET = new Set(CONTACT_JSON_FIELDS);

export function unknownContactJsonField(record) {
    if (!isPlainObject(record)) return null;
    return Object.keys(record).find((key) => !CONTACT_JSON_FIELD_SET.has(key)) ?? null;
}
