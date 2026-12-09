// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import {
    ContactsExportPage,
    ContactsSection,
} from '../../../packages/core/src/shared/components/settings/ContactsSection.jsx';

const CONTACT = {
    schemaVersion: 1,
    id: 'ada',
    name: 'Ada Lovelace',
    entries: [{ chain: 'bitcoin', address: 'bc1qexample', label: 'Main' }],
    phones: [{ label: 'work', value: '+44 20 7946 0958' }],
};

let downloads;

function mount(component, messaging) {
    return render(
        <MessagingContext.Provider value={{ messaging, shell: 'web' }}>
            {component}
        </MessagingContext.Provider>,
    );
}

async function chooseFormat(name) {
    fireEvent.click(screen.getByRole('button', { name: /File format:/ }));
    fireEvent.click(screen.getByRole('option', { name }));
}

function readBlob(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(reader.result);
        reader.readAsText(blob);
    });
}

beforeEach(() => {
    downloads = [];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-03T23:00:00.000Z'));
    Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: vi.fn(() => `blob:contacts-${downloads.length}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
        downloads.push({ fileName: this.download, url: this.href });
    });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('Settings contacts export', () => {
    it('saves JSON and CSV with their dated full file names', async () => {
        const messaging = { listContacts: vi.fn().mockResolvedValue([CONTACT]) };
        mount(<ContactsExportPage />, messaging);

        const exportButton = await screen.findByRole('button', { name: 'Export' });
        await waitFor(() => expect(exportButton).toBeEnabled());
        fireEvent.click(exportButton);
        await waitFor(() => expect(downloads).toHaveLength(1));

        await chooseFormat('CSV File');
        fireEvent.click(exportButton);
        await waitFor(() => expect(downloads).toHaveLength(2));

        expect(downloads.map(({ fileName }) => fileName)).toEqual([
            'contacts-2026-12-03.json',
            'contacts-2026-12-03.csv',
        ]);
    });

    it('exports a vCard and omits crypto addresses when its switch is off', async () => {
        const messaging = { listContacts: vi.fn().mockResolvedValue([CONTACT]) };
        mount(<ContactsExportPage />, messaging);

        const exportButton = await screen.findByRole('button', { name: 'Export' });
        await waitFor(() => expect(exportButton).toBeEnabled());
        await chooseFormat('vCard file');
        const includeCrypto = screen.getByRole('switch', { name: 'Include crypto addresses' });
        expect(includeCrypto).toBeChecked();
        fireEvent.click(includeCrypto);
        expect(includeCrypto).not.toBeChecked();
        fireEvent.click(exportButton);

        await waitFor(() => expect(downloads).toHaveLength(1));
        const blob = URL.createObjectURL.mock.calls[0][0];
        const text = await readBlob(blob);
        expect(downloads[0].fileName).toBe('contacts-2026-12-03.vcf');
        expect(text).toContain('BEGIN:VCARD');
        expect(text).toContain('TEL;TYPE=work:+44 20 7946 0958');
        expect(text).not.toContain('X-XCHAIN-ADDRESS');
    });
});

describe('Settings contacts vCard import boundary', () => {
    it('accepts a .vcf through the picker but refuses it before the CSV reader path', async () => {
        const file = {
            name: 'contacts.vcf',
            type: 'text/vcard',
            size: (2 * 1024 * 1024) + 1,
            text: vi.fn().mockResolvedValue('BEGIN:VCARD\r\nVERSION:3.0\r\nEND:VCARD\r\n'),
        };
        const messaging = {
            listContacts: vi.fn().mockResolvedValue([]),
            saveContact: vi.fn(),
        };
        mount(<ContactsSection />, messaging);

        fireEvent.change(await screen.findByLabelText('Import contacts JSON'), {
            target: { files: [file] },
        });

        expect(await screen.findByText('Imported 0 contacts; 1 skipped.')).toBeInTheDocument();
        expect(file.text).not.toHaveBeenCalled();
        expect(messaging.saveContact).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog', { name: 'Import contacts?' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByText('Skipped contacts (1)'));
        expect(screen.getByText(/File type not accepted/)).toBeInTheDocument();
        expect(screen.queryByText(/CSV is empty|header row|quoted field/i)).not.toBeInTheDocument();
    });

    it.each([
        ['contacts.json', 'application/json', (2 * 1024 * 1024) + 1, '2 MB'],
        ['contacts.csv', 'text/csv', (2 * 1024 * 1024) + 1, '2 MB'],
        ['contacts.vcf', 'text/x-vcard', (10 * 1024 * 1024) + 1, '10 MB'],
    ])('reports the size cap for %s', async (name, type, size, max) => {
        const file = { name, type, size, text: vi.fn() };
        const messaging = { listContacts: vi.fn().mockResolvedValue([]), saveContact: vi.fn() };
        mount(<ContactsSection />, messaging);

        fireEvent.change(await screen.findByLabelText('Import contacts JSON'), {
            target: { files: [file] },
        });

        expect(await screen.findByText('Imported 0 contacts; 1 skipped.')).toBeInTheDocument();
        expect(file.text).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText('Skipped contacts (1)'));
        expect(screen.getByText(new RegExp(`max ${max.replace(' ', '\\s')}`))).toBeInTheDocument();
    });
});
