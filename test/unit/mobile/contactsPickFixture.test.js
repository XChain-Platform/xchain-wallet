// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    PICK_FIXTURE_CONTACT,
    dataInsertArgs,
    deviceShellQuote,
    hasReadContactsPermission,
    pickCallLogged,
    rawContactDeleteArgs,
    rawContactIdsFrom,
    rawContactInsertArgs,
} from '../../../packages/mobile/scripts/contacts-pick-fixture.js';

describe('contacts pick fixture arguments', () => {
    it('quotes spaces and single quotes for the device shell', () => {
        expect(deviceShellQuote("Pick Fixture's phone"))
            .toBe("'Pick Fixture'\\''s phone'");
    });

    it('builds the raw contact insert arguments with null account bindings', () => {
        expect(rawContactInsertArgs()).toEqual([
            'shell',
            'content',
            'insert',
            '--uri',
            'content://com.android.contacts/raw_contacts',
            '--bind',
            'account_name:n:',
            '--bind',
            'account_type:n:',
        ]);
    });

    it('reads raw contact ids in query row order', () => {
        const output = [
            'Row: 0 _id=17',
            'Row: 1 _id=42',
        ].join('\n');

        expect(rawContactIdsFrom(output)).toEqual([17, 42]);
        expect(rawContactIdsFrom('No result found.')).toEqual([]);
    });

    it('builds structured name, mobile phone, work email and home postal rows', () => {
        expect(Object.isFrozen(PICK_FIXTURE_CONTACT)).toBe(true);
        expect(Object.isFrozen(PICK_FIXTURE_CONTACT.postal)).toBe(true);
        expect(PICK_FIXTURE_CONTACT).toEqual({
            name: 'Pick Fixture',
            phone: '+1 555 0100',
            email: 'pick.fixture@example.com',
            postal: {
                street: '1 Example Street',
                city: 'Springfield',
                region: 'IL',
                postcode: '62701',
                country: 'United States',
            },
        });
        expect(dataInsertArgs(42)).toEqual([
            [
                'shell', 'content', 'insert',
                '--uri', 'content://com.android.contacts/data',
                '--bind', 'raw_contact_id:i:42',
                '--bind', "mimetype:s:'vnd.android.cursor.item/name'",
                '--bind', "data1:s:'Pick Fixture'",
            ],
            [
                'shell', 'content', 'insert',
                '--uri', 'content://com.android.contacts/data',
                '--bind', 'raw_contact_id:i:42',
                '--bind', "mimetype:s:'vnd.android.cursor.item/phone_v2'",
                '--bind', "data1:s:'+1 555 0100'",
                '--bind', 'data2:i:2',
            ],
            [
                'shell', 'content', 'insert',
                '--uri', 'content://com.android.contacts/data',
                '--bind', 'raw_contact_id:i:42',
                '--bind', "mimetype:s:'vnd.android.cursor.item/email_v2'",
                '--bind', "data1:s:'pick.fixture@example.com'",
                '--bind', 'data2:i:2',
            ],
            [
                'shell', 'content', 'insert',
                '--uri', 'content://com.android.contacts/data',
                '--bind', 'raw_contact_id:i:42',
                '--bind', "mimetype:s:'vnd.android.cursor.item/postal-address_v2'",
                '--bind', 'data2:i:1',
                '--bind', "data4:s:'1 Example Street'",
                '--bind', "data7:s:'Springfield'",
                '--bind', "data8:s:'IL'",
                '--bind', "data9:s:'62701'",
                '--bind', "data10:s:'United States'",
            ],
        ]);
    });

    it('builds a raw contact delete constrained to one quoted id', () => {
        expect(rawContactDeleteArgs(42)).toEqual([
            'shell',
            'content',
            'delete',
            '--uri',
            'content://com.android.contacts/raw_contacts',
            '--where',
            "'_id=42'",
        ]);
    });

    it.each([0, -1, 1.5, '42 OR 1=1'])('rejects unsafe raw contact id %s', (id) => {
        expect(() => dataInsertArgs(id)).toThrow(TypeError);
        expect(() => rawContactDeleteArgs(id)).toThrow(TypeError);
    });
});

describe('contacts pick fixture output readers', () => {
    it('finds only the exact READ_CONTACTS permission name', () => {
        expect(hasReadContactsPermission([
            "uses-permission: name='android.permission.INTERNET'",
            "uses-permission: name='android.permission.READ_CONTACTS'",
            "uses-permission: name='android.permission.POST_NOTIFICATIONS'",
        ].join('\n'))).toBe(true);
        expect(hasReadContactsPermission(
            "uses-permission: name='android.permission.WRITE_CONTACTS'",
        )).toBe(false);
        expect(hasReadContactsPermission(
            "uses-permission: name='android.permission.READ_CONTACTS_BACKUP'",
        )).toBe(false);
    });

    it('finds the Capacitor contacts pick call but not another method', () => {
        expect(pickCallLogged(
            'Capacitor/Console: pluginId: XChainContacts, methodName: pick, methodData: {}',
        )).toBe(true);
        expect(pickCallLogged(
            'Capacitor/Console: pluginId: XChainContacts, methodName: saveCard, methodData: {}',
        )).toBe(false);
    });
});
