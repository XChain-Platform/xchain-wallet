// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// §15.6 / §19.5.2: `publishLabelsNow` derives the seed that produces the
// commitment key OUTSIDE the signer, so it has to read the stored BIP39
// passphrase itself instead of trusting a caller-supplied one. Since the
// unlock screen stopped collecting a passphrase, a wallet that still
// derived from the caller's (now always-empty) string would silently
// compute the WRONG commitment key and publish labels under the wrong
// on-chain identity - no error, no crash, just a payload nobody's restore
// will ever find.
//
// These cases build a REAL wallet through `persistHdWallet` (the seam that
// captures and seals the passphrase at setup) against a real Vault, then
// call `publishLabelsNow` and check the discovery name it actually
// published under against one independently derived from the mnemonic +
// the stored passphrase. `submitAction` is mocked: what's under test is
// the seed/commitment-key derivation, not chain submission.

import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../helpers/argon2idTimeout.js';
import {
    publishLabelsNow,
    submitLabelsPublication,
    prepareLabelsPublication,
} from '../../../packages/core/src/flows/labelSync.js';
import { persistHdWallet } from '../../../packages/core/src/flows/_persistHdWallet.js';
import { generateBip39Mnemonic } from '../../../packages/core/src/crypto/mnemonic.js';
import {
    computeLabelSyncCommitmentKey,
    computeLabelSyncDiscoveryName,
} from '../../../packages/core/src/crypto/labelSync.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { createAddress } from '../../../packages/core/src/schemas/address.js';
import { deriveMasterKeyAsync } from '../../../packages/core/src/crypto/kdf.js';

vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({
    submitAction: vi.fn(async () => ({ txid: 'txid-1' })),
}));
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';

// Captures set by the wrapped decryptWalletPassphrase below, read back
// after a publishLabelsNow call to check the zeroing guarantee.
const captured = vi.hoisted(() => ({ masterKey: null, passphraseBytes: null }));

vi.mock('../../../packages/core/src/crypto/walletBlob.js', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        decryptWalletPassphrase: vi.fn(async (args) => {
            // A reference to the caller's copy, so the test can tell if
            // publishLabelsNow zeroed it after use.
            captured.masterKey = args.masterKey;
            const bytes = await actual.decryptWalletPassphrase(args);
            captured.passphraseBytes = bytes;
            return bytes;
        }),
    };
});

// Every case pays a real Argon2id derivation (wallet create + publish's
// own decrypt), at a deliberately low test cost, not the production floor.
vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const PASSWORD = 'correct-horse-battery-staple';
const CHAIN_ID = 'btc-regtest';

// Below the production floor on purpose: what is under test is the
// passphrase-source wiring, not Argon2id's cost.
const LOW_COST_KDF_PARAMS = {
    algorithm: 'argon2id',
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 2,
    memory: 8192,
    parallelism: 1,
};

// A fixed source address for the FILE tx. Address SELECTION is not this
// row's concern (it comes straight off the vault's Address records,
// unaffected by the seed-derivation bug), so `pickFromAddress` overrides
// `defaultPickFromAddress` entirely and no Address/Account records are
// ever written to the vault.
const FROM_ADDRESS = {
    id: 'addr-1',
    address: 'bcrt1qexample',
    publicKey: '02'.padEnd(66, 'ab'),
    derivationPath: "m/84'/1'/0'/0/0",
};

async function openVault() {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    return vault;
}

async function makeWallet(vault, { passphraseEnabled, bip39Passphrase = '', format = 'bip39' } = {}) {
    const mnemonic = generateBip39Mnemonic(128);
    const { wallet } = await persistHdWallet({
        mnemonic,
        format,
        origin: 'created',
        passphraseEnabled,
        bip39Passphrase,
        password: PASSWORD,
        name: 'Test Wallet',
        accountName: 'Main',
        kdfParams: LOW_COST_KDF_PARAMS,
        vault,
        chainRegistry: {},
        sdkRegistry: {},
        // Empty on purpose: address derivation across real chains is not
        // part of this seam (pickFromAddress overrides selection below).
        activeChainIds: [],
    });
    return { wallet, mnemonic };
}

