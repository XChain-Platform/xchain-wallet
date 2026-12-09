// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import { listContacts, saveContacts } from '../../../packages/core/src/flows/contacts.js';
import { recordsForImport } from '../../../packages/core/src/shared/utils/contactImportPlan.js';
import { planPickedContact } from '../../../packages/core/src/shared/utils/contactPickImport.js';
import { planVcardFile } from '../../../packages/core/src/shared/utils/contactVcardImport.js';
import { contactsToVcard } from '../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';
import {
    openCountedContactsVault,
    profileContacts,
} from '../../helpers/contactsReadFixtures.js';

function vcardFile(contacts) {
    const bytes = new TextEncoder().encode(contactsToVcard(contacts));
    return {
        size: bytes.byteLength,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
}

const pickedContact = {
    name: 'Pick Fixture',
    phones: [{ label: 'mobile', value: '+1 555 0100' }],
    emails: [{ label: 'work', value: 'pick.fixture@example.com' }],
    postalAddresses: [{
        label: 'home',
        street: '1 Example Street',
        extended: '',
        locality: 'Springfield',
        region: 'IL',
        postalCode: '62701',
        country: 'United States',
        countryCode: 'US',
    }],
    urls: [],
    birthday: null,
    image: null,
};

describe('contact import pipeline read count', () => {
    it('plans and saves vCard files with fixed vault calls independent of card count', async () => {
        const observations = [];

        for (const count of [10, 500]) {
            const { vault, counts } = await openCountedContactsVault(profileContacts(10, { prefix: 's' }));
            const existing = await listContacts({ vault });
            const result = await planVcardFile(
                vcardFile(profileContacts(count, { prefix: 'n' })),
                existing,
            );

            expect(result.refused).toBe(0);
            expect(result.plan).toHaveLength(count);
            expect(counts()).toEqual({ list: 1, putMany: 0, save: 0 });

            const { records, expectedUpdatedAt } = recordsForImport(result.plan);
            const saved = await saveContacts({ vault, records, expectedUpdatedAt });

            expect(saved.failures).toEqual([]);
            expect(await vault.contacts.count()).toBe(count + 10);
            expect(counts()).toEqual({ list: 2, putMany: 1, save: 1 });
            observations.push(counts());
        }

        expect(observations[0]).toEqual(observations[1]);
    });

    it('plans and saves a picked contact with fixed vault calls independent of stored count', async () => {
        const observations = [];

        for (const count of [10, 1_000]) {
            const { vault, counts } = await openCountedContactsVault(profileContacts(count, { prefix: 's' }));
            const existing = await listContacts({ vault });
            const result = await planPickedContact(existing, async () => pickedContact);

            expect(result.status).toBe('review');
            expect(counts()).toEqual({ list: 1, putMany: 0, save: 0 });

            const { records, expectedUpdatedAt } = recordsForImport(result.plan);
            const saved = await saveContacts({ vault, records, expectedUpdatedAt });

            expect(saved.failures).toEqual([]);
            expect(saved.saved).toHaveLength(1);
            expect(saved.saved[0]).toMatchObject({
                phones: [{ label: 'mobile', value: '+1 555 0100' }],
                emails: [{ label: 'work', value: 'pick.fixture@example.com' }],
                postalAddresses: [{ locality: 'Springfield' }],
            });
            expect(await vault.contacts.count()).toBe(count + 1);
            expect(counts()).toEqual({ list: 2, putMany: 1, save: 1 });
            observations.push(counts());
        }

        expect(observations[0]).toEqual(observations[1]);
    });
});
