// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import {
    contactCardFileName,
    saveContactCard,
} from '../../../../packages/core/src/shared/utils/contactsFileSave.js';

describe('contact card file save', () => {
    it('uses the native contacts plugin and returns its saved result', async () => {
        const saveCard = vi.fn().mockResolvedValue({ saved: false });
        const env = {
            Capacitor: {
                isNativePlatform: () => true,
                Plugins: { XChainContacts: { saveCard } },
            },
        };

        await expect(saveContactCard('Ada.vcf', 'card text', env)).resolves.toBe(false);
        expect(saveCard).toHaveBeenCalledWith({ fileName: 'Ada.vcf', text: 'card text' });
    });

    it('downloads in a browser and revokes the object URL', async () => {
        const anchor = { click: vi.fn(), remove: vi.fn() };
        const env = {
            Blob,
            URL: {
                createObjectURL: vi.fn(() => 'blob:contact-card'),
                revokeObjectURL: vi.fn(),
            },
            document: {
                createElement: vi.fn(() => anchor),
                body: { appendChild: vi.fn() },
            },
            setTimeout: vi.fn((callback) => callback()),
        };

        await expect(saveContactCard('Ada.vcf', 'card text', env)).resolves.toBe(true);
        expect(anchor).toMatchObject({ href: 'blob:contact-card', download: 'Ada.vcf' });
        expect(env.document.body.appendChild).toHaveBeenCalledWith(anchor);
        expect(anchor.click).toHaveBeenCalledOnce();
        expect(anchor.remove).toHaveBeenCalledOnce();
        expect(env.URL.revokeObjectURL).toHaveBeenCalledWith('blob:contact-card');
        expect(env.URL.createObjectURL.mock.calls[0][0].type).toBe('text/vcard');
    });

    it('builds aggregate and cleaned single-contact file names', () => {
        const now = new Date('2026-11-30T23:00:00.000Z');
        expect(contactCardFileName(null, now)).toBe('contacts-2026-11-30.vcf');
        expect(contactCardFileName({ name: '../Ada/Lo\u202Evelace\\' }, now))
            .toBe('Ada-Lovelace.vcf');
    });
});
