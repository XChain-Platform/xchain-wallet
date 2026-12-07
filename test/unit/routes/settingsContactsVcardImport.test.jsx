// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { resetBackStackForTests } from '../../../packages/core/src/ui/backStack.js';
import {
    clearImportPlan,
    takeImportPlan,
} from '../../../packages/core/src/shared/utils/contactImportSession.js';

const { Settings } = await import('../../../packages/core/src/shared/routes/Settings.jsx');

function harness() {
    const contacts = [];
    const known = {
        getSettings: vi.fn(async () => createDefaultSettings()),
        listConnectedSites: vi.fn().mockResolvedValue([]),
        listBlockedOrigins: vi.fn().mockResolvedValue([]),
        listContacts: vi.fn().mockResolvedValue(contacts),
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

function vcardFile() {
    const bytes = new TextEncoder().encode([
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Ada Lovelace',
        'EMAIL;TYPE=work:ada@example.test',
        'END:VCARD',
        '',
    ].join('\r\n'));
    return {
        name: 'contacts.vcf',
        type: 'text/vcard',
        size: bytes.byteLength,
        arrayBuffer: vi.fn(async () => bytes.buffer),
        text: vi.fn(() => {
            throw new Error('text must not be called');
        }),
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

afterEach(() => {
    cleanup();
    clearImportPlan();
    resetBackStackForTests();
});

describe('Settings vCard contact import', () => {
    it('clears the transient plan when review unmounts before import', async () => {
        const messaging = harness();
        const file = vcardFile();
        const { container, unmount } = renderBackup(messaging);
        const input = await waitFor(() => {
            const found = container.querySelector(
                '[data-settings-row-id="backup-contacts-import"] input[type="file"]',
            );
            expect(found).toBeTruthy();
            return found;
        });

        fireEvent.change(input, { target: { files: [file] } });

        expect(await screen.findByRole('heading', { level: 1, name: 'Review Import' })).toBeTruthy();
        expect(takeImportPlan()?.plan).toHaveLength(1);

        unmount();

        expect(takeImportPlan()).toBeNull();
        expect(messaging.saveContacts).not.toHaveBeenCalled();
    });

    it('reviews bytes, saves one batch, and clears the transient plan', async () => {
        const messaging = harness();
        const file = vcardFile();
        const { container } = renderBackup(messaging);
        const input = await waitFor(() => {
            const found = container.querySelector(
                '[data-settings-row-id="backup-contacts-import"] input[type="file"]',
            );
            expect(found).toBeTruthy();
            return found;
        });

        fireEvent.change(input, { target: { files: [file] } });

        expect(await screen.findByRole('heading', { level: 1, name: 'Review Import' })).toBeTruthy();
        expect(screen.getByText('Ada Lovelace')).toBeTruthy();
        expect(messaging.listContacts).toHaveBeenCalledTimes(1);
        expect(file.arrayBuffer).toHaveBeenCalledTimes(1);
        expect(file.text).not.toHaveBeenCalled();
        expect(takeImportPlan()?.plan).toHaveLength(1);
        expect(messaging.saveContacts).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }));

        await waitFor(() => expect(messaging.saveContacts).toHaveBeenCalledTimes(1));
        expect(messaging.saveContacts).toHaveBeenCalledWith({
            records: [expect.objectContaining({ name: 'Ada Lovelace' })],
            expectedUpdatedAt: [null],
        });
        await waitFor(() => expect(takeImportPlan()).toBeNull());
        expect(await screen.findByRole('heading', { level: 1, name: 'Backup and Recovery' })).toBeTruthy();
    });
});
