// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import {
    applyLabelSyncPayload,
    buildLabelSyncPayload,
    labelSyncContactProjection,
} from '../../../packages/core/src/flows/labelSync.js';

const AT = '2026-12-01T00:00:00.000Z';

function syncContact(id, name = `Contact ${id}`) {
    return {
        id,
        name,
        notes: 'public note',
        entries: [{ chain: 'bitcoin', address: `bc1q${id}`, label: 'primary' }],
    };
}

function vaultWith({ contacts = [], wallet = { id: 'wallet-1' } } = {}) {
    return {
        wallets: { get: vi.fn(async () => wallet) },
        accounts: { list: vi.fn(async () => []) },
        addresses: {
            list: vi.fn(async () => []),
            put: vi.fn(),
        },
        contacts: {
            list: vi.fn(async () => contacts),
            put: vi.fn(),
            putMany: vi.fn(),
        },
    };
}

function payload(contacts) {
    return { version: 1, updatedAt: AT, labels: [], contacts };
}

describe('label sync contact profiles', () => {
    it('publishes only the contact projection and omits contacts without entries', async () => {
        const profile = {
            ...syncContact('alice', 'Alice'),
            phones: [{ label: 'mobile', value: '+1 555 0100' }],
            emails: [{ label: 'work', value: 'alice@example.test' }],
            postalAddresses: [{ label: 'home', street: '1 Private Way' }],
            website: 'https://alice.example.test',
            birthday: '1990-01-02',
            look: { colour: '#123456', shape: 'rounded', image: null },
            avatarSeed: 'private-avatar-seed',
        };
        const empty = { ...profile, id: 'empty', entries: [] };
        const vault = vaultWith({ contacts: [profile, empty] });

        const result = await buildLabelSyncPayload({
            vault,
            walletId: 'wallet-1',
            seed: new Uint8Array([1, 2, 3]),
        });

        expect(result.body.contacts).toEqual([labelSyncContactProjection(profile)]);
        expect(result.body.contacts[0]).toEqual(syncContact('alice', 'Alice'));
        expect(JSON.stringify(result.body.contacts)).not.toContain('Private');
    });

    it('preserves every existing profile field and the contact look on merge', async () => {
        const existing = {
            schemaVersion: 2,
            ...syncContact('alice', 'Old Alice'),
            avatarSeed: 'kept-seed',
            phones: [{ label: 'mobile', value: '+1 555 0100' }],
            postalAddresses: [{ label: 'home', street: '1 Private Way' }],
            look: { colour: '#123456', shape: 'rounded', image: null },
            createdAt: AT,
            updatedAt: AT,
        };
        const vault = vaultWith({ contacts: [existing] });

        await applyLabelSyncPayload({
            vault,
            walletId: 'wallet-1',
            payload: payload([syncContact('alice', 'New Alice')]),
        });

        expect(vault.contacts.putMany).toHaveBeenCalledOnce();
        expect(vault.contacts.putMany.mock.calls[0][0][0]).toMatchObject({
            phones: existing.phones,
            postalAddresses: existing.postalAddresses,
            look: existing.look,
            avatarSeed: existing.avatarSeed,
            name: 'New Alice',
        });
    });

    it('writes 50 added contacts in one batch and never writes them individually', async () => {
        const vault = vaultWith();
        const contacts = Array.from({ length: 50 }, (_, index) => syncContact(`contact-${index}`));

        const result = await applyLabelSyncPayload({
            vault,
            walletId: 'wallet-1',
            payload: payload(contacts),
        });

        expect(result.contactsAdded).toBe(50);
        expect(vault.contacts.putMany).toHaveBeenCalledOnce();
        expect(vault.contacts.putMany).toHaveBeenCalledWith(expect.any(Array));
        expect(vault.contacts.putMany.mock.calls[0][0]).toHaveLength(50);
        expect(vault.contacts.put).not.toHaveBeenCalled();
    });
});
