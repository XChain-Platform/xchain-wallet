// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ContactsList } from '../../../packages/core/src/shared/routes/ContactsList.jsx';

const saveContactCard = vi.hoisted(() => vi.fn());

vi.mock('../../../packages/core/src/shared/utils/contactsFileSave.js', async (importOriginal) => ({
    ...await importOriginal(),
    saveContactCard,
}));

const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const STAMP = '2026-11-01T00:00:00.000Z';
const PROFILE = {
    postalAddresses: [
        { label: 'home', street: '1 First Street', locality: 'London', country: 'United Kingdom', countryCode: 'GB' },
        { label: 'shipping', street: '2 Second Street', locality: 'Paris', country: 'France', countryCode: 'FR' },
    ],
    phones: [{ label: 'mobile', value: '+1 415 555 0100' }],
    emails: [{ label: 'home', value: 'ada@example.test' }],
};

function contact(extra = {}) {
    return {
        schemaVersion: 1,
        id: 'ada',
        name: 'Ada Lovelace',
        notes: '',
        entries: [{ chain: 'bitcoin', address: BTC, label: '' }],
        avatarSeed: BTC,
        createdAt: STAMP,
        updatedAt: STAMP,
        ...extra,
    };
}

function mount(initial = [], props = {}) {
    const messaging = {
        listContacts: vi.fn(async () => initial),
        saveContact: vi.fn(async ({ record, input }) => record || input),
        saveContacts: vi.fn(async ({ records }) => ({ saved: records, failures: [] })),
        deleteContact: vi.fn(),
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ContactsList walletId="w1" onBack={() => {}} {...props} />
        </MessagingProvider>,
    );
    return messaging;
}

async function openEdit() {
    fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    await screen.findByRole('button', { name: 'Update Contact' });
}

function addField(label) {
    fireEvent.click(screen.getByRole('button', { name: 'Add Field: Add Field' }));
    fireEvent.click(screen.getByRole('option', { name: label }));
}

afterEach(() => {
    cleanup();
    saveContactCard.mockReset();
    delete globalThis.Capacitor;
    delete globalThis.navigator.contacts;
});