async function clearStoredPassphrase(vault, wallet) {
    const awaitingCapture = { ...wallet, encryptedPassphrase: null };
    await vault.wallets.put(awaitingCapture);
    return awaitingCapture;
}

function discoveryNameForSeed(seed) {
    const key = computeLabelSyncCommitmentKey(seed);
    try {
        return computeLabelSyncDiscoveryName(key);
    } finally {
        key.fill(0);
    }
}

async function discoveryNameForPassphrase(mnemonic, passphrase) {
    const { bip39MnemonicToSeed } = await import('../../../packages/core/src/crypto/mnemonic.js');
    const seed = await bip39MnemonicToSeed(mnemonic, passphrase);
    try {
        return discoveryNameForSeed(seed);
    } finally {
        seed.fill(0);
    }
}

function publish(vault, walletId, overrides = {}) {
    return publishLabelsNow({
        vault,
        walletId,
        password: PASSWORD,
        chainId: CHAIN_ID,
        chainRegistry: { get: () => ({ coin: 'bitcoin', networkKind: 'regtest' }) },
        sdkRegistry: {},
        pickFromAddress: async () => FROM_ADDRESS,
        ...overrides,
    });
}

beforeEach(() => {
    vi.mocked(submitAction).mockClear();
    vi.mocked(submitAction).mockResolvedValue({ txid: 'txid-1' });
    captured.masterKey = null;
    captured.passphraseBytes = null;
});

