// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileValueRows } from '../../../packages/core/src/shared/components/contactProfile/ProfileValueRows.jsx';
import { FormErrorsContext } from '../../../packages/core/src/ui/formErrors.js';

afterEach(cleanup);

describe('ProfileValueRows', () => {
    it('reports label, value, and remove changes for a phone row', () => {
        const onChange = vi.fn();
        const onRemove = vi.fn();
        render(<ProfileValueRows
            kind="phone"
            rows={[{ key: 'phone-4', label: 'mobile', value: '+1 555 0100' }]}
            onChange={onChange}
            onRemove={onRemove}
        />);

        fireEvent.click(screen.getByRole('button', { name: 'Type: Mobile' }));
        fireEvent.click(screen.getByRole('option', { name: 'Work' }));
        expect(onChange).toHaveBeenCalledWith('phone-4', { label: 'work' });

        fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+1 555 0101' } });
        expect(onChange).toHaveBeenCalledWith('phone-4', { value: '+1 555 0101' });

        fireEvent.click(screen.getByRole('button', { name: 'Remove phone' }));
        expect(onRemove).toHaveBeenCalledWith('phone-4');
    });

    it('renders email input attributes and the named field error outline', () => {
        const form = {
            errors: { 'profile-email-0': 'Enter a valid email.' },
            attempt: 1,
            clear: vi.fn(),
        };
        render(
            <FormErrorsContext.Provider value={form}>
                <ProfileValueRows
                    kind="email"
                    rows={[{ key: 'email-0', label: 'home', value: 'bad' }]}
                />
            </FormErrorsContext.Provider>,
        );

        const input = screen.getByLabelText('Email');
        expect(input).toHaveAttribute('id', 'profile-email-0');
        expect(input).toHaveAttribute('type', 'email');
        expect(input).toHaveAttribute('inputmode', 'email');
        expect(input).toHaveAttribute('autocomplete', 'off');
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email.');
    });
});
