// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { listContacts, saveContacts } from '../../../packages/core/src/flows/contacts.js';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ToastHost } from '../../../packages/core/src/shared/components/ToastHost.jsx';
import { ContactsList } from '../../../packages/core/src/shared/routes/ContactsList.jsx';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';
import {
    clearImportPlan,
    takeImportPlan,
} from '../../../packages/core/src/shared/utils/contactImportSession.js';
import { contactsToVcard } from '../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';
import {
    openCountedContactsVault,
    profileContacts,
} from '../../helpers/contactsReadFixtures.js';
import { countCalls } from '../../helpers/readCounter.js';

const { Settings } = await import('../../../packages/core/src/shared/routes/Settings.jsx');

function messagingHarness(known) {
    const target = new Proxy(known, {
        get(methods, property) {
            if (property in methods) return methods[property];
            if (typeof property !== 'string' || property === 'then') return undefined;
            methods[property] = () => new Promise(() => {});
            return methods[property];
        },
    });
    return countCalls(target);
}

function vcardFile(count) {
    const bytes = new TextEncoder().encode(
        contactsToVcard(profileContacts(count, { prefix: 'new' })),
    );
    return {
        name: 'contacts.vcf',
        type: 'text/vcard',
        size: bytes.byteLength,
        arrayBuffer: async () => bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
        ),
    };
}

function renderSettings(messaging) {
    return render(
        <MessagingContext.Provider value={{ messaging, shell: 'web' }}>
            <Settings
                onBack={() => {}}
                activeWallet={{ id: 'w1', name: 'Main' }}
                initialSubpageId="g-backup"
            />
        </MessagingContext.Provider>,
    );
}

async function settingsImportCounts(count) {
    const countedVault = await openCountedContactsVault(
        profileContacts(10, { prefix: 'stored' }),
    );
    const messaging = messagingHarness({
        getSettings: async () => createDefaultSettings(),
        listConnectedSites: async () => [],
        listBlockedOrigins: async () => [],
        listContacts: async () => listContacts({ vault: countedVault.vault }),
        saveContacts: async ({ records, expectedUpdatedAt }) => saveContacts({
            vault: countedVault.vault,
            records,
            expectedUpdatedAt,
        }),
    });
    const view = renderSettings(messaging.api);
    const input = await waitFor(() => {
        const found = view.container.querySelector(
            '[data-settings-row-id="backup-contacts-import"] input[type="file"]',
        );
        expect(found).toBeTruthy();
        return found;
    }, { timeout: 30_000 });

    fireEvent.change(input, { target: { files: [vcardFile(count)] } });

    expect(await screen.findByRole(
        'heading',
        { level: 1, name: 'Review Import' },
        { timeout: 30_000 },
    )).toBeTruthy();
    expect(takeImportPlan()?.plan).toHaveLength(count);
    expect(messaging.counts.listContacts).toBe(1);
    expect(messaging.counts.saveContacts ?? 0).toBe(0);
    expect(countedVault.counts()).toEqual({ list: 1, putMany: 0, save: 0 });

    fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));

    await waitFor(
        () => expect(messaging.counts.saveContacts).toBe(1),
        { timeout: 30_000 },
    );
    expect(await screen.findByRole(
        'heading',
        { level: 1, name: 'Backup and Recovery' },
        { timeout: 30_000 },
    )).toBeTruthy();
    expect(messaging.counts.listContacts).toBe(1);
    expect(countedVault.counts()).toEqual({ list: 2, putMany: 1, save: 1 });

    const observation = {
        listContacts: messaging.counts.listContacts,
        saveContacts: messaging.counts.saveContacts,
        messagingTotal: messaging.total(),
        vault: countedVault.counts(),
    };
    view.unmount();
    clearImportPlan();
    resetBackStackForTests();
    return observation;
}

async function contactsListCounts(count) {
    const records = profileContacts(count, { prefix: 'list' });
    const messaging = messagingHarness({
        listContacts: async () => records,
        labelSyncStatusRequest: async () => ({}),
        saveContact: async () => {},
        deleteContact: async () => {},
    });
    const view = render(
        <MessagingProvider shell="web" messaging={messaging.api}>
            <ToastHost>
                <ContactsList walletId="w1" onBack={() => {}} />
            </ToastHost>
        </MessagingProvider>,
    );

    const name = await screen.findByText('list Contact 0', {}, { timeout: 30_000 });
    fireEvent.click(name.closest('button'));
    await screen.findByRole('tablist', { name: 'Contact sections' }, { timeout: 30_000 });

    const observation = {
        listContacts: messaging.counts.listContacts,
        messagingTotal: messaging.total(),
    };
    view.unmount();
    return observation;
}

afterEach(() => {
    cleanup();
    clearImportPlan();
    resetBackStackForTests();
    delete globalThis.Capacitor;
});

describe('contact route read counts', () => {
    it('keeps list and detail messaging calls fixed at 10 and 1,000 contacts', async () => {
        const ten = await contactsListCounts(10);
        const thousand = await contactsListCounts(1_000);

        expect(ten.listContacts).toBe(1);
        expect(thousand).toEqual(ten);
    }, 60_000);

    it('reviews and saves 10 and 500 vCards with one messaging and vault batch', async () => {
        const ten = await settingsImportCounts(10);
        const fiveHundred = await settingsImportCounts(500);

        expect(ten).toEqual({
            listContacts: 1,
            saveContacts: 1,
            messagingTotal: expect.any(Number),
            vault: { list: 2, putMany: 1, save: 1 },
        });
        expect(fiveHundred).toEqual(ten);
    }, 60_000);

    it('reuses loaded contacts while a picked contact waits for confirmation', async () => {
        globalThis.Capacitor = {
            isNativePlatform: () => true,
            Plugins: {
                XChainContacts: {
                    pick: async () => ({
                        name: 'Picked Contact',
                        phones: [{ label: 'mobile', value: '+1 555 0100' }],
                    }),
                },
            },
        };
        const messaging = messagingHarness({
            listContacts: async () => profileContacts(10, { prefix: 'pick' }),
            labelSyncStatusRequest: async () => ({}),
            saveContact: async () => {},
            saveContacts: async ({ records }) => ({ saved: records, failures: [] }),
            deleteContact: async () => {},
        });
        render(
            <MessagingProvider shell="web" messaging={messaging.api}>
                <ToastHost>
                    <ContactsList walletId="w1" onBack={() => {}} />
                </ToastHost>
            </MessagingProvider>,
        );

        await screen.findByText('pick Contact 0');
        fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
        messaging.reset();
        fireEvent.click(screen.getByRole('button', { name: 'Choose from phone contacts' }));

        expect(await screen.findByRole(
            'heading',
            { name: 'Review Import' },
            { timeout: 30_000 },
        )).toBeTruthy();
        expect(messaging.counts.listContacts ?? 0).toBe(0);
        expect(messaging.counts.saveContacts ?? 0).toBe(0);

        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));
        await waitFor(() => expect(messaging.counts.saveContacts).toBe(1));
    });
});
