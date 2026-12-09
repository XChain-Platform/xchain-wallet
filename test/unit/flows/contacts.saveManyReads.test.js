// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import { saveContacts } from '../../../packages/core/src/flows/contacts.js';
import {
    openCountedContactsVault,
    profileContacts,
} from '../../helpers/contactsReadFixtures.js';

describe('saveContacts read count', () => {
    it('uses one vault read and one write independent of batch size', async () => {
        const observations = [];

        for (const count of [10, 500]) {
            const { vault, counts } = await openCountedContactsVault(profileContacts(10, { prefix: 's' }));
            const result = await saveContacts({
                vault,
                records: profileContacts(count, { prefix: 'n' }),
            });

            expect(result.failures).toEqual([]);
            expect(result.saved).toHaveLength(count);
            expect(await vault.contacts.count()).toBe(count + 10);
            expect(counts()).toEqual({ list: 1, putMany: 1, save: 1 });
            observations.push(counts());
        }

        expect(observations[0]).toEqual(observations[1]);
    });
});
