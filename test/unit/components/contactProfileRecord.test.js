// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    contactHasDetail,
    withFormProfile,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileRecord.js';

describe('contact profile record helpers', () => {
    it('replaces stored profile keys while keeping the rest of the record', () => {
        const record = {
            id: 'contact-1',
            name: 'Ada Lovelace',
            notes: 'Mathematician',
            entries: [{ chain: 'bitcoin', address: 'bc1qexample' }],
            look: { color: '#123456', emoji: '🧮' },
            updatedAt: '2026-11-30T12:00:00.000Z',
            phones: [{ label: 'mobile', value: '+1 415 555 0100' }],
            website: 'https://old.example.test',
            birthday: '--12-10',
        };
        const profile = {
            emails: [{ label: 'home', value: 'ada@example.test' }],
        };

        expect(withFormProfile(record, profile)).toEqual({
            id: 'contact-1',
            name: 'Ada Lovelace',
            notes: 'Mathematician',
            entries: [{ chain: 'bitcoin', address: 'bc1qexample' }],
            look: { color: '#123456', emoji: '🧮' },
            updatedAt: '2026-11-30T12:00:00.000Z',
            emails: [{ label: 'home', value: 'ada@example.test' }],
        });
    });

    it('removes every stored profile key for an empty profile', () => {
        const record = {
            id: 'contact-1',
            postalAddresses: [{ street: '1 First Street' }],
            phones: [{ value: '555 0100' }],
            emails: [{ value: 'ada@example.test' }],
            website: 'https://example.test',
            birthday: '--12-10',
        };

        const emptyProfile = {
            postalAddresses: [],
            phones: [],
            emails: [],
            website: '',
            birthday: undefined,
        };

        expect(withFormProfile(record, emptyProfile)).toEqual({ id: 'contact-1' });
    });

    it('leaves profile keys outside the allowed list out', () => {
        expect(withFormProfile(
            { id: 'contact-1' },
            { nickname: 'Countess', emails: [{ value: 'ada@example.test' }] },
        )).toEqual({
            id: 'contact-1',
            emails: [{ value: 'ada@example.test' }],
        });
    });

    it('does not change either argument', () => {
        const record = {
            id: 'contact-1',
            phones: [{ label: 'mobile', value: '555 0100' }],
            website: 'https://old.example.test',
        };
        const profile = {
            phones: [],
            emails: [{ label: 'home', value: 'ada@example.test' }],
            website: '',
        };
        const recordBefore = structuredClone(record);
        const profileBefore = structuredClone(profile);

        withFormProfile(record, profile);

        expect(record).toEqual(recordBefore);
        expect(profile).toEqual(profileBefore);
    });

    describe('contactHasDetail', () => {
        it('accepts one entry with an address and no profile', () => {
            expect(contactHasDetail([{ address: 'bc1qexample' }])).toBe(true);
        });

        it('accepts one phone with no entries', () => {
            expect(contactHasDetail([], {
                phones: [{ label: 'mobile', value: '555 0100' }],
            })).toBe(true);
        });

        it('rejects a spaces-only address and empty profile', () => {
            expect(contactHasDetail([{ address: '   ' }], {})).toBe(false);
        });

        it('rejects missing arguments', () => {
            expect(contactHasDetail(undefined, undefined)).toBe(false);
        });
    });
});
