// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, expect, it, vi } from 'vitest';

const cryptoMocks = vi.hoisted(() => ({
    bip39MnemonicToSeed: vi.fn(),
    counterwalletMnemonicToSeedBytes: vi.fn(),
    derive: vi.fn(),
    hdKeyFromSeed: vi.fn(),
    isValidBip39Mnemonic: vi.fn(),
    validateCounterwalletMnemonic: vi.fn(),
    zeroDerivedKey: vi.fn(),
}));

vi.mock('../../../packages/core/src/crypto/index.js', () => ({
    ...cryptoMocks,
    COUNTERWALLET_DEFAULT_ADDRESS_TYPE: 'p2pkh',
}));

import { discoverUsedAddresses } from '../../../packages/core/src/flows/discoverUsedAddresses.js';
import { discoverWalletAddresses } from '../../../packages/core/src/flows/walletAddressDiscovery.js';

const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ACTIVE_INDICES = new Set([0, 19, 39, 61]);

function indexOfAddress(address) {
    return Number(address.split('/').at(-1));
}

function batchEntry(address) {
    const used = ACTIVE_INDICES.has(indexOfAddress(address));
    return {
        balances: { data: used ? [{ tick: 'TEST' }] : [], total: used ? 1 : 0 },
        address: {
            address,
            balances: { confirmed: '0', pending: '0', received: used ? '1' : '0' },
            utxos: { confirmed: 0, pending: 0 },
            tracker_available: true,
        },
        error: null,
    };
}

function seedHarness({ descriptors, sdkFor }) {
    const byId = new Map(descriptors.map((descriptor) => [descriptor.id, descriptor]));
    return {
        mnemonic: MNEMONIC,
        format: 'bip39',
        chainRegistry: {
            supportedChains: () => descriptors,
            get: (id) => byId.get(id),
            derivationPathFor: (id, type, account, change, index) => (
                `${id}/${type}/${account}/${change}/${index}`
            ),
        },
        sdkRegistry: { get: sdkFor },
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    cryptoMocks.isValidBip39Mnemonic.mockReturnValue(true);
    cryptoMocks.validateCounterwalletMnemonic.mockReturnValue({ ok: true });
    cryptoMocks.bip39MnemonicToSeed.mockImplementation(async () => new Uint8Array([1, 2, 3]));
    cryptoMocks.counterwalletMnemonicToSeedBytes.mockImplementation(() => new Uint8Array([1, 2, 3]));
    cryptoMocks.hdKeyFromSeed.mockReturnValue({ id: 'root' });
    cryptoMocks.derive.mockImplementation((_root, path) => ({ publicKeyHex: path }));
});

it('keeps the exact gap result while reducing 60 history probes to 3 batch requests', async () => {
    const descriptor = {
        id: 'bitcoin-mainnet',
        defaultAddressType: 'p2wpkh',
        addressTypes: ['p2wpkh'],
    };
    const batchRequests = [];
    const historyRequests = [];
    const sdk = {
        wallet: { deriveAddress: (publicKey) => publicKey },
        getBalancesBatch: vi.fn(async (addresses) => Object.fromEntries(addresses.map((address) => [
            address,
            {
                ...batchEntry(address),
                address: {
                    ...batchEntry(address).address,
                    tracker_available: false,
                    balances: { confirmed: null, pending: null, received: null },
                },
            },
        ]))),
        explorer: {
            async getHistory(address) {
                historyRequests.push(address);
                return ACTIVE_INDICES.has(indexOfAddress(address)) ? [{ action: 'SEND' }] : [];
            },
        },
    };
    const harness = seedHarness({ descriptors: [descriptor], sdkFor: () => sdk });
    const before = await discoverUsedAddresses(harness);
    const after = await discoverUsedAddresses({
        ...harness,
        isUsedBatchProbe: async (_sdk, addresses) => {
            batchRequests.push(addresses.slice());
            return addresses.map((address) => ACTIVE_INDICES.has(indexOfAddress(address)));
        },
    });
    const summary = (result) => ({
        scannedCount: result.perChain[0].scannedCount,
        usedIndices: result.perChain[0].addresses
            .filter((address) => address.used)
            .map((address) => address.index),
        paths: result.perChain[0].addresses
            .filter((address) => address.used)
            .map((address) => address.path),
    });

    expect(summary(after)).toEqual(summary(before));
    expect(summary(after)).toMatchObject({ scannedCount: 60, usedIndices: [0, 19, 39] });
    expect(summary(after).usedIndices).not.toContain(61);
    expect(historyRequests).toHaveLength(60);
    expect(sdk.getBalancesBatch).not.toHaveBeenCalled();
    expect(batchRequests).toHaveLength(3);
    expect(batchRequests.map((addresses) => addresses.length)).toEqual([20, 20, 20]);
});