describe('publishLabelsNow: stored passphrase (§15.6) drives the commitment key', () => {
    it('refuses an awaiting-capture wallet before deriving or submitting', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: 'the fifth element',
        });
        await clearStoredPassphrase(vault, wallet);

        await expect(publish(vault, wallet.id)).rejects.toMatchObject({ code: 'PASSPHRASE_REQUIRED' });
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('refuses an awaiting-capture wallet on the unlocked-session path too', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: 'the fifth element',
        });
        await clearStoredPassphrase(vault, wallet);
        const masterKey = await deriveMasterKeyAsync(PASSWORD, wallet.kdfParams);

        await expect(publish(vault, wallet.id, { password: undefined, masterKey }))
            .rejects.toMatchObject({ code: 'PASSPHRASE_REQUIRED' });
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('uses a supplied passphrase when an awaiting-capture wallet receives one', async () => {
        const vault = await openVault();
        const typedPassphrase = 'the fifth element';
        const { wallet, mnemonic } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: typedPassphrase,
        });
        await clearStoredPassphrase(vault, wallet);

        const result = await publish(vault, wallet.id, { bip39Passphrase: typedPassphrase });

        expect(result.discoveryName).toBe(await discoveryNameForPassphrase(mnemonic, typedPassphrase));
    });

    it('publishes a FreeWallet BIP39 wallet under its own seed, not the standard one', async () => {
        const vault = await openVault();
        const { wallet, mnemonic } = await makeWallet(vault, { passphraseEnabled: false, format: 'freewallet-bip39' });

        const { discoveryName } = await publish(vault, wallet.id);

        const { bip39MnemonicToEntropy } = await import('../../../packages/core/src/crypto/mnemonic.js');
        expect(discoveryName).toBe(discoveryNameForSeed(bip39MnemonicToEntropy(mnemonic)));
        expect(discoveryName).not.toBe(await discoveryNameForPassphrase(mnemonic, ''));
    });

    it('refuses a passphrase on a legacy wallet before decrypting its seed', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, { passphraseEnabled: false });
        const originalGet = vault.wallets.get.bind(vault.wallets);
        vault.wallets.get = vi.fn(async (id) => ({ ...(await originalGet(id)), format: 'counterwallet-legacy' }));

        await expect(publish(vault, wallet.id, { bip39Passphrase: 'not supported' }))
            .rejects.toThrow('counterwallet-legacy wallets do not support a BIP39 passphrase');
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('refuses an unknown wallet format instead of deriving a BIP39 seed', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, { passphraseEnabled: false });
        const originalGet = vault.wallets.get.bind(vault.wallets);
        vault.wallets.get = vi.fn(async (id) => ({ ...(await originalGet(id)), format: 'future-format' }));

        await expect(publish(vault, wallet.id)).rejects.toThrow('unsupported wallet format "future-format"');
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('AT7.1: publishes under the address the wallet itself derives, not the passphrase-less one', async () => {
        const vault = await openVault();
        const storedPassphrase = 'the fifth element';
        const { wallet, mnemonic } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: storedPassphrase,
        });
        expect(wallet.encryptedPassphrase).toEqual(expect.any(String));

        // Real caller shape post-migration: no bip39Passphrase collected.
        const result = await publish(vault, wallet.id);

        const correctName = await discoveryNameForPassphrase(mnemonic, storedPassphrase);
        const wrongName = await discoveryNameForPassphrase(mnemonic, '');

        expect(result.discoveryName).toBe(correctName);
        expect(result.discoveryName).not.toBe(wrongName);
    });

    it('AT7.2: a caller-supplied bip39Passphrase that differs from the stored one changes nothing', async () => {
        const vault = await openVault();
        const storedPassphrase = 'the fifth element';
        const { wallet, mnemonic } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: storedPassphrase,
        });

        const result = await publish(vault, wallet.id, {
            bip39Passphrase: 'a stale or attacker-supplied value',
        });

        const correctName = await discoveryNameForPassphrase(mnemonic, storedPassphrase);
        expect(result.discoveryName).toBe(correctName);
    });

    it('AT7.3: a no-passphrase wallet is unaffected', async () => {
        const vault = await openVault();
        const { wallet, mnemonic } = await makeWallet(vault, { passphraseEnabled: false });
        expect(wallet.encryptedPassphrase).toBeNull();

        const result = await publish(vault, wallet.id);

        const expectedName = await discoveryNameForPassphrase(mnemonic, '');
        expect(result.discoveryName).toBe(expectedName);
        // No stored passphrase exists, so the decrypt-passphrase path must
        // never even run.
        expect(captured.passphraseBytes).toBeNull();
    });

    it('zeroes both the retained master key and the decrypted passphrase bytes', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: 'the fifth element',
        });

        await publish(vault, wallet.id);

        expect(captured.masterKey).not.toBeNull();
        expect(captured.passphraseBytes).not.toBeNull();
        expect(captured.masterKey.every((b) => b === 0)).toBe(true);
        expect(captured.passphraseBytes.every((b) => b === 0)).toBe(true);
    });

    it('never asks submitAction to sign with the caller-supplied passphrase override result', async () => {
        // Regression guard: the commitment key must come from the stored
        // value even though submitAction (the signer path, a separate
        // seam) still receives whatever bip39Passphrase the caller passed.
        const vault = await openVault();
        const storedPassphrase = 'the fifth element';
        const { wallet, mnemonic } = await makeWallet(vault, {
            passphraseEnabled: true,
            bip39Passphrase: storedPassphrase,
        });

        await publish(vault, wallet.id, { bip39Passphrase: 'typed-but-ignored' });

        const correctName = await discoveryNameForPassphrase(mnemonic, storedPassphrase);
        const call = vi.mocked(submitAction).mock.calls[0][0];
        expect(call.actionData.params.NAME).toBe(correctName);
    });
});

// Operator preference 2026-11-14: an unlocked session (the host's pooled
// SoftwareSigner) publishes without the password. Its master key opens the
// seed for the commitment key, and the signer signs.
describe('publishLabelsNow with the unlocked session', () => {
    it('publishes under the right name with the session master key and signer, no password', async () => {
        const vault = await openVault();
        const { wallet, mnemonic } = await makeWallet(vault, { passphraseEnabled: false });
        const masterKey = await deriveMasterKeyAsync(PASSWORD, wallet.kdfParams);
        const signer = { kind: 'software', id: 'pooled' };

        const result = await publish(vault, wallet.id, { password: undefined, masterKey, signer });

        expect(result.discoveryName).toBe(await discoveryNameForPassphrase(mnemonic, ''));
        const call = vi.mocked(submitAction).mock.calls[0][0];
        expect(call.signer).toBe(signer);
        expect(call.password).toBeUndefined();
        // The key is the pooled signer's own buffer: the flow copies it.
        expect(masterKey.some((b) => b !== 0)).toBe(true);
    });

    it('still needs the password when the session has no master key', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, { passphraseEnabled: false });
        await expect(publish(vault, wallet.id, { password: undefined })).rejects.toThrow('password is required');
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('refuses a master key that does not open this wallet', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, { passphraseEnabled: false });
        await expect(publish(vault, wallet.id, { password: undefined, masterKey: new Uint8Array(32).fill(9) })).rejects.toThrow();
        expect(submitAction).not.toHaveBeenCalled();
    });
});

