// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    buildAccountWindowStore,
    createVaultWindowPersistence,
} from '../../../packages/core/src/cosigner/vaultWindowPersistence.js';
import { passiveCoSign } from '../../../packages/core/src/flows/passiveCoSign.js';
import { previewCoSignRequest } from '../../../packages/core/src/flows/previewCoSignRequest.js';

function account(overrides = {}) {
    return {
        id: 'account-1',
        walletId: 'wallet-1',
        chainId: 'bitcoin-mainnet',
        policy: { maxPerWindow: { hours: 24 } },
        window: null,
        ...overrides,
    };
}

function vaultReturning(value) {
    return {
        coSignerAccounts: {
            async get() { return value; },
            async put() {},
        },
    };
}

describe('createVaultWindowPersistence edge cases', () => {
    it.each([null, [], 'scope'])('rejects invalid expected scope %j', (expectedScope) => {
        expect(() => createVaultWindowPersistence(vaultReturning(account()), 'account-1', expectedScope))
            .toThrow(/expectedScope/);
    });

    it('rejects an account returned under the wrong id on reads and writes', async () => {
        const persistence = createVaultWindowPersistence(
            vaultReturning(account({ id: 'account-2' })),
            'account-1',
        );

        await expect(persistence.read()).rejects.toThrow(/different account/);
        await expect(persistence.write({ version: 1, entries: [] }))
            .rejects.toThrow(/different account/);
    });

    it.each(['walletId', 'chainId'])('checks expected %s scope on reads', async (field) => {
        const current = account({ [field]: 'changed' });
        const persistence = createVaultWindowPersistence(
            vaultReturning(current),
            current.id,
            { [field]: account()[field] },
        );

        await expect(persistence.read()).rejects.toThrow(new RegExp(`${field} changed`));
    });
});

