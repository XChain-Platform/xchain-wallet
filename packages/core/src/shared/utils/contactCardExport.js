// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { contactCardFileName, saveContactCard } from './contactsFileSave.js';
import { contactsToVcard } from './vcard/contactsToVcard.js';

export function exportContactCard(
    contact,
    { includeCryptoAddresses = true, now = Date.now(), env = globalThis } = {},
) {
    return saveContactCard(
        contactCardFileName(contact, now),
        contactsToVcard([contact], { includeCryptoAddresses }),
        env,
    );
}
