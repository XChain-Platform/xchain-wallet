// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CONTACT_VCARD_MAX_BYTES } from '../../../../packages/core/src/shared/utils/contactImportFile.js';
import { planVcardFile } from '../../../../packages/core/src/shared/utils/contactVcardImport.js';
import { MAX_VCARD_CARDS } from '../../../../packages/core/src/shared/utils/vcard/vcardLines.js';

const fixturePath = resolve(process.cwd(), 'test/unit/fixtures/vcard/google-3.0.vcf');

function fakeFile(bytes, size = bytes.byteLength) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    return {
        size,
        arrayBuffer: vi.fn(async () => view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)),
        text: vi.fn(() => {
            throw new Error('text must not be called');
        }),
    };
}

const vcardBytes = (text) => new TextEncoder().encode(text);
const card = (...lines) => `${['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n')}\r\n`;

function savedOrin() {
    return {
        schemaVersion: 1,
        id: 'orin',
        name: 'Orin Vale',
        notes: '',
        entries: [{
            chain: 'bitcoin',
            address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
            label: '',
        }],
        avatarSeed: 'orin',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
    };
}

describe('planVcardFile', () => {
    it('reads the Google fixture as bytes and plans its contact as New', async () => {
        const file = fakeFile(await readFile(fixturePath));

        const result = await planVcardFile(file, []);

        expect(result.refused).toBe(0);
        expect(result.plan).toHaveLength(1);
        expect(result.plan[0]).toMatchObject({ status: 'New', candidate: { name: 'Orin Vale' } });
        expect(file.arrayBuffer).toHaveBeenCalledTimes(1);
        expect(file.text).not.toHaveBeenCalled();
    });

    it('plans the Google fixture as Merge against a saved Orin', async () => {
        const file = fakeFile(await readFile(fixturePath));

        const result = await planVcardFile(file, [savedOrin()]);

        expect(result).toMatchObject({ refused: 0, plan: [{ status: 'Merge', target: { id: 'orin' } }] });
        expect(result.plan[0].added).toMatchObject({ phones: 1, emails: 2, postalAddresses: 1 });
        expect(file.arrayBuffer).toHaveBeenCalledTimes(1);
        expect(file.text).not.toHaveBeenCalled();
    });

    it('refuses an oversized file without reading it', async () => {
        const file = fakeFile(new Uint8Array(), CONTACT_VCARD_MAX_BYTES + 1);

        await expect(planVcardFile(file, [])).resolves.toEqual({
            error: 'FILE_TOO_LARGE',
            size: CONTACT_VCARD_MAX_BYTES + 1,
            max: CONTACT_VCARD_MAX_BYTES,
        });
        expect(file.arrayBuffer).not.toHaveBeenCalled();
        expect(file.text).not.toHaveBeenCalled();
    });

    it('reports the maximum when the file has too many cards', async () => {
        const text = Array.from({ length: MAX_VCARD_CARDS + 1 }, (_, index) => card(`FN:Person ${index}`)).join('');

        await expect(planVcardFile(fakeFile(vcardBytes(text)), [])).resolves.toEqual({
            error: 'TOO_MANY_CARDS',
            max: MAX_VCARD_CARDS,
        });
    });

    it('preserves a parse code without adding an unrelated maximum', async () => {
        const file = fakeFile(vcardBytes('BEGIN:VCARD\r\nFN:Orin Vale\r\n'));

        await expect(planVcardFile(file, [])).resolves.toEqual({ error: 'UNPAIRED_BEGIN' });
    });

    it('reports one refused card when no candidates remain', async () => {
        const file = fakeFile(vcardBytes(card('TEL:+1 202 555 0100')));

        await expect(planVcardFile(file, [])).resolves.toEqual({ error: 'NO_CONTACTS', refused: 1 });
    });

    it('plans the named card and counts a nameless card as refused', async () => {
        const file = fakeFile(vcardBytes(`${card('FN:Orin Vale')}${card('TEL:+1 202 555 0100')}`));

        const result = await planVcardFile(file, null);

        expect(result.refused).toBe(1);
        expect(result.plan).toHaveLength(1);
        expect(result.plan[0]).toMatchObject({ status: 'New', candidate: { name: 'Orin Vale' } });
    });

    it('decodes a UTF-16LE BOM before planning', async () => {
        const source = await readFile(fixturePath, 'utf8');
        const encoded = Buffer.from(source, 'utf16le');
        const bytes = Uint8Array.from([0xff, 0xfe, ...encoded]);

        const result = await planVcardFile(fakeFile(bytes), []);

        expect(result.refused).toBe(0);
        expect(result.plan).toHaveLength(1);
        expect(result.plan[0]).toMatchObject({ status: 'New', candidate: { name: 'Orin Vale' } });
    });

    it('rejects an arrayBuffer failure unchanged', async () => {
        const failure = new Error('read failed');
        const file = fakeFile(new Uint8Array());
        file.arrayBuffer.mockRejectedValue(failure);

        await expect(planVcardFile(file, [])).rejects.toBe(failure);
        expect(file.arrayBuffer).toHaveBeenCalledTimes(1);
        expect(file.text).not.toHaveBeenCalled();
    });
});
