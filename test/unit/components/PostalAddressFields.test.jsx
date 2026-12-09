// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PostalAddressFields } from '../../../packages/core/src/shared/components/contactProfile/PostalAddressFields.jsx';
import { FormErrorsContext } from '../../../packages/core/src/ui/formErrors.js';

const row = (extra = {}) => ({
    key: 'postal-2',
    label: 'home',
    recipient: 'Ada Lovelace',
    street: '12 St James Square',
    extended: 'Floor 2',
    locality: 'London',
    region: 'Greater London',
    postalCode: 'SW1Y 4LB',
    country: 'United Kingdom',
    countryCode: 'GB',
    ...extra,
});

afterEach(cleanup);

describe('PostalAddressFields', () => {
    it('renders the address fields, optional markers, and postal type icons', () => {
        render(<PostalAddressFields row={row()} index={2} onChange={() => {}} />);

        expect(screen.getByLabelText('Recipient')).toHaveValue('Ada Lovelace');
        expect(screen.getByLabelText('Street')).toHaveValue('12 St James Square');
        expect(screen.getByLabelText('Apartment, suite or floor')).toHaveValue('Floor 2');
        expect(screen.getByLabelText('City')).toHaveValue('London');
        expect(screen.getByLabelText('State or region')).toHaveValue('Greater London');
        expect(screen.getByLabelText('Postal code')).toHaveValue('SW1Y 4LB');
        expect(screen.getAllByText('Optional')).toHaveLength(2);

        fireEvent.click(screen.getByRole('button', { name: 'Type: Home' }));
        const options = within(screen.getByRole('listbox'));
        for (const label of ['Home', 'Shipping', 'Billing', 'Other']) {
            expect(options.getByRole('option', { name: label }).querySelector('svg')).not.toBeNull();
        }
    });

    it('reports type, text, country, and remove changes', () => {
        const onChange = vi.fn();
        const onRemove = vi.fn();
        render(<PostalAddressFields row={row()} index={2} onChange={onChange} onRemove={onRemove} />);

        fireEvent.click(screen.getByRole('button', { name: 'Type: Home' }));
        fireEvent.click(screen.getByRole('option', { name: 'Shipping' }));
        expect(onChange).toHaveBeenCalledWith({ label: 'shipping' });

        fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Oxford' } });
        expect(onChange).toHaveBeenCalledWith({ locality: 'Oxford' });

        fireEvent.click(screen.getByRole('combobox', { name: 'Country' }));
        fireEvent.click(screen.getByRole('option', { name: 'Canada' }));
        expect(onChange).toHaveBeenCalledWith({ countryCode: 'CA', country: 'Canada' });

        fireEvent.click(screen.getByRole('button', { name: 'Remove postal address' }));
        expect(onRemove).toHaveBeenCalledOnce();
    });

    it('keeps an imported unknown country first and connects street errors to its field id', () => {
        const clear = vi.fn();
        const onChange = vi.fn();
        const errors = {
            errors: { 'profile-postal-2-street': 'Fill in at least one line of this postal address.' },
            attempt: 1,
            clear,
        };
        render(
            <FormErrorsContext.Provider value={errors}>
                <PostalAddressFields
                    row={row({ country: 'Atlantis', countryCode: '' })}
                    index={2}
                    onChange={onChange}
                />
            </FormErrorsContext.Provider>,
        );

        const street = screen.getByLabelText('Street');
        expect(street).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('alert')).toHaveTextContent('Fill in at least one line of this postal address.');

        fireEvent.click(screen.getByRole('combobox', { name: 'Country' }));
        expect(screen.getAllByRole('option')[0]).toHaveTextContent('Atlantis');

        fireEvent.change(street, { target: { value: '1 Ocean Avenue' } });
        expect(clear).toHaveBeenCalledWith('profile-postal-2-street');
        expect(onChange).toHaveBeenCalledWith({ street: '1 Ocean Avenue' });
    });
});