describe('buildAccountWindowStore edge cases', () => {
    it.each([null, {}, { policy: null }])('requires an account policy for %j', (value) => {
        expect(() => buildAccountWindowStore({ vault: vaultReturning(value), account: value }))
            .toThrow(/account with a policy/);
    });

    it.each(['id', 'walletId', 'chainId'])('requires nonblank account.%s', (field) => {
        const value = account({ [field]: '   ' });
        expect(() => buildAccountWindowStore({ vault: vaultReturning(value), account: value }))
            .toThrow(new RegExp(`account\\.${field}`));
    });

    it.each([false, -1, Number.POSITIVE_INFINITY, '24'])('rejects invalid window hours %j', (hours) => {
        const value = account({ policy: { maxPerWindow: { hours } } });
        expect(() => buildAccountWindowStore({ vault: vaultReturning(value), account: value }))
            .toThrow(/positive number/);
    });

    it.each([null, undefined])('returns null for an absent window cap', (maxPerWindow) => {
        const value = account({ policy: { maxPerWindow } });
        expect(buildAccountWindowStore({ vault: vaultReturning(value), account: value })).toBeNull();
    });

    it('refuses signing and preview after a legacy low-level write and window widening', async () => {
        const now = 48 * 3600 * 1000;
        let current = account({
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 24 } },
            window: {
                version: 1,
                entries: [{ t: now - 3600 * 1000, action: 'SEND', amount: '1' }],
                lastSeen: now - 1000,
            },
        });
        const vault = {
            coSignerAccounts: {
                async get() { return current; },
                async put(next) { current = next; },
            },
        };
        await createVaultWindowPersistence(vault, current.id, {}, { now: () => now }).write({
            version: 1,
            entries: [{ t: now, action: 'SEND', amount: '2' }],
            lastSeen: now,
        });
        expect(current.window.coverageStart).toBe(now - 24 * 3600 * 1000);
        current = {
            ...current,
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 48 } },
        };
        const store = buildAccountWindowStore({ vault, account: current, now: () => now });
        const sdk = {
            coSigner: {
                CoSigner: class {},
                decodeActionFromPsbt: () => ({ ok: true, action: 'SEND', version: 1, params: {} }),
                evaluatePolicy: () => ({ ok: true, evaluation: {} }),
            },
        };

        await expect(passiveCoSign({
            sdk,
            secretKey: new Uint8Array(32),
            publicKeys: ['agent', 'daemon'],
            policy: current.policy,
            windowStore: store,
            request: { psbt: 'aa' },
        })).resolves.toMatchObject({ approved: false, reason: 'WINDOW_STATE_CORRUPT' });
        expect(current.window.coverageStart).toBe(now - 24 * 3600 * 1000);
        await expect(previewCoSignRequest({
            vault,
            sdkRegistry: { get: () => sdk },
            accountId: current.id,
            request: { psbt: 'aa' },
            now: () => now,
        })).resolves.toMatchObject({ policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING' });
    });

    it('migrates a window saved before coverage tracking under an unchanged policy and rejects a later widening', async () => {
        const now = 72 * 3600 * 1000;
        const hour = 3600 * 1000;
        let current = account({
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 24 } },
            window: {
                version: 1,
                entries: [{ t: now - hour, action: 'SEND', tick: 'BTC', amount: '1', txid: null }],
                lastSeen: now - 1000,
            },
        });
        const vault = {
            coSignerAccounts: {
                async get() { return current; },
                async put(next) { current = next; },
            },
        };
        const sdk = {
            wallet: { decomposePsbt: () => ({ inputs: [{ value: 10000 }], outputs: [{ value: 9000 }] }) },
            coSigner: {
                CoSigner: class {
                    process() { return { approved: true, signatures: [], action: 'SEND' }; }
                },
                decodeActionFromPsbt: () => ({ ok: true, action: 'SEND', version: 1, params: {} }),
                evaluatePolicy: () => ({ ok: true, evaluation: {} }),
            },
        };

        const preview = await previewCoSignRequest({
            vault,
            sdkRegistry: { get: () => sdk },
            accountId: current.id,
            request: { psbt: 'aa' },
            now: () => now,
        });
        expect(preview.policyOk).toBe(true);
        expect(current.window.coverageStart).toBe(now - 24 * hour);

        const store = buildAccountWindowStore({ vault, account: current, now: () => now });
        await expect(passiveCoSign({
            sdk,
            secretKey: new Uint8Array(32),
            publicKeys: ['agent', 'daemon'],
            policy: current.policy,
            windowStore: store,
            request: { psbt: 'aa' },
        })).resolves.toMatchObject({ approved: true });

        current = {
            ...current,
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 48 } },
        };
        const widenedStore = buildAccountWindowStore({ vault, account: current, now: () => now });
        await expect(passiveCoSign({
            sdk,
            secretKey: new Uint8Array(32),
            publicKeys: ['agent', 'daemon'],
            policy: current.policy,
            windowStore: widenedStore,
            request: { psbt: 'aa' },
        })).resolves.toMatchObject({ approved: false, reason: 'WINDOW_STATE_CORRUPT' });
        await expect(previewCoSignRequest({
            vault,
            sdkRegistry: { get: () => sdk },
            accountId: current.id,
            request: { psbt: 'aa' },
            now: () => now,
        })).resolves.toMatchObject({ policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING' });
    });

    it('refuses a small widening after migrating a legacy window', async () => {
        const hour = 3600 * 1000;
        const now = 72 * hour;
        let current = account({
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 24 } },
            window: {
                version: 1,
                entries: [{ t: now - 20 * hour, action: 'SEND', amount: '1' }],
                lastSeen: now - 1000,
            },
        });
        const vault = {
            coSignerAccounts: {
                async get() { return current; },
                async put(next) { current = next; },
            },
        };

        await buildAccountWindowStore({ vault, account: current, now: () => now }).load();
        expect(current.window.coverageStart).toBe(now - 24 * hour);
        current = {
            ...current,
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 30 } },
        };

        await expect(buildAccountWindowStore({ vault, account: current, now: () => now }).load())
            .rejects.toThrow(/does not span/);
    });

    it('refuses a duration that reaches before known coverage', async () => {
        const now = 48 * 3600 * 1000;
        const value = account({
            policy: { maxPerWindow: { hours: 24 } },
            window: { version: 1, entries: [], coverageStart: now - 2 * 3600 * 1000 },
        });
        const store = buildAccountWindowStore({ vault: vaultReturning(value), account: value, now: () => now });

        await expect(store.load()).rejects.toThrow(/does not span/);
    });

    it.each([
        [null, /boundary is unknown/],
        [-1, /boundary is invalid/],
        [Number.POSITIVE_INFINITY, /boundary is invalid/],
    ])('refuses an explicit invalid coverage boundary %j', async (coverageStart, message) => {
        const now = 48 * 3600 * 1000;
        const value = account({
            window: { version: 1, entries: [], coverageStart },
        });
        const store = buildAccountWindowStore({ vault: vaultReturning(value), account: value, now: () => now });

        await expect(store.load()).rejects.toThrow(message);
    });

    it('persists and accepts the coverage boundary for the configured duration', async () => {
        const now = 48 * 3600 * 1000;
        let current = account();
        const vault = {
            coSignerAccounts: {
                async get() { return current; },
                async put(next) { current = next; },
            },
        };
        const store = buildAccountWindowStore({ vault, account: current, now: () => now });
        await store.load();
        store.record({ action: 'SEND', tick: 'X', amount: '1' });
        await store.flush();

        expect(current.window.coverageStart).toBe(now - 24 * 3600 * 1000);
        const reopened = buildAccountWindowStore({ vault, account: current, now: () => now });
        await expect(reopened.load()).resolves.toBeUndefined();
    });

    it('refuses a low-level legacy write after window lengthening', async () => {
        const now = 72 * 3600 * 1000;
        let current = account();
        const vault = {
            coSignerAccounts: {
                async get() { return current; },
                async put(next) { current = next; },
            },
        };
        await createVaultWindowPersistence(vault, current.id, {}, { now: () => now }).write({
            version: 1,
            entries: [
                { t: now - 10 * 3600 * 1000, action: 'SEND', amount: '1' },
                { t: now - 60 * 3600 * 1000, action: 'SEND', amount: '1' },
            ],
            lastSeen: now - 1000,
        });
        current = { ...current, policy: { maxPerWindow: { hours: 48 } } };

        const store = buildAccountWindowStore({ vault, account: current, now: () => now });
        await expect(store.load()).rejects.toThrow(/does not span/);
    });
});
