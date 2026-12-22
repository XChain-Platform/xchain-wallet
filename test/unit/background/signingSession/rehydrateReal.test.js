// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../../helpers/argon2idTimeout.js';
import {
    encodeSigningKeySession,
    rehydrateSignerPoolFromSession,
    saveSigningKeySession,
} from '../../../../packages/extension/src/background/signingSecretSession.js';
import { encryptWalletSeed } from '../../../../packages/core/src/crypto/walletBlob.js';
import { deriveMasterKey } from '../../../../packages/core/src/crypto/kdf.js';
import { createWallet } from '../../../../packages/core/src/schemas/wallet.js';
import { SignerPool } from '../../../../packages/core/src/signers/SignerPool.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const PASSWORD = 'worker-restart-password';
const MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const VAULT_KDF = {
    algorithm: 'argon2id', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 1, memory: 8192, parallelism: 1,
};
const WALLET_KDF = { ...VAULT_KDF, salt: 'AQEBAQEBAQEBAQEBAQEBAQ==' };

function memoryBackend() {
    let value = null;
    return {
        load: async () => value instanceof Uint8Array ? new Uint8Array(value) : value,
        save: async (next) => { value = next instanceof Uint8Array ? new Uint8Array(next) : next; },
        clear: async () => { value = null; },
    };
}

async function walletRecord() {
    const sealed = await encryptWalletSeed({
        password: PASSWORD,
        seed: new TextEncoder().encode(MNEMONIC),
        kdfParams: WALLET_KDF,
    });
    return {
        ...createWallet({
            name: 'Independent KDF wallet', origin: 'created', format: 'bip39',
            passphraseEnabled: false, encryptedSeed: sealed.encryptedSeed, kdfParams: sealed.kdfParams,
        }),
        id: 'wallet-independent',
    };
}

async function restoreWithKey(key) {
    const wallet = await walletRecord();
    const signingBackend = memoryBackend();
    const sessionBackend = memoryBackend();
    await sessionBackend.save(deriveMasterKey(PASSWORD, VAULT_KDF));
    await saveSigningKeySession(signingBackend, encodeSigningKeySession(
        [wallet],
        { get: () => ({ getMasterKey: () => new Uint8Array(key) }) },
        VAULT_KDF,
    ));
    const pool = new SignerPool();
    const summary = await rehydrateSignerPoolFromSession({
        pool,
        vault: { wallets: { list: async () => [wallet] } },
        chainRegistry: {},
        sdkRegistry: {},
        sessionBackend,
        metaBackend: { load: async () => ({ kdfParams: VAULT_KDF }) },
        signingBackend,
    });
    return { pool, signingBackend, summary };
}

describe('worker restart restores an independent-KDF signer from the real key session', () => {
    it('opens the real encrypted wallet without retaining its password', async () => {
        const walletKey = deriveMasterKey(PASSWORD, WALLET_KDF);
        const { pool, signingBackend, summary } = await restoreWithKey(walletKey);
        expect(summary.pooled).toEqual(['wallet-independent']);
        expect(pool.get('wallet-independent').getMasterKey()).toEqual(walletKey);
        const slot = new TextDecoder().decode(await signingBackend.load());
        expect(slot).not.toContain(PASSWORD);
        pool.lockAll();
        walletKey.fill(0);
    });

    it('refuses a corrupted cached key instead of creating a signer', async () => {
        const wrongKey = new Uint8Array(32).fill(7);
        const { pool, summary } = await restoreWithKey(wrongKey);
        expect(summary.pooled).toEqual([]);
        expect(summary.skipped).toEqual(['wallet-independent']);
        expect(pool.get('wallet-independent')).toBeNull();
        wrongKey.fill(0);
    });
});
