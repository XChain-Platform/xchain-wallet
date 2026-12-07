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
import {
    contactToVCard,
    contactsFromVCard,
    CURRENT_VERSION,
} from '../../../packages/core/src/schemas/contact.js';

const CONTACT = {
    schemaVersion: CURRENT_VERSION,
    id: 'contact-vcard-labels',
    name: 'Ada Lovelace',
    notes: 'Portable contact',
    entries: [{ chain: 'BTC', address: '1Ada', label: 'Wallet' }],
    avatarSeed: '1Ada',
    createdAt: '2026-11-29T12:00:00.000Z',
    updatedAt: '2026-11-29T12:30:00.000Z',
};

describe('contact vCard label round trip', () => {
    it.each([
        ['semicolon', 'home;preferred'],
        ['colon', 'mobile:primary'],
    ])('preserves a %s in a quoted TYPE label', (_punctuation, label) => {
        const contact = {
            ...CONTACT,
            phones: [{ value: '+1 555 010 0123', label }],
        };

        const vCard = contactToVCard(contact);

        expect(vCard).toContain('VERSION:3.0\r\n');
        expect(vCard).toContain(`TEL;TYPE="${label}":+1 555 010 0123`);
        expect(contactsFromVCard(vCard)).toEqual([contact]);
    });
});