describe('submitLabelsPublication confirmation envelope', () => {
    it('submits the prepared FILE data with the exact Taproot PSBT that was approved', async () => {
        const prebuiltPsbt = {
            psbtHex: 'commit-psbt',
            encoding: 'TAPROOT',
            actionString: 'FILE|0|labels',
            revealPsbt: { psbtHex: 'reveal-psbt' },
            envelope: { kind: 'taproot' },
        };
        const preparation = {
            chainId: CHAIN_ID,
            from: FROM_ADDRESS,
            actionData: {
                action: 'FILE',
                params: {
                    VERSION: '0',
                    NAME: 'labels',
                    TYPE: 'application/octet-stream',
                    TITLE: 'wallet-labels',
                    MEMO: '',
                },
            },
            encoderOpts: {
                rawData: 'aabbccdd',
                sourceAddress: FROM_ADDRESS.address,
                change: FROM_ADDRESS.address,
            },
            discoveryName: 'labels',
            sizeBytes: 4,
        };

        await submitLabelsPublication({
            vault: {},
            walletId: 'wallet-1',
            password: PASSWORD,
            chainRegistry: {},
            sdkRegistry: {},
            preparation,
            prebuiltPsbt,
        });

        expect(submitAction).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN_ID,
            actionData: preparation.actionData,
            encoderOpts: expect.objectContaining({
                rawData: preparation.encoderOpts.rawData,
                sourceAddress: FROM_ADDRESS.address,
                change: FROM_ADDRESS.address,
            }),
            prebuiltPsbt,
        }));
    });
});

// The confirm modal tells the user a transiently failed publish is queued, so the
// lane must hand submitAction both durable halves: the PendingTx record that boot
// recovery rebuilds from, and the host queue hook.
describe('label publication keeps signed bytes durable on a transient broadcast failure', () => {
    const preparation = {
        chainId: CHAIN_ID,
        from: FROM_ADDRESS,
        actionData: { action: 'FILE', params: { VERSION: '0', NAME: 'labels' } },
        encoderOpts: { rawData: 'aabbccdd' },
        discoveryName: 'labels',
        sizeBytes: 4,
    };
    const base = {
        vault: {}, walletId: 'wallet-1', password: PASSWORD, chainRegistry: {}, sdkRegistry: {}, preparation,
    };

    it('submitLabelsPublication forwards the queue hook and a PendingTx record', async () => {
        vi.mocked(submitAction).mockResolvedValue({ txid: 'txid-1', pendingTxId: 'p-1' });
        const onBroadcastFailure = vi.fn();

        const r = await submitLabelsPublication({ ...base, onBroadcastFailure });

        const call = vi.mocked(submitAction).mock.calls[0][0];
        expect(call.onBroadcastFailure).toBe(onBroadcastFailure);
        expect(call.pendingTxMeta).toEqual({
            fromAddress: FROM_ADDRESS.address,
            toAddress: null,
            actionSummary: 'Publish wallet labels (4 bytes)',
        });
        expect(r.pendingTxId).toBe('p-1');
    });

    it('submitLabelsPublication skips the PendingTx record only when told to', async () => {
        await submitLabelsPublication({ ...base, trackPendingTx: false });
        expect(vi.mocked(submitAction).mock.calls[0][0].pendingTxMeta).toBeUndefined();
    });

    it('publishLabelsNow forwards the queue hook on the one-shot path', async () => {
        const vault = await openVault();
        const { wallet } = await makeWallet(vault, { passphraseEnabled: false });
        const onBroadcastFailure = vi.fn();

        await publish(vault, wallet.id, { onBroadcastFailure });

        const call = vi.mocked(submitAction).mock.calls[0][0];
        expect(call.onBroadcastFailure).toBe(onBroadcastFailure);
        expect(call.pendingTxMeta?.fromAddress).toBe(FROM_ADDRESS.address);
    });
});

