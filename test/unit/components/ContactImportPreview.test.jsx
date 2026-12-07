// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const scaleTo64 = vi.fn();
vi.mock('../../../packages/core/src/shared/components/TileLookFields.jsx', async (importOriginal) => ({
    ...await importOriginal(),
    scaleTo64,
}));

const { ContactImportPreview } = await import(
    '../../../packages/core/src/shared/components/contactProfile/ContactImportPreview.jsx'
);

const photo = (byte) => ({ type: 'image/png', base64: Buffer.from([byte]).toString('base64') });
const row = (index, name, byte) => ({
    index,
    candidate: { name, notes: '', entries: [], photo: photo(byte), kept: 1, dropped: 0 },
    status: 'New',
    target: null,
    include: true,
    choice: 'new',
    kept: 1,
    dropped: 0,
    added: { entries: [], phones: 0, emails: 0, postalAddresses: 0 },
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('ContactImportPreview', () => {
    it('waits for the press, scales photos serially, and imports one batch', async () => {
        let settleFirst;
        const first = new Promise((resolve) => { settleFirst = resolve; });
        scaleTo64.mockImplementationOnce(() => first).mockResolvedValueOnce('data:image/png;base64,Ag==');
        const onImport = vi.fn().mockResolvedValue({ saved: [{}, {}], failures: [] });
        const onDone = vi.fn();
        render(<ContactImportPreview plan={[row(0, 'Ada', 1), row(1, 'Grace', 2)]} refused={0} onImport={onImport} onDone={onDone} />);

        expect(scaleTo64).not.toHaveBeenCalled();
        expect(onImport).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));
        await waitFor(() => expect(scaleTo64).toHaveBeenCalledOnce());
        expect(onImport).not.toHaveBeenCalled();
        expect(scaleTo64).toHaveBeenCalledTimes(1);

        settleFirst('data:image/png;base64,AQ==');
        await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
        expect(scaleTo64).toHaveBeenCalledTimes(2);
        expect(onImport.mock.calls[0][0].records).toEqual([
            expect.objectContaining({ name: 'Ada', look: { image: 'data:image/png;base64,AQ==' } }),
            expect.objectContaining({ name: 'Grace', look: { image: 'data:image/png;base64,Ag==' } }),
        ]);
        expect(onImport.mock.calls[0][0].expectedUpdatedAt).toEqual([null, null]);
        expect(onDone).toHaveBeenCalledOnce();
        expect(screen.getByText('2 contacts imported.')).toBeInTheDocument();
    });

    it('shows refused cards and the empty-plan message', () => {
        render(<ContactImportPreview plan={[]} refused={2} onImport={vi.fn()} onDone={vi.fn()} />);
        expect(screen.getByText("2 cards couldn't be read.")).toBeInTheDocument();
        expect(screen.getByText('No contacts were found in this file.')).toBeInTheDocument();
        expect(screen.getByRole('switch', { name: 'Contact photos' })).toBeChecked();
        expect(screen.getByRole('button', { name: 'Import Contacts' })).toBeDisabled();
    });

    it('drops a failed photo while importing the remaining records', async () => {
        scaleTo64.mockRejectedValueOnce(new Error('bad photo')).mockResolvedValueOnce('data:image/png;base64,Ag==');
        const onImport = vi.fn().mockResolvedValue({ saved: [{}, {}], failures: [] });
        render(<ContactImportPreview plan={[row(0, 'Ada', 1), row(1, 'Grace', 2)]} onImport={onImport} />);

        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));
        await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
        expect(onImport.mock.calls[0][0].records[0].look).toBeUndefined();
        expect(onImport.mock.calls[0][0].records[1].look.image).toBe('data:image/png;base64,Ag==');
        expect(screen.getByText('2 fields kept, 1 dropped.')).toBeInTheDocument();
    });
});
