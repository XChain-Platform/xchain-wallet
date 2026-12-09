// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { ContactsSection } from '../../../packages/core/src/shared/components/settings/ContactsSection.jsx';
import { contactsToCsv } from '../../../packages/core/src/shared/utils/contactsCsv.js';

const STORED = {
    schemaVersion: 1,
    id: 'ada',
    name: 'Ada Lovelace',
    entries: [{
        chain: 'bitcoin',
        address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
        label: 'Main',
    }],
    phones: [{ label: 'mobile', value: '+44 20 7946 0958' }],
    look: { colour: '#7257d7', shape: 'round' },
};

afterEach(() => cleanup());

async function importContacts({ name, text }) {
    let finishSave;
    const listContacts = vi.fn().mockResolvedValue([STORED]);
    const saveContacts = vi.fn(({ records }) => new Promise((resolve) => {
        finishSave = () => resolve({ saved: records, failures: [] });
    }));
    render(
        <MessagingContext.Provider value={{ messaging: { listContacts, saveContacts }, shell: 'web' }}>
            <ContactsSection />
        </MessagingContext.Provider>,
    );
    await waitFor(() => expect(listContacts).toHaveBeenCalledOnce());
    listContacts.mockClear();

    fireEvent.change(screen.getByLabelText('Import contacts JSON'), {
        target: { files: [{ name, size: text.length, text: async () => text }] },
    });
    expect(await screen.findByRole('dialog', { name: 'Import contacts?' })).toBeInTheDocument();
    expect(listContacts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import contacts' }));

    await waitFor(() => expect(saveContacts).toHaveBeenCalledOnce());
    expect(listContacts).toHaveBeenCalledOnce();
    const records = saveContacts.mock.calls[0][0].records;
    finishSave();
    await waitFor(() => expect(listContacts).toHaveBeenCalledTimes(2));
    return records;
}

describe('contacts profile re-import', () => {
    it('keeps a stored phone and look when its CSV export is re-imported', async () => {
        const [record] = await importContacts({ name: 'contacts.csv', text: contactsToCsv([STORED]) });

        expect(record).toEqual(expect.objectContaining({ phones: STORED.phones, look: STORED.look }));
    });

    it('uses a JSON record own phones instead of the stored profile', async () => {
        const phones = [{ label: 'work', value: '+44 20 7000 0000' }];
        const [record] = await importContacts({
            name: 'contacts.json',
            text: JSON.stringify([{ ...STORED, phones, look: undefined }]),
        });

        expect(record.phones).toEqual(phones);
        expect(record).not.toHaveProperty('look');
    });
});
