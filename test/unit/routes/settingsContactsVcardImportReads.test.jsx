// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';
import {
    clearImportPlan,
    takeImportPlan,
} from '../../../packages/core/src/shared/utils/contactImportSession.js';
import { contactsToVcard } from '../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';
import { profileContacts } from '../../helpers/contactsReadFixtures.js';

const { Settings } = await import('../../../packages/core/src/shared/routes/Settings.jsx');

function harness() {
    const known = {
        getSettings: vi.fn(async () => createDefaultSettings()),
        listConnectedSites: vi.fn().mockResolvedValue([]),
        listBlockedOrigins: vi.fn().mockResolvedValue([]),
        listContacts: vi.fn().mockResolvedValue(profileContacts(10, { prefix: 's' })),
        saveContacts: vi.fn(async ({ records }) => ({ saved: records, failures: [] })),
    };
    return new Proxy(known, {
        get(target, property) {
            if (property in target) return target[property];
            if (typeof property !== 'string' || property === 'then') return undefined;
            target[property] = vi.fn(() => new Promise(() => {}));
            return target[property];
        },
    });
}

function vcardFile(count) {
    const bytes = new TextEncoder().encode(
        contactsToVcard(profileContacts(count, { prefix: 'n' })),
    );
    return {
        name: 'contacts.vcf',
        type: 'text/vcard',
        size: bytes.byteLength,
        arrayBuffer: vi.fn(async () => bytes.buffer),
    };
}

function renderBackup(messaging) {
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

const observations = new Map();

afterEach(() => {
    cleanup();
    clearImportPlan();
    resetBackStackForTests();
});

afterAll(() => {
    expect(observations.get(10)).toEqual(observations.get(500));
});

describe('Settings vCard import read count', () => {
    it.each([10, 500])('keeps messaging calls fixed for %i cards', async (count) => {
        const messaging = harness();
        const { container } = renderBackup(messaging);
        const input = await waitFor(() => {
            const found = container.querySelector(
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
        expect(messaging.listContacts).toHaveBeenCalledTimes(1);
        expect(messaging.saveContacts).not.toHaveBeenCalled();
        expect(takeImportPlan()?.plan).toHaveLength(count);

        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));

        await waitFor(
            () => expect(messaging.saveContacts).toHaveBeenCalledTimes(1),
            { timeout: 30_000 },
        );
        const [{ records }] = messaging.saveContacts.mock.calls[0];
        expect(records).toEqual(expect.any(Array));
        expect(records).not.toHaveLength(0);
        expect(await screen.findByRole(
            'heading',
            { level: 1, name: 'Backup and Recovery' },
            { timeout: 30_000 },
        )).toBeTruthy();

        observations.set(count, {
            listContacts: messaging.listContacts.mock.calls.length,
            saveContacts: messaging.saveContacts.mock.calls.length,
        });
    }, 60_000);
});
