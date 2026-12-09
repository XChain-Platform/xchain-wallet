// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ContactProfileView } from '../../../packages/core/src/shared/components/contactProfile/ContactProfileView.jsx';

describe('ContactProfileView', () => {
    it('renders nothing when the contact has no profile key', () => {
        const { container } = render(<ContactProfileView contact={{ id: 'plain', name: 'Plain contact' }} />);

        expect(container).toBeEmptyDOMElement();
    });

    it('shows contact facts without turning the website into a link', () => {
        const website = 'https://example.test/profile';
        const { container } = render(<ContactProfileView contact={{
            phones: [{ label: 'mobile', value: '+44 20 7946 0018' }],
            emails: [{ label: 'work', value: 'person@example.test' }],
            website,
            birthday: '1985-04-12',
        }} />);

        expect(container.querySelector('[data-contact-info]')).toHaveTextContent('Mobile+44 20 7946 0018');
        expect(screen.getByText(website)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Copy Website' })).toBeInTheDocument();
        expect(screen.getByText('12 April 1985')).toBeInTheDocument();
        expect(container.querySelector('a[href]')).toBeNull();
    });

    it('keeps postal cards in order with their type tags', () => {
        const { container } = render(<ContactProfileView contact={{ postalAddresses: [
            { label: 'home', street: '1 First Street', locality: 'London', country: 'United Kingdom' },
            { label: 'shipping', street: '2 Second Street', locality: 'Bristol', country: 'United Kingdom' },
        ] }} />);
        const cards = [...container.querySelectorAll('[data-contact-postal-card]')];

        expect(cards).toHaveLength(2);
        expect(cards.map((card) => within(card).getByText(/Street/).textContent))
            .toEqual(['1 First Street', '2 Second Street']);
        expect(cards.map((card) => within(card).getByText(/Home|Shipping/).textContent))
            .toEqual(['Home', 'Shipping']);
    });
});
