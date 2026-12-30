// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { encodeWif } from '../../../packages/core/src/crypto/wif.js';
import { deriveMasterKeyAsync, encrypt, bytesToBase64 } from '../../../packages/core/src/crypto/index.js';
import { buildMessageParams } from '../../../packages/core/src/flows/messageAction.js';
import { getMessagingInboxSweep } from '../../../packages/core/src/flows/messagingInbox.js';

const { XChainSDK } = createRequire(import.meta.url)('xchain-sdk');
const chains = defaultRegistry();
const pairs = ['mainnet', 'testnet'].flatMap((kind) => (
    ['bitcoin', 'litecoin', 'dogecoin'].flatMap((home) => (
        ['bitcoin', 'litecoin', 'dogecoin'].map((carrier) => ({
            home: `${home}-${kind}`, carrier: `${carrier}-${kind}`,
        }))
    ))
));

function setup() {
    const registry = new SDKRegistry({
        chainRegistry: chains, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null,
    });
    for (const descriptor of chains.supportedChains()) {
        registry.get(descriptor.id).explorer = {
            getMessages: vi.fn(async () => []),
            getPublicKey: vi.fn(async () => null),
        };
    }
    return registry;
}

function key(registry, chainId, byte, compressed = true) {
    const wif = encodeWif(new Uint8Array(32).fill(byte), chains.get(chainId).wifVersionByte, compressed);
    const sdk = registry.get(chainId);
    const publicKey = sdk.wallet.importWIF(wif).publicKeyHex;
    return { wif, publicKey, address: sdk.wallet.deriveAddress(publicKey, { type: 'p2pkh' }), chainId };
}

function inboxDeps(registry, owner, scanChainId) {
    const anchor = key(registry, scanChainId, 19);
    const records = Object.fromEntries([owner, anchor].map((entry, index) => {
        const descriptor = chains.get(entry.chainId);
        const id = index ? 'anchor' : 'owner';
        return [id, {
            id, source: 'imported-wif', signerId: 'wallet', address: entry.address,
            chain: descriptor.coin, network: descriptor.networkKind,
        }];
    }));
    const wallet = { id: 'wallet', format: 'wif-only', importedKeys: [{ addressId: 'owner' }, { addressId: 'anchor' }] };
    return {
        vault: { addresses: { get: async (id) => records[id] }, wallets: { get: async () => wallet } },
        walletId: 'wallet', chainRegistry: chains, sdkRegistry: registry,
        signer: { id: 'wallet', exportWifForAddressId: (id) => id === 'owner' ? owner.wif : anchor.wif },
        addressIds: ['owner', 'anchor'],
    };
}

describe.each([1, 2])('real SDK carrier messages, method %i', (method) => {
    it.each(pairs)('$home via $carrier sends and opens received and sent rows', async ({ home, carrier }) => {
        const registry = setup();
        const recipient = key(registry, home, 7);
        const sender = key(registry, carrier, 8);
        const stranger = key(registry, home, 9);
        registry.get(home).explorer.getPublicKey.mockResolvedValue({ pubkey: recipient.publicKey });
        registry.get(carrier).explorer.getPublicKey.mockImplementation(async (address) => (
            address === sender.address ? { pubkey: sender.publicKey } : null
        ));
        if (home === carrier) {
            registry.get(home).explorer.getPublicKey.mockImplementation(async (address) => ({
                pubkey: address === sender.address ? sender.publicKey : recipient.publicKey,
            }));
        }
        const { params } = await buildMessageParams({
            chainRegistry: chains, sdkRegistry: registry, chainId: home, broadcastChainId: carrier,
            from: { addressId: 'sender', address: sender.address, publicKey: sender.publicKey },
            signer: { exportWifForPath() {}, exportWifForAddressId: async () => sender.wif },
            destination: recipient.address, message: 'made-up carrier message', method,
        });
        const row = {
            source: sender.address, destination: recipient.address,
            encrypted_message: params.ENCRYPTED_MESSAGE, encryption_method: 1, tx_hash: 'carrier-message',
        };
        registry.get(carrier).explorer.getMessages.mockImplementation(async (address) => (
            [sender.address, recipient.address, stranger.address].includes(address) ? [row] : []
        ));
        const received = await getMessagingInboxSweep(inboxDeps(registry, recipient, carrier));
        expect(received.errors).toEqual([]);
        expect(received.messages).toHaveLength(1);
        expect(received.messages[0]).toMatchObject({ text: 'made-up carrier message', method });
        if (method === 2) {
            const sent = await getMessagingInboxSweep(inboxDeps(registry, sender, carrier));
            expect(sent.messages[0]).toMatchObject({ text: 'made-up carrier message', method });
        }
        const closed = await getMessagingInboxSweep(inboxDeps(registry, stranger, carrier));
        expect(closed.messages[0].text).toBeNull();
    });
});

