// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createContact, validateContact } from '../../../packages/core/src/schemas/contact.js';
import { migrateContact } from '../../../packages/core/src/schemas/migrations.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { emptyDocument, encodeDocument } from '../../../packages/core/src/storage/codec.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';

const KEY = new Uint8Array(32).fill(17);

function storedBetaContact() {
    return {
        ...createContact({
            name: 'Beta contact',
            phones: [{ label: 'mobile', value: '+1 555 010 2020' }],
            postalAddresses: [{
                label: 'home',
                street: '1 Test Lane',
                locality: 'Example City',
                countryCode: 'US',
            }],
        }),
        schemaVersion: 2,
    };
}

describe('contact beta schema version compatibility', () => {
    it('reads a v2 profile contact as v1 without changing its fields', () => {
        const stored = storedBetaContact();
        const migrated = migrateContact(stored);

        expect(migrated).toEqual({ ...stored, schemaVersion: 1 });
        expect(migrated).not.toBe(stored);
        expect(migrated.phones).toBe(stored.phones);
        expect(migrated.postalAddresses).toBe(stored.postalAddresses);
        expect(validateContact(migrated)).toEqual({ ok: true, errors: [] });
    });

    it('continues to refuse contact versions newer than the beta version', () => {
        expect(() => migrateContact({ ...storedBetaContact(), schemaVersion: 3 }))
            .toThrow('newer than target v1');
    });

    it('lists a stored v2 profile contact through Vault at v1', async () => {
        const stored = storedBetaContact();
        const document = emptyDocument();
        document.contacts.push(stored);
        const backend = new InMemoryBackend(await encodeDocument(KEY, document));
        const vault = new Vault({ backend, masterKey: KEY });
        await vault.open();

        const contacts = await vault.contacts.list();

        expect(contacts).toEqual([{ ...stored, schemaVersion: 1 }]);
        expect(validateContact(contacts[0]).ok).toBe(true);
    });
});