describe('ContactsList profile forms', () => {
    it('saves postal addresses, a phone and an email through the edit form', async () => {
        const messaging = mount([contact(PROFILE)]);
        await openEdit();
        const streets = screen.getAllByRole('textbox', { name: 'Street' });
        fireEvent.change(streets[0], { target: { value: '10 First Avenue' } });
        fireEvent.change(streets[1], { target: { value: '20 Second Avenue' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Phone' }), {
            target: { value: '+44 20 7946 0958' },
        });
        fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), {
            target: { value: 'ada.updated@example.test' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Update Contact' }));

        await waitFor(() => expect(messaging.saveContact).toHaveBeenCalledOnce());
        expect(messaging.saveContact.mock.calls[0][0].record).toMatchObject({
            postalAddresses: [
                { ...PROFILE.postalAddresses[0], street: '10 First Avenue' },
                { ...PROFILE.postalAddresses[1], street: '20 Second Avenue' },
            ],
            phones: [{ label: 'mobile', value: '+44 20 7946 0958' }],
            emails: [{ label: 'home', value: 'ada.updated@example.test' }],
        });
    });

    it('removes the last phone key from the saved record', async () => {
        const messaging = mount([contact({ phones: PROFILE.phones })]);
        await openEdit();
        fireEvent.click(screen.getByRole('button', { name: 'Remove phone' }));
        fireEvent.click(screen.getByRole('button', { name: 'Update Contact' }));

        await waitFor(() => expect(messaging.saveContact).toHaveBeenCalledOnce());
        expect(messaging.saveContact.mock.calls[0][0].record).not.toHaveProperty('phones');
    });

    it('shows only Add Field for a contact with no profile', async () => {
        mount([contact()]);
        await openEdit();

        expect(screen.getByRole('button', { name: 'Add Field: Add Field' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox', { name: /^(Phone|Email|Website)$/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Day' })).not.toBeInTheDocument();
    });

    it('creates a profile-only contact with the blank address omitted', async () => {
        const messaging = mount();
        await screen.findByText(/No contacts yet/);
        fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
        fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Grace Hopper' } });
        addField('Phone');
        fireEvent.change(screen.getByRole('textbox', { name: 'Phone' }), {
            target: { value: '+1 212 555 0100' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));

        await waitFor(() => expect(messaging.saveContact).toHaveBeenCalledOnce());
        expect(messaging.saveContact.mock.calls[0][0].input).toEqual({
            name: 'Grace Hopper',
            notes: '',
            entries: [],
            phones: [{ label: 'mobile', value: '+1 212 555 0100' }],
        });
    });

    it('reviews and imports a picked phone contact from the loaded list', async () => {
        const pick = vi.fn().mockResolvedValue({
            name: 'Grace Hopper',
            phones: [{ label: 'mobile', value: '+1 212 555 0100' }],
        });
        globalThis.Capacitor = {
            isNativePlatform: () => true,
            Plugins: { XChainContacts: { pick } },
        };
        const messaging = mount();
        await screen.findByText(/No contacts yet/);
        fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));

        expect(messaging.listContacts).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByRole('button', { name: 'Choose from phone contacts' }));
        expect(await screen.findByRole('heading', { name: 'Review Import' })).toBeInTheDocument();
        expect(messaging.listContacts).toHaveBeenCalledOnce();
        expect(messaging.saveContacts).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(screen.getByRole('heading', { name: 'New Contact' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Choose from phone contacts' }));
        expect(await screen.findByRole('heading', { name: 'Review Import' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));
        await waitFor(() => expect(messaging.saveContacts).toHaveBeenCalledOnce());
        expect(messaging.saveContacts.mock.calls[0][0].records).toHaveLength(1);
        await waitFor(() => expect(messaging.listContacts).toHaveBeenCalledTimes(2));
    });

    it('does not expose the native picker for a web contacts API', async () => {
        const select = vi.fn();
        globalThis.navigator.contacts = { select };
        mount();
        await screen.findByText(/No contacts yet/);
        fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));

        expect(screen.queryByRole('button', { name: 'Choose from phone contacts' })).toBeNull();
        expect(select).not.toHaveBeenCalled();
    });

    it('keeps the form on picker cancel and reports an unreadable contact', async () => {
        const unreadable = Object.assign(new Error('hidden native detail'), { code: 'UNREADABLE' });
        const pick = vi.fn().mockResolvedValueOnce({ cancelled: true }).mockRejectedValueOnce(unreadable);
        globalThis.Capacitor = {
            isNativePlatform: () => true,
            Plugins: { XChainContacts: { pick } },
        };
        mount();
        await screen.findByText(/No contacts yet/);
        fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
        const picker = screen.getByRole('button', { name: 'Choose from phone contacts' });

        fireEvent.click(picker);
        await waitFor(() => expect(pick).toHaveBeenCalledOnce());
        expect(screen.getByRole('heading', { name: 'New Contact' })).toBeInTheDocument();
        fireEvent.click(picker);
        expect(await screen.findByText("This contact couldn't be read.")).toBeInTheDocument();
        expect(screen.queryByText('hidden native detail')).toBeNull();
    });

    it('shows a phone and postal card between the facts and notes in Details', async () => {
        mount([contact({ ...PROFILE, notes: 'Analytical engine collaborator' })]);
        fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
        fireEvent.click(screen.getByRole('tab', { name: /Details/ }));

        const facts = document.querySelector('[data-contact-facts]');
        const info = document.querySelector('[data-contact-info]');
        const postal = document.querySelector('[data-contact-postal-card]');
        const notes = screen.getByRole('region', { name: 'Notes' });
        expect(info).toHaveTextContent('Mobile+1 415 555 0100');
        expect(postal).toHaveTextContent('Postal addressHome1 First StreetLondonUnited Kingdom');
        expect(facts.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(info.compareDocumentPosition(postal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(postal.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps the existing Details facts for a contact with no profile', async () => {
        mount([contact()]);
        fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
        fireEvent.click(screen.getByRole('tab', { name: /Details/ }));

        const facts = document.querySelector('[data-contact-facts]');
        expect(facts).toHaveTextContent('NameAda Lovelace');
        expect(facts).toHaveTextContent('NetworksBitcoin');
        expect(facts).toHaveTextContent('Addresses1');
        expect(facts).toHaveTextContent('Added');
        expect(document.querySelector('[data-contact-info]')).toBeNull();
        expect(document.querySelector('[data-contact-postal-card]')).toBeNull();
    });

    it('opens Export Contact Card and returns to the detail on Back and after export', async () => {
        saveContactCard.mockResolvedValue(true);
        mount([contact(PROFILE)]);
        fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
        fireEvent.click(screen.getByRole('link', { name: /^Export contact card/ }));
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Export Contact Card');

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('View Contact');
        fireEvent.click(screen.getByRole('link', { name: /^Export contact card/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Export' }));

        await waitFor(() => expect(saveContactCard).toHaveBeenCalledOnce());
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('View Contact');
    });

    it('lists, filters and edits a zero-entry contact without coin icons', async () => {
        const onSend = vi.fn();
        const onSendMessage = vi.fn();
        const grace = contact({ id: 'grace', name: 'Grace Hopper', entries: [], avatarSeed: '' });
        mount([contact(), grace], { onSend, onSendMessage });

        await screen.findByRole('button', { name: 'Ada Lovelace' });
        const graceRow = screen.getByRole('button', { name: 'Grace Hopper' });
        expect(within(graceRow).queryByRole('img')).toBeNull();
        expect(within(graceRow).queryByLabelText('Unknown network')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Filter contacts' }));
        const search = screen.getByLabelText('Search contacts');
        fireEvent.change(search, { target: { value: 'grace' } });
        expect(screen.getByRole('button', { name: 'Grace Hopper' })).toBeInTheDocument();
        fireEvent.change(search, { target: { value: '' } });
        expect(screen.getByRole('button', { name: 'Grace Hopper' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Filter by network: All networks/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Select Bitcoin' }));
        expect(screen.queryByRole('button', { name: 'Grace Hopper' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Filter by network: Bitcoin' }));
        fireEvent.click(screen.getByRole('button', { name: 'Select All networks' }));

        fireEvent.click(screen.getByRole('button', { name: 'Grace Hopper' }));
        const actions = screen.getByRole('list', { name: 'Contact actions' });
        expect(within(actions).getByRole('button', { name: /^Send/ })).toHaveAttribute('aria-disabled', 'true');
        expect(within(actions).getByRole('button', { name: /^Message/ })).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(within(actions).getByRole('button', { name: /^Edit/ }));
        expect(await screen.findByLabelText('Name')).toHaveValue('Grace Hopper');
    });
});
