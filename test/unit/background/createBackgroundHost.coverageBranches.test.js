// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { decoder } from '@xchain-wallet/core';
import { networks } from 'bitcoinjs-lib';
import {
    changeWalletPassword,
    createBackgroundHost,
    PasswordChangeConflictError,
    PasswordChangeUnavailableError,
} from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const VALID_REQUEST = {
    walletId: 'wallet-1',
    currentPassword: 'old-password',
    newPassword: 'new-password',
};

function makeChangeHarness(overrides = {}) {
    const wallet = { id: 'wallet-1', kdfParams: { salt: 'salt' }, importedKeys: [] };
    const oldKey = new Uint8Array([1, 2]);
    const newKey = new Uint8Array([3, 4]);
    const deps = {
        vault: {
            isOpen: true,
            wallets: {
                get: vi.fn(async () => wallet),
                list: vi.fn(async () => [wallet]),
            },
            keyMatches: vi.fn(() => true),
            rekey: vi.fn(async () => true),
        },
        chainRegistry: {},
        sdkRegistry: {},
        vaultKeyring: {
            kdfParams: vi.fn(async () => ({ salt: 'vault-salt' })),
            commit: vi.fn(async () => {}),
        },
        signerPool: {
            unlockOne: vi.fn(async () => {}),
            evict: vi.fn(),
        },
        ...overrides,
    };
    const operations = {
        unlockWallet: vi.fn(async () => ({ lock: () => {} })),
        rekeyWalletRecord: vi.fn(async () => true),
        deriveMasterKey: vi.fn()
            .mockResolvedValueOnce(oldKey)
            .mockResolvedValueOnce(newKey),
    };
    return { deps, operations, wallet, oldKey, newKey };
}

describe('background host password change edge branches', () => {
    it.each([
        [{}, /walletId is required/],
        [{ walletId: 'wallet-1' }, /currentPassword is required/],
        [{ walletId: 'wallet-1', currentPassword: 'old-password' }, /newPassword is required/],
        [{ ...VALID_REQUEST, newPassword: 'short' }, /at least 8 characters/],
        [{ ...VALID_REQUEST, newPassword: 'old-password' }, /differs/],
    ])('validates the request before reading the vault', async (request, expected) => {
        await expect(changeWalletPassword(request, {})).rejects.toThrow(expected);
    });

    it('reports a missing wallet', async () => {
        const { deps, operations } = makeChangeHarness();
        deps.vault.wallets.get.mockResolvedValue(null);

        await expect(changeWalletPassword(VALID_REQUEST, deps, operations))
            .rejects.toThrow('Wallet not found: wallet-1');
    });

    it('contains signer cleanup failures and requires a committing keyring', async () => {
        const { deps, operations } = makeChangeHarness();
        operations.unlockWallet.mockResolvedValue({ lock: () => { throw new Error('cleanup failed'); } });
        deps.vaultKeyring.commit = undefined;

        await expect(changeWalletPassword(VALID_REQUEST, deps, operations))
            .rejects.toBeInstanceOf(PasswordChangeUnavailableError);
    });

    it('rejects records without password-protected material and clears derived keys', async () => {
        const { deps, operations, oldKey } = makeChangeHarness();
        operations.rekeyWalletRecord.mockResolvedValue(false);

        await expect(changeWalletPassword(VALID_REQUEST, deps, operations))
            .rejects.toThrow('no password-protected key material');
        expect([...oldKey]).toEqual([0, 0]);
    });

    it('maps a vault write conflict to the public conflict error', async () => {
        const { deps, operations, oldKey, newKey } = makeChangeHarness();
        deps.vault.rekey.mockRejectedValue(Object.assign(new Error('stale'), { name: 'VaultConflictError' }));

        await expect(changeWalletPassword(VALID_REQUEST, deps, operations))
            .rejects.toBeInstanceOf(PasswordChangeConflictError);
        expect([...oldKey]).toEqual([0, 0]);
        expect([...newKey]).toEqual([0, 0]);
    });
});

