// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const RAW_CONTACTS_URI = 'content://com.android.contacts/raw_contacts';
const DATA_URI = 'content://com.android.contacts/data';

export const PICK_FIXTURE_CONTACT = Object.freeze({
    name: 'Pick Fixture',
    phone: '+1 555 0100',
    email: 'pick.fixture@example.com',
    postal: Object.freeze({
        street: '1 Example Street',
        city: 'Springfield',
        region: 'IL',
        postcode: '62701',
        country: 'United States',
    }),
});

export function deviceShellQuote(text) {
    return `'${text.replaceAll("'", "'\\''")}'`;
}

export function rawContactInsertArgs() {
    return [
        'shell',
        'content',
        'insert',
        '--uri',
        RAW_CONTACTS_URI,
        '--bind',
        'account_name:n:',
        '--bind',
        'account_type:n:',
    ];
}

export function rawContactQueryArgs() {
    return [
        'shell',
        'content',
        'query',
        '--uri',
        RAW_CONTACTS_URI,
        '--projection',
        '_id',
    ];
}

export function rawContactIdsFrom(output) {
    const ids = [];
    for (const line of output.split(/\r?\n/)) {
        const match = /^Row:\s+\d+\s+_id=(\d+)(?:\s|,|$)/.exec(line);
        if (match) ids.push(Number.parseInt(match[1], 10));
    }
    return ids;
}

export function dataInsertArgs(rawContactId, contact = PICK_FIXTURE_CONTACT) {
    assertRawContactId(rawContactId);

    return [
        dataInsert(rawContactId, 'vnd.android.cursor.item/name', [
            stringBinding('data1', contact.name),
        ]),
        dataInsert(rawContactId, 'vnd.android.cursor.item/phone_v2', [
            stringBinding('data1', contact.phone),
            'data2:i:2',
        ]),
        dataInsert(rawContactId, 'vnd.android.cursor.item/email_v2', [
            stringBinding('data1', contact.email),
            'data2:i:2',
        ]),
        dataInsert(rawContactId, 'vnd.android.cursor.item/postal-address_v2', [
            'data2:i:1',
            stringBinding('data4', contact.postal.street),
            stringBinding('data7', contact.postal.city),
            stringBinding('data8', contact.postal.region),
            stringBinding('data9', contact.postal.postcode),
            stringBinding('data10', contact.postal.country),
        ]),
    ];
}

export function rawContactDeleteArgs(rawContactId) {
    assertRawContactId(rawContactId);
    return [
        'shell',
        'content',
        'delete',
        '--uri',
        RAW_CONTACTS_URI,
        '--where',
        deviceShellQuote(`_id=${rawContactId}`),
    ];
}

export async function seedPickContact(run, contact = PICK_FIXTURE_CONTACT) {
    const idsBefore = new Set(rawContactIdsFrom(await run(rawContactQueryArgs())));

    await run(rawContactInsertArgs());

    const newIds = rawContactIdsFrom(await run(rawContactQueryArgs()))
        .filter((id) => !idsBefore.has(id));
    if (newIds.length !== 1) {
        throw new Error(`Expected one new raw contact id, found: [${newIds.join(', ')}]`);
    }

    const [rawContactId] = newIds;
    try {
        for (const args of dataInsertArgs(rawContactId, contact)) {
            await run(args);
        }
    } catch (error) {
        try {
            await removePickContact(run, rawContactId);
        } catch {
            throw error;
        }
        throw error;
    }

    return rawContactId;
}

export async function removePickContact(run, rawContactId) {
    await run(rawContactDeleteArgs(rawContactId));
}

export function hasReadContactsPermission(output) {
    return output.split(/\r?\n/).some((line) => (
        /(?:^|[^A-Za-z0-9_.])android\.permission\.READ_CONTACTS(?:$|[^A-Za-z0-9_.])/.test(line)
    ));
}

export function pickCallLogged(logcat) {
    return logcat.split(/\r?\n/).some((line) => (
        /pluginId: XChainContacts, methodName: pick(?:\s|,|$)/.test(line)
    ));
}

function dataInsert(rawContactId, mimetype, bindings) {
    return [
        'shell',
        'content',
        'insert',
        '--uri',
        DATA_URI,
        '--bind',
        `raw_contact_id:i:${rawContactId}`,
        '--bind',
        stringBinding('mimetype', mimetype),
        ...bindings.flatMap((binding) => ['--bind', binding]),
    ];
}

function stringBinding(column, value) {
    return `${column}:s:${deviceShellQuote(value)}`;
}

function assertRawContactId(rawContactId) {
    if (!Number.isSafeInteger(rawContactId) || rawContactId <= 0) {
        throw new TypeError('rawContactId must be a positive safe integer');
    }
}
