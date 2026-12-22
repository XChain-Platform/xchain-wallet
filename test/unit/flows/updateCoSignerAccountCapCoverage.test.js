// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: removing a spending cap or adding one back restarts the window's
// recorded history at the edit. Approvals made while uncapped are never
// recorded, so a restored cap must refuse until one full window of history
// exists instead of granting a fresh budget on top of the unrecorded spends.

import { describe, it, expect, beforeEach } from 'vitest';
import { updateCoSignerAccount } from '../../../packages/core/src/flows/updateCoSignerAccount.js';
import { createCoSignerAccount, validateCoSignerAccount } from '../../../packages/core/src/schemas/coSignerAccount.js';
import { buildAccountWindowStore } from '../../../packages/core/src/cosigner/vaultWindowPersistence.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { emptyDocument, encodeDocument, decodeDocument } from '../../../packages/core/src/storage/codec.js';

const MASTER_KEY = new Uint8Array(32).fill(9);
const AGENT = '02' + 'a'.repeat(64);
const DAEMON = '02' + 'b'.repeat(64);
const HOUR = 3600 * 1000;
const T0 = 1000 * HOUR;

const capped = (hours) => ({ allowedActions: ['SEND'], maxPerWindow: { hours, maxActions: 5 } });
const uncapped = () => ({ allowedActions: ['SEND'] });

function seedRecord(overrides = {}) {
    return createCoSignerAccount({
        walletId: 'wallet-1',
        chainId: 'bitcoin-regtest',
        aggregateAddress: 'bcrt1paggregateexample',
        agentPubkey: AGENT,
        daemonPubkey: DAEMON,
        daemonDerivationPath: "m/86'/0'/0'/0/3",
        publicKeyOrder: [AGENT.toLowerCase(), DAEMON.toLowerCase()],
        policy: uncapped(),
        name: 'Trading agent',
        ...overrides,
    });
}

async function loadAt(vault, id, at) {
    const account = await vault.coSignerAccounts.get(id);
    const store = buildAccountWindowStore({ vault, account, now: () => at });
    await store.load();
    return store;
}

async function edit(vault, id, policy, at) {
    return updateCoSignerAccount({ vault, id, patch: { policy }, now: () => at });
}

