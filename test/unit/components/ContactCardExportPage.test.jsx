// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const saveContactCard = vi.fn();

vi.mock('../../../packages/core/src/shared/utils/contactsFileSave.js', async (importOriginal) => ({
    ...await importOriginal(),
    saveContactCard,
}));

const { ContactCardExportPage } = await import(
    '../../../packages/core/src/shared/components/contactProfile/ContactCardExportPage.jsx'
);

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('ContactCardExportPage', () => {
    it('omits crypto addresses when their switch is off', async () => {
        saveContactCard.mockResolvedValue(true);
        const onDone = vi.fn();
        const contact = {
            name: 'Ada Lovelace',
            entries: [{ chain: 'bitcoin', address: 'bc1qexample', label: 'Main' }],
            emails: [{ label: 'work', value: 'ada@example.com' }],
        };

        render(<ContactCardExportPage contact={contact} onDone={onDone} />);
        const include = screen.getByRole('switch', { name: 'Include crypto addresses' });
        expect(include.checked).toBe(true);

        fireEvent.click(include);
        fireEvent.click(screen.getByRole('button', { name: 'Export' }));

        await waitFor(() => expect(saveContactCard).toHaveBeenCalledOnce());
        const [fileName, text] = saveContactCard.mock.calls[0];
        expect(fileName).toBe('Ada Lovelace.vcf');
        expect(text).toContain('EMAIL;TYPE=work:ada@example.com');
        expect(text).not.toContain('X-XCHAIN-ADDRESS');
        expect(onDone).toHaveBeenCalledOnce();
    });
});