// "Publish labels" was funding from the HIGHEST-index HD receive
// address on the chain, never the wallet's active address, so a wallet that
// had moved on from address #0 (the one Send/Home actually operate on) got
// "no spendable UTXOs found" from an unfunded scratch address instead. These
// cases build two real HD addresses on one chain and check which one
// `prepareLabelsPublication` resolves as `from`, with no `pickFromAddress`
// override, so the default source-selection path itself is under test.
describe('prepareLabelsPublication: default source address', () => {
    const chainRegistry = { get: () => ({ coin: 'bitcoin', networkKind: 'regtest' }) };

    async function makeWalletWithTwoAddresses(vault) {
        const mnemonic = generateBip39Mnemonic(128);
        const { wallet, account } = await persistHdWallet({
            mnemonic,
            format: 'bip39',
            origin: 'created',
            passphraseEnabled: false,
            password: PASSWORD,
            name: 'Test Wallet',
            accountName: 'Main',
            kdfParams: LOW_COST_KDF_PARAMS,
            vault,
            chainRegistry: {},
            sdkRegistry: {},
            // No auto-derived addresses; the two HD addresses below are the
            // whole point of the case.
            activeChainIds: [],
        });
        const addr0 = createAddress({
            accountId: account.id,
            chain: 'bitcoin',
            network: 'regtest',
            source: 'hd',
            addressType: 'p2wpkh',
            derivationPath: "m/84'/1'/0'/0/0",
            address: 'bcrt1qxc3059addrzero',
            publicKey: 'pub_0_0_0',
        });
        const addr1 = createAddress({
            accountId: account.id,
            chain: 'bitcoin',
            network: 'regtest',
            source: 'hd',
            addressType: 'p2wpkh',
            derivationPath: "m/84'/1'/0'/0/1",
            address: 'bcrt1qxc3059addrone',
            publicKey: 'pub_0_0_1',
        });
        await vault.addresses.put(addr0);
        await vault.addresses.put(addr1);
        return { wallet, addr0, addr1 };
    }

    it('picks index 0 when it is the chain\'s active address, over the newer index-1 address', async () => {
        const vault = await openVault();
        const { wallet, addr0 } = await makeWalletWithTwoAddresses(vault);

        const prep = await prepareLabelsPublication({
            vault,
            walletId: wallet.id,
            password: PASSWORD,
            chainId: CHAIN_ID,
            chainRegistry,
            activeEntry: { id: addr0.id },
        });

        expect(prep.from.id).toBe(addr0.id);
        // The FILE tx's change must return to the same address it spent
        // from (labelSync.js ~419-420), never the newest-HD address it
        // would have picked without an active entry.
        expect(prep.encoderOpts.sourceAddress).toBe(addr0.address);
        expect(prep.encoderOpts.change).toBe(addr0.address);
    });

    it('falls back to the newest HD external address when no active address resolves', async () => {
        const vault = await openVault();
        const { wallet, addr1 } = await makeWalletWithTwoAddresses(vault);

        const prep = await prepareLabelsPublication({
            vault,
            walletId: wallet.id,
            password: PASSWORD,
            chainId: CHAIN_ID,
            chainRegistry,
        });

        expect(prep.from.id).toBe(addr1.id);
        expect(prep.encoderOpts.sourceAddress).toBe(addr1.address);
    });

    it('does not fund a publication from a dispenser address', async () => {
        const vault = await openVault();
        const { wallet, addr0, addr1 } = await makeWalletWithTwoAddresses(vault);
        await vault.addresses.put({ ...addr1, role: 'dispenser' });

        const prep = await prepareLabelsPublication({
            vault,
            walletId: wallet.id,
            password: PASSWORD,
            chainId: CHAIN_ID,
            chainRegistry,
        });

        expect(prep.from.id).toBe(addr0.id);
        expect(prep.encoderOpts.sourceAddress).toBe(addr0.address);
    });
});
