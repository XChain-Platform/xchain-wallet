// Copyright 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { handleWalletUnlock } from '../../../packages/extension/src/background/walletUnlock.js';
import { createVaultKeyring } from '../../../packages/extension/src/background/vaultKeyring.js';
import { crypto, flows, registry, sdk, signers, storage } from '../../../packages/core/src/index.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const PASSWORD = 'existing-vault-password';
const WRONG_PASSWORD = 'wrong-vault-password';
const FIRST_MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const SECOND_MNEMONIC = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above';
const KDF_PARAMS = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 1,
    memory: 8192,
    parallelism: 1,
};

function memorySlot(initial = null) {
    let value = initial;
    return {
        load: async () => value,
        save: async (next) => { value = next instanceof Uint8Array ? new Uint8Array(next) : next; },
        clear: async () => { value = null; },
    };
}

async function harness() {
    const storageBackend = new storage.InMemoryBackend();
    const metaBackend = memorySlot({ kdfParams: KDF_PARAMS });
    const sessionBackend = memorySlot();
    const chainRegistry = registry.defaultRegistry();
    const sdkRegistry = new sdk.SDKRegistry({
        chainRegistry,
        sdkFactory: ({ network }) => ({
            wallet: {
                deriveAddress: (publicKeyHex, opts) => (
                    sdk.mockDeriveAddress(network, opts?.type, publicKeyHex)
                ),
            },
        }),
    });
    const chainId = registry.DEFAULT_ONBOARDING_CHAIN_IDS[0];
    const key = crypto.deriveMasterKey(PASSWORD, KDF_PARAMS);
    const vault = new storage.Vault({ backend: storageBackend, masterKey: key });
    await vault.open();
    const first = await flows.importMnemonic({
        password: PASSWORD,
        mnemonic: FIRST_MNEMONIC,
        vault,
        chainRegistry,
        sdkRegistry,
        activeChainIds: [chainId],
        kdfParams: KDF_PARAMS,
        masterKey: key,
        name: 'First Wallet',
    });
    key.fill(0);
    const signerPool = new signers.SignerPool();
    const vaultKeyring = createVaultKeyring({ metaBackend, sessionBackend });
    const host = createBackgroundHost({
        vault,
        chainRegistry,
        sdkRegistry,
        signerPool,
        vaultKeyring,
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return {
        first,
        host,
        vault,
        signerPool,
        storageBackend,
        metaBackend,
        sessionBackend,
        chainRegistry,
        sdkRegistry,
        chainId,
    };
}

describe('wallet.verifyVaultPassword', () => {
    it('refuses a wrong password and leaves the wallet list as it was', async () => {
        const env = await harness();
        const before = await env.vault.wallets.list();

        const refused = await env.host.handle({
            type: 'wallet.verifyVaultPassword', request: { password: WRONG_PASSWORD },
        });
        expect(refused).toMatchObject({ ok: false, error: { name: 'InvalidPasswordError' } });
        const blank = await env.host.handle({ type: 'wallet.verifyVaultPassword', request: { password: '' } });
        expect(blank.ok).toBe(false);

        const accepted = await env.host.handle({
            type: 'wallet.verifyVaultPassword', request: { password: PASSWORD },
        });
        expect(accepted).toMatchObject({ ok: true, result: { ok: true } });

        // Neither answer writes a wallet or unlocks a signer.
        expect(await env.vault.wallets.list()).toEqual(before);
        expect(env.signerPool.size()).toBe(0);
        env.vault.close();
    });
});

describe('wallet.add.import vault password', () => {
    it('rejects a wrong password before writing a wallet record', async () => {
        const env = await harness();
        const before = await env.vault.wallets.list();

        const response = await env.host.handle({
            type: 'wallet.add.import',
            request: {
                password: WRONG_PASSWORD,
                mnemonic: SECOND_MNEMONIC,
                name: 'Second Wallet',
                activeChainIds: [env.chainId],
            },
        });

        expect(response).toMatchObject({ ok: false, error: { name: 'InvalidPasswordError' } });
        expect(await env.vault.wallets.list()).toEqual(before);
        expect(env.signerPool.size()).toBe(0);
        env.vault.close();
    });

    it('seals an added wallet with the vault password so every signer pools after re-unlock', async () => {
        const env = await harness();
        const response = await env.host.handle({
            type: 'wallet.add.import',
            request: {
                password: PASSWORD,
                mnemonic: SECOND_MNEMONIC,
                name: 'Second Wallet',
                activeChainIds: [env.chainId],
            },
        });
        expect(response.ok, JSON.stringify(response.error || {})).toBe(true);
        const secondId = response.result.wallet.id;
        expect(env.signerPool.has(secondId)).toBe(true);

        env.signerPool.lockAll();
        env.vault.close();
        const repopulated = new signers.SignerPool();
        await handleWalletUnlock({ password: PASSWORD }, {
            storageBackend: env.storageBackend,
            sessionBackend: env.sessionBackend,
            metaBackend: env.metaBackend,
            signerPool: repopulated,
            chainRegistry: env.chainRegistry,
            sdkRegistry: env.sdkRegistry,
        });

        expect(repopulated.has(env.first.wallet.id)).toBe(true);
        expect(repopulated.has(secondId)).toBe(true);
        expect(repopulated.size()).toBe(2);
        repopulated.lockAll();
    });
});