describe('carrier failures', () => {
    it.each([1, 2])('opens an uncompressed cross-chain key with method %i', async (method) => {
        const registry = setup();
        const owner = key(registry, 'bitcoin-mainnet', 7, false);
        const sender = key(registry, 'dogecoin-mainnet', 8, false);
        const sdk = registry.get(sender.chainId);
        const ciphertext = method === 1
            ? sdk.messaging.eciesEncrypt('uncompressed', owner.publicKey).ciphertext
            : sdk.messaging.sessionEncrypt('uncompressed', sdk.messaging.deriveSharedSecret(sender.wif, owner.publicKey).sharedSecret).ciphertext;
        sdk.explorer.getPublicKey.mockResolvedValue({ pubkey: sender.publicKey });
        sdk.explorer.getMessages.mockImplementation(async (address) => address === owner.address ? [{
            source: sender.address, destination: owner.address, encrypted_message: ciphertext,
        }] : []);
        const result = await getMessagingInboxSweep(inboxDeps(registry, owner, sender.chainId));
        expect(result.messages[0]).toMatchObject({ text: 'uncompressed', method });
    });

    it('leaves a substituted counterparty key closed across chains', async () => {
        const registry = setup();
        const sender = key(registry, 'dogecoin-mainnet', 8);
        const recipient = key(registry, 'bitcoin-mainnet', 7);
        const forger = key(registry, 'bitcoin-mainnet', 9);
        const sdk = registry.get(sender.chainId);
        const secret = sdk.messaging.deriveSharedSecret(sender.wif, forger.publicKey).sharedSecret;
        sdk.explorer.getMessages.mockResolvedValue([{
            source: sender.address, destination: recipient.address,
            encrypted_message: sdk.messaging.sessionEncrypt('closed', secret).ciphertext,
        }]);
        registry.get(recipient.chainId).explorer.getPublicKey.mockResolvedValue({ pubkey: forger.publicKey });
        const result = await getMessagingInboxSweep(inboxDeps(registry, sender, sender.chainId));
        expect(result.messages[0].text).toBeNull();
    });

    it('skips only a carrier whose WIF conversion fails', async () => {
        const registry = setup();
        const owner = key(registry, 'bitcoin-mainnet', 7);
        const deps = inboxDeps(registry, owner, 'dogecoin-mainnet');
        deps.signer.exportWifForAddressId = () => 'invalid-made-up-wif';
        registry.get(owner.chainId).explorer.getMessages.mockImplementation(async (address) => (
            address === owner.address ? [{ plaintext_message: 'home', tx_hash: 'home' }] : []
        ));
        const result = await getMessagingInboxSweep(deps);
        expect(result.errors).toEqual([]);
        expect(result.messages.map((row) => row.text)).toEqual(['home']);
        expect(registry.get('dogecoin-mainnet').explorer.getMessages.mock.calls
            .some(([address]) => address === owner.address)).toBe(false);
    });

    it('verifies passwords for cross-chain sending and reading', async () => {
        const registry = setup();
        const owner = key(registry, 'bitcoin-mainnet', 7);
        const deps = inboxDeps(registry, owner, 'dogecoin-mainnet');
        const wallet = await deps.vault.wallets.get();
        wallet.kdfParams = { algorithm: 'argon2id', salt: bytesToBase64(new Uint8Array(16).fill(3)), memory: 8, iterations: 1, parallelism: 1 };
        const masterKey = await deriveMasterKeyAsync('made-up-password', wallet.kdfParams);
        try {
            wallet.importedKeys[0].encryptedWif = bytesToBase64(await encrypt(masterKey, new TextEncoder().encode(owner.wif)));
        } finally { masterKey.fill(0); }
        const recipient = key(registry, 'dogecoin-mainnet', 8);
        const recipientSdk = registry.get(recipient.chainId);
        recipientSdk.explorer.getPublicKey.mockResolvedValue({ pubkey: recipient.publicKey });
        const send = {
            ...deps, signer: undefined, password: 'made-up-password',
            chainId: recipient.chainId, broadcastChainId: owner.chainId,
            from: { addressId: 'owner', address: owner.address, publicKey: owner.publicKey },
            destination: recipient.address, message: 'password send', method: 2,
        };
        const { params } = await buildMessageParams(send);
        const { sharedSecret } = recipientSdk.messaging.deriveSharedSecret(recipient.wif, owner.publicKey);
        expect(recipientSdk.messaging.sessionDecrypt(params.ENCRYPTED_MESSAGE, sharedSecret).plaintext).toBe('password send');
        await expect(buildMessageParams({ ...send, password: 'wrong-password' }))
            .rejects.toMatchObject({ name: 'WrongPasswordError' });
        await expect(getMessagingInboxSweep({ ...deps, signer: undefined, password: 'wrong-password' }))
            .rejects.toMatchObject({ name: 'WrongPasswordError' });
        expect(registry.get(owner.chainId).explorer.getMessages).not.toHaveBeenCalled();
        expect(registry.get('dogecoin-mainnet').explorer.getMessages).not.toHaveBeenCalled();
    });
});
