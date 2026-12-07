// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { CONTACT_PROFILE_KEYS } from '../../schemas/contactProfile.js';

export function keepStoredProfiles(records, stored) {
    return records.map((record) => {
        if (!record || typeof record !== 'object' || Array.isArray(record)
            || CONTACT_PROFILE_KEYS.some((key) => Object.hasOwn(record, key))) return record;
        const contact = stored.find((item) => item?.id === record.id);
        if (!contact) return record;
        const kept = Object.fromEntries(CONTACT_PROFILE_KEYS
            .filter((key) => contact[key] !== undefined).map((key) => [key, contact[key]]));
        if (record.look === undefined && contact.look !== undefined) kept.look = contact.look;
        return { ...kept, ...record };
    });
}
