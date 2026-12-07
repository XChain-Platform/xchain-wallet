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
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ToastHost } from '../../../packages/core/src/shared/components/ToastHost.jsx';
import { ContactsList } from '../../../packages/core/src/shared/routes/ContactsList.jsx';
import { countCalls } from '../../helpers/readCounter.js';

const METHODS = ['listContacts', 'labelSyncStatusRequest', 'saveContact', 'deleteContact'];
const AT = '2026-01-01T00:00:00.000Z';

function contact(index) {
    const suffix = String(index).padStart(4, '0');
    const address = `bc1qcontact${suffix}`;
    return {
        schemaVersion: 1,
        id: `contact-${suffix}`,
        name: `Contact ${suffix}`,
        notes: '',
        entries: [{ chain: 'bitcoin', address, label: '' }],
        avatarSeed: address,
        createdAt: AT,
        updatedAt: AT,
    };
}

async function countsFor(size) {
    const records = Array.from({ length: size }, (_, index) => contact(index + 1));
    const counter = countCalls({
        listContacts: async () => records,
        labelSyncStatusRequest: async () => ({}),
        saveContact: async () => {},
        deleteContact: async () => {},
    });

    const view = render(
        <MessagingProvider shell="web" messaging={counter.api}>
            <ToastHost>
                <ContactsList walletId="w1" onBack={() => {}} />
            </ToastHost>
        </MessagingProvider>,
    );
    const name = await screen.findByText('Contact 0001', {}, { timeout: 30_000 });
    fireEvent.click(name.closest('button'));
    await screen.findByRole('tablist', { name: 'Contact sections' }, { timeout: 30_000 });

    const counts = Object.fromEntries(METHODS.map((method) => [method, counter.counts[method] ?? 0]));
    view.unmount();
    return counts;
}

afterEach(() => cleanup());

describe('ContactsList messaging reads', () => {
    it('uses the same number of messaging calls for 10 and 1,000 contacts', async () => {
        const ten = await countsFor(10);
        const thousand = await countsFor(1_000);

        expect(ten.listContacts).toBeGreaterThan(0);
        expect(thousand).toEqual(ten);
    }, 60_000);
});