it('runs independent seed chain and address type scans with a bound of two', async () => {
    const descriptors = ['alpha', 'beta'].map((id) => ({
        id,
        defaultAddressType: 'type-a',
        addressTypes: ['type-a', 'type-b', 'type-c'],
    }));
    const sdks = new Map(descriptors.map((descriptor) => [descriptor.id, {
        wallet: { deriveAddress: (publicKey) => publicKey },
    }]));
    let active = 0;
    let maximum = 0;
    const result = await discoverUsedAddresses({
        ...seedHarness({ descriptors, sdkFor: (id) => sdks.get(id) }),
        addressTypes: 'all',
        gapLimit: 1,
        isUsedProbe: async () => {
            active += 1;
            maximum = Math.max(maximum, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active -= 1;
            return { used: false };
        },
    });

    expect(maximum).toBe(2);
    expect(result.perChain.map(({ chainId, addressType }) => [chainId, addressType])).toEqual([
        ['alpha', 'type-a'],
        ['alpha', 'type-b'],
        ['alpha', 'type-c'],
        ['beta', 'type-a'],
        ['beta', 'type-b'],
        ['beta', 'type-c'],
    ]);
});

it('bounds restored wallet chain and address type scans while retaining chain order', async () => {
    const descriptors = [
        { id: 'bitcoin-mainnet', coin: 'bitcoin', networkKind: 'mainnet' },
        { id: 'litecoin-mainnet', coin: 'litecoin', networkKind: 'mainnet' },
    ].map((descriptor) => ({
        ...descriptor,
        addressTypes: ['p2pkh', 'p2wpkh'],
    }));
    const byId = new Map(descriptors.map((descriptor) => [descriptor.id, descriptor]));
    const idByCoin = new Map(descriptors.map((descriptor) => [descriptor.coin, descriptor.id]));
    const account = { id: 'account-1', walletId: 'wallet-1', index: 0 };
    const held = descriptors.flatMap((descriptor) => descriptor.addressTypes.map((addressType) => ({
        id: `${descriptor.id}-${addressType}`,
        accountId: account.id,
        chain: descriptor.coin,
        network: descriptor.networkKind,
        source: 'hd',
        addressType,
        derivationPath: `m/44'/0'/0'/0/0`,
        address: `${descriptor.id}/${addressType}/held`,
        label: `${descriptor.coin} address`,
    })));
    const vault = {
        wallets: { get: async () => ({ id: 'wallet-1', format: 'bip39', origin: 'imported' }) },
        accounts: { findBy: async () => [account] },
        addresses: { list: async () => held, put: vi.fn() },
    };
    let active = 0;
    let maximum = 0;
    const requests = [];
    const sdks = new Map(descriptors.map((descriptor) => [descriptor.id, {
        async getBalancesBatch(addresses) {
            active += 1;
            maximum = Math.max(maximum, active);
            requests.push(addresses.slice());
            await new Promise((resolve) => setTimeout(resolve, 5));
            active -= 1;
            return Object.fromEntries(addresses.map((address) => [address, {
                ...batchEntry(address),
                balances: { data: [], total: 0 },
                address: {
                    address,
                    balances: { confirmed: '0', pending: '0', received: '0' },
                    utxos: { confirmed: 0, pending: 0 },
                    tracker_available: true,
                },
            }]));
        },
    }]));
    const signer = {
        id: 'signer-1',
        kind: 'software',
        async getAddresses({ chainId, addressType, change, startIndex, count }) {
            return Array.from({ length: count }, (_, offset) => {
                const index = startIndex + offset;
                return {
                    path: `m/44'/0'/0'/${change}/${index}`,
                    address: `${chainId}/${addressType}/${change}/${index}`,
                    publicKey: `${chainId}/${addressType}/key/${change}/${index}`,
                };
            });
        },
    };
    const result = await discoverWalletAddresses({
        vault,
        walletId: 'wallet-1',
        signer,
        chainRegistry: {
            descriptorFor: (id) => byId.get(id),
            chainIdFor: (coin) => idByCoin.get(coin),
        },
        sdkRegistry: { get: (id) => sdks.get(id) },
    });

    expect(maximum).toBe(2);
    expect(requests.every((addresses) => addresses.length === 20)).toBe(true);
    expect(result.chains.map(({ chainId }) => chainId)).toEqual([
        'bitcoin-mainnet',
        'litecoin-mainnet',
    ]);
    expect(vault.addresses.put).not.toHaveBeenCalled();
});
