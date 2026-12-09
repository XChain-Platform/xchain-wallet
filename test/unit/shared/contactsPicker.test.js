// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it, vi } from 'vitest';

import {
    CONTACTS_PLUGIN_NAME,
    candidateFromPicked,
    contactPickerAvailable,
    pickPhoneContact,
} from '../../../packages/core/src/shared/contactsPicker.js';

function nativeEnv(pick) {
    return {
        Capacitor: {
            isNativePlatform: () => true,
            Plugins: { XChainContacts: { pick } },
        },
    };
}

describe('contacts picker', () => {
    it('uses the native plugin and normalizes its record', async () => {
        expect(CONTACTS_PLUGIN_NAME).toBe('XChainContacts');
        const pick = vi.fn().mockResolvedValue({ name: 'Ada', phones: [{ label: 'mobile', value: '+1 555 0100' }] });
        const env = nativeEnv(pick);

        expect(contactPickerAvailable(env)).toBe(true);
        await expect(pickPhoneContact(env)).resolves.toEqual({
            name: 'Ada',
            phones: [{ label: 'mobile', value: '+1 555 0100' }],
            emails: [],
            postalAddresses: [],
            urls: [],
            birthday: null,
            image: null,
        });
        expect(pick).toHaveBeenCalledOnce();
    });

    it('returns null when the native picker is cancelled', async () => {
        await expect(pickPhoneContact(nativeEnv(vi.fn().mockResolvedValue({ cancelled: true })))).resolves.toBeNull();
    });

    it.each([
        ['no contacts plugin', { Capacitor: { isNativePlatform: () => true, Plugins: {} } }],
        ['a web contacts picker only', { navigator: { contacts: { select: vi.fn() } } }],
    ])('is unavailable with %s', async (_name, env) => {
        expect(contactPickerAvailable(env)).toBe(false);
        await expect(pickPhoneContact(env)).resolves.toBeNull();
        if (env.navigator) expect(env.navigator.contacts.select).not.toHaveBeenCalled();
    });

    describe('candidateFromPicked', () => {
        function png(width, height) {
            const bytes = new Uint8Array(24);
            bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
            new DataView(bytes.buffer).setUint32(16, width);
            new DataView(bytes.buffer).setUint32(20, height);
            return { type: 'image/png', base64: btoa(String.fromCharCode(...bytes)) };
        }

        it('maps an iOS-shaped record', () => {
            const candidate = candidateFromPicked({
                name: 'Ada Lovelace',
                phones: [{ label: '_$!<Mobile>!$_', value: '+1 555 0100' }],
                emails: [{ label: '_$!<Work>!$_', value: 'ada@example.com' }],
                postalAddresses: [{ label: '_$!<Home>!$_', street: '1 Main St', country: 'United States' }],
                urls: [{ label: '_$!<HomePage>!$_', value: 'https://example.com' }],
                birthday: { month: 4, day: 12 },
                image: png(64, 64),
            });
            expect(candidate).toMatchObject({
                name: 'Ada Lovelace',
                entries: [],
                phones: [{ label: 'mobile', value: '+1 555 0100' }],
                emails: [{ label: 'work', value: 'ada@example.com' }],
                postalAddresses: [{ label: 'home', street: '1 Main St', countryCode: 'US' }],
                website: 'https://example.com',
                birthday: '--04-12',
                photo: png(64, 64),
                dropped: 0,
            });
        });

        it('maps an Android-shaped record with type names', () => {
            const candidate = candidateFromPicked({
                name: 'Bo',
                phones: [{ label: 'mobile', value: '555 0101' }, { label: 'custom', value: '555 0102' }],
                postalAddresses: [{ label: 'work', locality: 'Paris', countryCode: 'fr' }],
                urls: ['https://android.example'],
                birthday: { year: 1990, month: 1, day: 5 },
                image: png(5000, 10),
            });
            expect(candidate.phones.map((phone) => phone.label)).toEqual(['mobile', 'other']);
            expect(candidate.postalAddresses).toEqual([{ label: 'other', locality: 'Paris', countryCode: 'FR' }]);
            expect(candidate.website).toBe('https://android.example');
            expect(candidate.birthday).toBe('1990-01-05');
            expect(candidate.photo).toBeNull();
        });

        it('handles a record with no labels', () => {
            const candidate = candidateFromPicked({ name: 'Cy', phones: [{ value: '555 0103' }], emails: [{ value: 'cy@example.com' }] });
            expect(candidate.phones).toEqual([{ label: 'other', value: '555 0103' }]);
            expect(candidate.emails).toEqual([{ label: 'other', value: 'cy@example.com' }]);
            expect(candidate).toMatchObject({ entries: [], website: undefined, birthday: null, photo: null });
        });
    });
});