describe('action.describe contract call details', () => {
    it('matches the in-wallet post-processing for ambiguous and hidden arguments', async () => {
        const hidden = `x${String.fromCharCode(0x200B)}y`;
        const request = {
            chainId: 'bitcoin-regtest',
            action: 'EXECUTE',
            params: { PARAMS: ['a, b', hidden] },
        };
        const parsed = { action: request.action, version: undefined, params: request.params };
        const describe = (action) => ({
            summary: 'Call flags() on contract #12',
            details: [{ label: 'Arguments', value: action.params.PARAMS.join(', ') }],
            warnings: [],
        });
        const host = createBackgroundHost({
            vault: {},
            chainRegistry: { get: () => ({ id: request.chainId }) },
            sdkRegistry: { get: () => ({ decoder: { describe } }) },
            broadcastQueueStorage: null,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const expected = decoder.withContractCallDescriptions(
            decoder.withListRemovalDescriptions(describe(parsed), parsed),
            parsed,
        );

        const response = await host.handle({ type: 'action.describe', request });

        expect(response).toEqual({ ok: true, result: expected });
        expect(response.result.details).toEqual([
            { label: 'Argument 1', value: 'a, b' },
            { label: 'Argument 2', value: 'x[U+200B]y' },
        ]);
    });
});

describe('oracle feed freshness', () => {
    it('forwards a fresh host request to the SDK oracle read', async () => {
        const sdk = { getOraclePrices: vi.fn().mockResolvedValue({ data: [] }) };
        const host = createBackgroundHost({
            vault: {},
            chainRegistry: { get: () => ({ id: 'bitcoin-regtest' }) },
            sdkRegistry: { get: () => sdk },
            broadcastQueueStorage: null,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });

        const response = await host.handle({
            type: 'oracle.feeds',
            request: {
                chainId: 'bitcoin-regtest', address: 'oracle-addr', fresh: true,
            },
        });

        expect(response).toEqual({ ok: true, result: [] });
        expect(sdk.getOraclePrices).toHaveBeenCalledWith(
            'oracle-addr', 'address', { fresh: true },
        );
    });
});

describe('broadcast queue landed commit settlement', () => {
    it('settles the claim after commit-time accounting is refused and the reveal fails permanently', async () => {
        const commit = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
        const reveal = signedTxFor({
            inputs: [{ type: 'p2wpkh', txid: '0002'.repeat(16), vout: 1 }],
            outputs: [{ script: `0014${'dd'.repeat(20)}`, value: 89_000 }],
        });
        const adsCommit = {
            chainId: 'bitcoin-mainnet',
            donationIncluded: true,
            donatedFiat: '30',
            currency: 'USD',
            mainnet: true,
            reservationId: 'pending-1',
            encoding: 'TAPROOT',
        };
        const queueEntry = {
            id: 'queue-1',
            chainId: 'bitcoin-mainnet',
            signedTxHex: commit.txHex,
            txid: 'commit-id',
            revealTxHex: reveal.txHex,
            revealTxid: 'reveal-id',
            pendingTxId: 'pending-1',
            summary: 'Issue',
            signedAt: 1,
            broadcastUnanswered: false,
            adsCommit,
        };
        const rows = new Map();
        const pendingTxs = {
            get: async (id) => structuredClone(rows.get(id) ?? null),
            put: async (row) => { rows.set(row.id, structuredClone(row)); },
            update: async (id, decide) => {
                const next = decide(structuredClone(rows.get(id) ?? null));
                if (next == null) return false;
                rows.set(id, structuredClone(next));
                return true;
            },
            list: async () => [...rows.values()].map((row) => structuredClone(row)),
            findBy: async (key, value) => [...rows.values()]
                .filter((row) => row[key] === value).map((row) => structuredClone(row)),
        };
        await pendingTxs.put({
            id: 'pending-1', chain: 'bitcoin', network: 'mainnet', fromAddress: 'bc1qsource',
            status: 'queued', txHex: commit.txHex, txid: 'commit-id',
            revealTxHex: reveal.txHex, revealTxid: 'reveal-id', adsCommit,
        });
        const defaults = createDefaultSettings();
        let settings = {
            ...defaults,
            ads: {
                ...defaults.ads,
                queued: '30',
                sendAt: '25',
                reserved: {
                    id: 'pending-1', fiat: '30', currency: 'USD', chainId: 'bitcoin-mainnet',
                    pendingTxId: 'pending-1', at: 1,
                },
            },
        };
        let settingsWrites = 0;
        const vault = {
            pendingTxs,
            wallets: {
                get: async () => ({ id: 'wallet-1', name: 'Main', importedAddressIds: [] }),
                list: async () => [{ id: 'wallet-1', name: 'Main', importedAddressIds: [] }],
            },
            settings: {
                get: async () => structuredClone(settings),
                put: async (next) => {
                    settingsWrites += 1;
                    if (settingsWrites <= 2) throw new Error('refused commit settlement');
                    settings = structuredClone(next);
                },
            },
        };
        const storage = {
            load: async () => ({ 'wallet-1': [structuredClone(queueEntry)] }),
            save: async () => {},
            clear: async () => {},
        };
        const tracker = trackerFor(commit.prevouts, networks.regtest);
        const broadcastTx = vi.fn(async (hex) => {
            if (hex === reveal.txHex) throw new Error('bad-txns-inputs-missingorspent');
            return { txid: 'commit-id' };
        });
        const sdk = {
            encoder: { broadcastTx, getUTXOs: tracker.getUTXOs },
            wallet: { getBitcoinNetwork: () => networks.regtest },
        };
        const host = createBackgroundHost({
            vault,
            chainRegistry: {
                get: () => ({ id: 'bitcoin-mainnet', coin: 'bitcoin', networkKind: 'mainnet' }),
                list: () => [],
                chainIdFor: () => 'bitcoin-mainnet',
            },
            sdkRegistry: { get: () => sdk, for: () => sdk },
            signerPool: { get: () => null, has: () => false },
            approvals: { request: async () => ({ approved: true }) },
            bridgeEvents: { emit() {} },
            getDiagnosticContext: () => ({}),
            broadcastQueueStorage: storage,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let response;
        try {
            response = await host.handle({
                type: 'broadcast.queue.broadcast', request: { walletId: 'wallet-1', id: 'queue-1' },
            });
        } finally {
            warn.mockRestore();
        }

        expect(response.ok).toBe(false);
        expect(broadcastTx).toHaveBeenCalledTimes(2);
        expect(await pendingTxs.get('pending-1')).toMatchObject({
            status: 'broadcast', txid: 'commit-id', commitLanded: true, revealRetired: true,
        });
        expect(settingsWrites).toBe(3);
        expect(settings.ads).toMatchObject({ queued: '0', donated: '30', donationCount: 1 });
        expect(settings.ads.reserved).toBeUndefined();
    });
});
