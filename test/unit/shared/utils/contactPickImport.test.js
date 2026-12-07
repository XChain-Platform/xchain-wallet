// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { planPickedContact } from '../../../../packages/core/src/shared/utils/contactPickImport.js';

const NOW = '2026-12-01T12:00:00.000Z';
const pickedContact = {
    name: 'Ada Lovelace',
    phones: [{ label: 'mobile', value: '+1 555 0100' }],
    emails: [{ label: 'work', value: 'ada@example.com' }],
    postalAddresses: [{ label: 'home', street: '1 Main St', country: 'United States' }],
};

async function expectPickedOnce(existing, picked, expected) {
    const pick = vi.fn().mockResolvedValue(picked);
    await expect(planPickedContact(existing, pick)).resolves.toEqual(expected);
    expect(pick).toHaveBeenCalledOnce();
}

describe('planPickedContact', () => {
    it.each([null, undefined])('plans a cancelled pick from %s', async (picked) => {
        await expectPickedOnce([], picked, { status: 'cancelled' });
    });

    it('plans an unreadable pick rejection', async () => {
        const pick = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'UNREADABLE' }));
        await expect(planPickedContact([], pick)).resolves.toEqual({ status: 'unreadable' });
        expect(pick).toHaveBeenCalledOnce();
    });

    it('rejects another picker error unchanged', async () => {
        const error = Object.assign(new Error('x'), { code: 'OTHER' });
        const pick = vi.fn().mockRejectedValue(error);
        await expect(planPickedContact([], pick)).rejects.toBe(error);
        expect(pick).toHaveBeenCalledOnce();
    });

    it('does not reinterpret a later unreadable planning error as a picker rejection', async () => {
        const error = Object.assign(new Error('x'), { code: 'UNREADABLE' });
        const picked = Object.defineProperty({}, 'phones', { get: () => { throw error; } });
        const pick = vi.fn().mockResolvedValue(picked);
        await expect(planPickedContact([], pick)).rejects.toBe(error);
        expect(pick).toHaveBeenCalledOnce();
    });

    it('plans one picked contact as New with its profile fields', async () => {
        const pick = vi.fn().mockResolvedValue(pickedContact);
        const result = await planPickedContact({}, pick);

        expect(result).toMatchObject({
            status: 'review',
            refused: 0,
            plan: [{
                status: 'New',
                candidate: {
                    phones: [{ label: 'mobile', value: '+1 555 0100' }],
                    emails: [{ label: 'work', value: 'ada@example.com' }],
                    postalAddresses: [{ label: 'home', street: '1 Main St', countryCode: 'US' }],
                },
            }],
        });
        expect(pick).toHaveBeenCalledOnce();
    });

    it('plans a same-name picked contact as Merge into the saved contact', async () => {
        const saved = {
            schemaVersion: 1,
            id: 'ada',
            name: 'Ada Lovelace',
            notes: '',
            entries: [{ chain: 'bitcoin', address: 'bc1qada', label: '' }],
            avatarSeed: 'ada',
            createdAt: NOW,
            updatedAt: NOW,
        };
        const pick = vi.fn().mockResolvedValue(pickedContact);
        const result = await planPickedContact([saved], pick);

        expect(result).toMatchObject({
            status: 'review',
            refused: 0,
            plan: [{ status: 'Merge', target: saved, matchedBy: 'name' }],
        });
        expect(result.plan[0].candidate).toMatchObject({
            phones: [{ value: '+1 555 0100' }],
            emails: [{ value: 'ada@example.com' }],
            postalAddresses: [{ street: '1 Main St' }],
        });
        expect(pick).toHaveBeenCalledOnce();
    });
});