describe('updateCoSignerAccount: cap removal and restore restart window coverage', () => {
    /** @type {Vault} */
    let vault;
    let record;
    beforeEach(async () => {
        vault = new Vault({ backend: new InMemoryBackend(), masterKey: MASTER_KEY });
        await vault.open();
        record = seedRecord({ policy: capped(24) });
        record = {
            ...record,
            window: {
                version: 1,
                entries: [{ t: T0 - 2 * HOUR, action: 'SEND', amount: '1' }],
                lastSeen: T0 - HOUR,
                coverageStart: T0 - 24 * HOUR,
            },
        };
        await vault.coSignerAccounts.put(record);
    });

    it('stamps coverage at removal and again at restore, then refuses for one full window', async () => {
        const removed = await edit(vault, record.id, uncapped(), T0);
        expect(removed.policy.maxPerWindow).toBeNull();
        expect(removed.window.coverageStart).toBe(T0);
        expect(removed.window.entries).toEqual(record.window.entries);

        const restoreAt = T0 + HOUR;
        const restored = await edit(vault, record.id, capped(24), restoreAt);
        expect(restored.window.coverageStart).toBe(restoreAt);
        expect(validateCoSignerAccount(restored).ok).toBe(true);

        await expect(loadAt(vault, record.id, restoreAt)).rejects.toThrow(/does not span/);
        await expect(loadAt(vault, record.id, restoreAt + 23 * HOUR)).rejects.toThrow(/does not span/);
        await expect(loadAt(vault, record.id, restoreAt + 24 * HOUR)).resolves.toBeTruthy();
    });

    it('does not let a clock set back for the restore backdate the history', async () => {
        await edit(vault, record.id, uncapped(), T0);
        const restored = await edit(vault, record.id, capped(24), T0 - 24 * HOUR);
        expect(restored.window.coverageStart).toBe(T0);
        // The clock is right again: the uncapped spends before T0 are still unrecorded.
        await expect(loadAt(vault, record.id, T0 + HOUR)).rejects.toThrow(/does not span/);
        await expect(loadAt(vault, record.id, T0 + 24 * HOUR)).resolves.toBeTruthy();
    });

    it('restores with a different duration and refuses until that new duration is covered', async () => {
        await edit(vault, record.id, uncapped(), T0);
        const restoreAt = T0 + 2 * HOUR;
        const restored = await edit(vault, record.id, capped(6), restoreAt);
        expect(restored.window.coverageStart).toBe(restoreAt);
        await expect(loadAt(vault, record.id, restoreAt + 5 * HOUR)).rejects.toThrow(/does not span/);
        await expect(loadAt(vault, record.id, restoreAt + 6 * HOUR)).resolves.toBeTruthy();
    });

    it('restores a cap on an account whose window was never written', async () => {
        await vault.coSignerAccounts.put({ ...record, window: null });
        const removed = await edit(vault, record.id, uncapped(), T0);
        expect(removed.window).toBeNull();

        const restoreAt = T0 + HOUR;
        const restored = await edit(vault, record.id, capped(24), restoreAt);
        expect(restored.window).toEqual({ version: 1, entries: [], coverageStart: restoreAt });
        await expect(loadAt(vault, record.id, restoreAt)).rejects.toThrow(/does not span/);
    });

    it('adds a first cap to an account that never had one and refuses until a full window is recorded', async () => {
        const fresh = seedRecord({ aggregateAddress: 'bcrt1pneverwascapped' });
        await vault.coSignerAccounts.put(fresh);
        expect(fresh.window).toBeNull();

        const capAt = T0;
        const updated = await edit(vault, fresh.id, capped(12), capAt);
        expect(updated.window).toEqual({ version: 1, entries: [], coverageStart: capAt });
        await expect(loadAt(vault, fresh.id, capAt + 11 * HOUR)).rejects.toThrow(/does not span/);
        await expect(loadAt(vault, fresh.id, capAt + 12 * HOUR)).resolves.toBeTruthy();
    });

    it('stamps the edit time, not now minus the window, on a legacy window with no boundary', async () => {
        await vault.coSignerAccounts.put({
            ...record,
            policy: uncapped(),
            window: { version: 1, entries: [] },
        });
        const updated = await edit(vault, record.id, capped(24), T0);
        expect(updated.window.coverageStart).toBe(T0);
    });

    it('leaves coverage alone on edits that keep the cap', async () => {
        const renamed = await updateCoSignerAccount({
            vault, id: record.id, patch: { name: 'Renamed' }, now: () => T0,
        });
        expect(renamed.window.coverageStart).toBe(T0 - 24 * HOUR);

        const sameCap = await edit(vault, record.id, { allowedActions: ['SEND'], maxPerWindow: { hours: 24, maxActions: 9 } }, T0 + HOUR);
        expect(sameCap.window.coverageStart).toBe(T0 - 24 * HOUR);

        const narrowed = await edit(vault, record.id, capped(12), T0 + 2 * HOUR);
        expect(narrowed.window.coverageStart).toBe(T0 - 24 * HOUR);
    });

    it('leaves an uncapped account with no window untouched when it stays uncapped', async () => {
        const fresh = seedRecord({ aggregateAddress: 'bcrt1pstaysuncapped' });
        await vault.coSignerAccounts.put(fresh);
        const updated = await edit(vault, fresh.id, { allowedActions: ['SEND', 'ISSUE'] }, T0);
        expect(updated.window).toBeNull();
    });

    it('keeps the restarted boundary through a backup restore', async () => {
        await edit(vault, record.id, uncapped(), T0);
        const restoreAt = T0 + HOUR;
        await edit(vault, record.id, capped(24), restoreAt);

        const doc = { ...emptyDocument(), coSignerAccounts: [await vault.coSignerAccounts.get(record.id)] };
        const blob = await encodeDocument(MASTER_KEY, doc);
        const decoded = await decodeDocument(MASTER_KEY, blob);

        const restoredVault = new Vault({ backend: new InMemoryBackend(), masterKey: MASTER_KEY });
        await restoredVault.open();
        await restoredVault.coSignerAccounts.put(decoded.coSignerAccounts[0]);
        const account = await restoredVault.coSignerAccounts.get(record.id);
        expect(account.window.coverageStart).toBe(restoreAt);
        await expect(loadAt(restoredVault, record.id, restoreAt + 23 * HOUR)).rejects.toThrow(/does not span/);
    });
});
