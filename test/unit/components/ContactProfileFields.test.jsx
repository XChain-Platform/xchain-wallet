// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ContactProfileFields } from '../../../packages/core/src/shared/components/contactProfile/ContactProfileFields.jsx';
import { profileFormState } from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';

function Fields({ initial = profileFormState({}) }) {
    const [state, setState] = useState(initial);
    return <ContactProfileFields state={state} onChange={setState} />;
}

function addField(label) {
    fireEvent.click(screen.getByRole('button', { name: 'Add Field: Add Field' }));
    fireEvent.click(screen.getByRole('option', { name: label }));
}

afterEach(cleanup);

describe('ContactProfileFields', () => {
    it('shows only Add Field for an empty profile', () => {
        const { container } = render(<Fields />);

        expect(screen.getByRole('button', { name: 'Add Field: Add Field' })).toBeInTheDocument();
        expect(container.querySelectorAll('input, select')).toHaveLength(0);
        expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
    });

    it.each([
        ['Phone', 'Phone', 'Remove phone'],
        ['Email', 'Email', 'Remove email'],
        ['Postal address', 'Type: Home', 'Remove postal address'],
        ['Website', 'Website', 'Remove website'],
        ['Birthday', 'Day', 'Remove birthday'],
    ])('adds, focuses, and removes %s', (kind, field, remove) => {
        render(<Fields />);

        addField(kind);
        const added = screen.getByRole(kind === 'Postal address' ? 'button' : kind === 'Birthday' ? 'combobox' : 'textbox', { name: field });
        expect(added).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Add Field: Add Field' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: remove }));
        expect(screen.queryByRole('button', { name: remove })).not.toBeInTheDocument();
    });

    it('drops a kind from the menu when its cap is reached', () => {
        const phones = Array.from({ length: 10 }, (_, index) => ({
            label: 'mobile',
            value: `+1 555 01${String(index).padStart(2, '0')}`,
        }));
        render(<Fields initial={profileFormState({ phones })} />);

        fireEvent.click(screen.getByRole('button', { name: 'Add Field: Add Field' }));
        expect(screen.queryByRole('option', { name: 'Phone' })).not.toBeInTheDocument();
        for (const kind of ['Email', 'Postal address', 'Website', 'Birthday']) {
            expect(screen.getByRole('option', { name: kind })).toBeInTheDocument();
        }
    });
});
