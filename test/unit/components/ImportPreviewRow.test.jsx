// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ImportPreviewRow } from '../../../packages/core/src/shared/components/contactProfile/ImportPreviewRow.jsx';

const address = 'bc1qthisaddressmustremaincompletelyvisible';
const target = { id: 'saved', name: 'Saved Ada' };
const row = (extra = {}) => ({
    index: 0,
    candidate: { name: 'Imported Ada' },
    status: 'Merge',
    target,
    include: true,
    choice: 'merge',
    canKeepBoth: false,
    addsAddress: false,
    added: { entries: [], phones: 0, emails: 0, postalAddresses: 0 },
    ...extra,
});
afterEach(() => cleanup());

describe('ImportPreviewRow', () => {
    it('offers no Keep both for a crypto-address match', () => {
        render(<ImportPreviewRow row={row({ matchedBy: 'address' })} onChange={() => {}} />);

        expect(screen.getByText('Imported Ada')).toBeInTheDocument();
        expect(screen.getByText('Merge')).toBeInTheDocument();
        expect(screen.getByText('Saved Ada')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Imported Ada: Merge into Saved Ada/ }));
        const options = screen.getByRole('listbox');
        expect(within(options).getByRole('option', { name: 'Merge into Saved Ada' })).toBeInTheDocument();
        expect(within(options).queryByRole('option', { name: 'Keep both' })).toBeNull();
    });

    it('shows a full added address, its warning tag, counts, and an off switch', () => {
        render(<ImportPreviewRow row={row({
            include: false,
            addsAddress: true,
            added: { entries: [{ chain: 'bitcoin', address }], phones: 1, emails: 1, postalAddresses: 0 },
        })} onChange={() => {}} />);

        expect(screen.getByText('Adds address')).toBeInTheDocument();
        expect(screen.getByText(address)).toHaveTextContent(address);
        expect(screen.getByText('Adds 2 fields')).toBeInTheDocument();
        expect(screen.getByRole('switch', { name: 'Import this contact' })).not.toBeChecked();
    });

    it('reports include and match-choice changes through onChange', () => {
        const onChange = vi.fn();
        render(<ImportPreviewRow row={row({ canKeepBoth: true })} onChange={onChange} />);

        fireEvent.click(screen.getByRole('switch', { name: 'Import this contact' }));
        expect(onChange).toHaveBeenCalledWith({ include: false });

        fireEvent.click(screen.getByRole('button', { name: /Imported Ada: Merge into Saved Ada/ }));
        fireEvent.click(screen.getByRole('option', { name: 'Keep both' }));
        expect(onChange).toHaveBeenCalledWith({ choice: 'new' });
    });
});
