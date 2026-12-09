// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Unit: §29.7 receive-address derivation. Asserts external (change=0)
// allocation, per-account isolation, and that the next-index scan shares
// one index space across signer kinds (software 'hd' + hardware
// 'trezor'/'ledger') so hardware accounts allocate index+1 instead of
// colliding at 0. Runs against an in-memory vault + a fake signer.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { receiveAddress } from '../../../packages/core/src/flows/receiveAddress.js';
import { createAddress } from '../../../packages/core/src/schemas/address.js';

function memCollection(initial = []) {
    const m = new Map(initial.map((r) => [r.id, JSON.parse(JSON.stringify(r))]));
    return {
        get: async (id) => (m.has(id) ? JSON.parse(JSON.stringify(m.get(id))) : null),
        put: async (rec) => { m.set(rec.id, JSON.parse(JSON.stringify(rec))); },
        list: async () => Array.from(m.values()).map((r) => JSON.parse(JSON.stringify(r))),
        delete: async (id) => { m.delete(id); },
        findBy: async (field, value) =>
            Array.from(m.values())
                .filter((r) => r[field] === value)
                .map((r) => JSON.parse(JSON.stringify(r))),
        _map: m,
    };
}

function makeVault({ accounts = [], addresses = [] } = {}) {
    return {
        accounts: memCollection(accounts),
        addresses: memCollection(addresses),
    };
}

const BTC_DESCRIPTOR = {
    coin: 'bitcoin',
    networkKind: 'regtest',
    defaultAddressType: 'p2wpkh',
    addressTypes: ['p2pkh', 'p2wpkh', 'p2tr'],
};
const chainRegistry = {
    get: (id) => (id === 'bitcoin' ? BTC_DESCRIPTOR : null),
};
const sdkRegistry = {
    get: () => ({ explorer: { getHistory: async () => [] } }),
};

// Fake signer: derives a deterministic address per path and records the
// `kind` so a test can assert software vs hardware provenance. The flow
// stamps Address.source from signer.kind ('hd' for software, else kind).
function makeSigner(kind = 'software') {
    const calls = [];
    return {
        id: `signer-${kind}`,
        kind,
        calls,
        async getAddresses(params) {
            calls.push(params);
            const { accountIndex, change, startIndex } = params;
            return [{
                index: startIndex,
                address: `addr_${accountIndex}_${change}_${startIndex}`,
                publicKey: `pub_${accountIndex}_${change}_${startIndex}`,
                path: `m/84'/0'/${accountIndex}'/${change}/${startIndex}`,
            }];
        },
        lock() {},
    };
}

const ACCOUNT_A = { schemaVersion: 1, id: 'acct-a', walletId: 'w1', name: 'A', index: 0, createdAt: '2026-01-01T00:00:00.000Z' };
const ACCOUNT_B = { schemaVersion: 1, id: 'acct-b', walletId: 'w1', name: 'B', index: 1, createdAt: '2026-01-01T00:00:00.000Z' };

function base(vault, signer, overrides = {}) {
    return {
        vault,
        walletId: 'w1',
        signer,
        chainRegistry,
        sdkRegistry,
        chainId: 'bitcoin',
        accountId: 'acct-a',
        ...overrides,
    };
}

describe('receiveAddress (§29.7)', () => {
    let signer;
    beforeEach(() => { signer = makeSigner('software'); });

    it('derives index 0 on the external (change=0) branch when empty', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const rec = await receiveAddress(base(vault, signer));
        expect(rec.role).toBe('receive');
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
        expect(signer.calls[0]).toMatchObject({ change: 0, startIndex: 0, accountIndex: 0 });
    });

    it('defaults the label to the coin-prefixed "<TICKER> Address #N"', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const rec = await receiveAddress(base(vault, signer));
        expect(rec.label).toBe('BTC Address #1');
    });

    it('allocates contiguously across calls', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const first = await receiveAddress(base(vault, signer));
        const second = await receiveAddress(base(vault, signer));
        expect(first.derivationPath).toBe("m/84'/0'/0'/0/0");
        expect(second.derivationPath).toBe("m/84'/0'/0'/0/1");
    });

    it('does not let another account pollute this account index', async () => {
        const bAddrs = [0, 1].map((i) => createAddress({
            accountId: 'acct-b',
            chain: 'bitcoin',
            network: 'regtest',
            source: 'hd',
            addressType: 'p2wpkh',
            derivationPath: `m/84'/0'/1'/0/${i}`,
            address: `b_${i}`,
            publicKey: `bpub_${i}`,
            role: 'receive',
        }));
        const vault = makeVault({ accounts: [ACCOUNT_A, ACCOUNT_B], addresses: bAddrs });
        const rec = await receiveAddress(base(vault, signer, { accountId: 'acct-a' }));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
    });

    it('hardware parity: continues past existing trezor/ledger addresses instead of colliding at 0', async () => {
        // The account's first three external addresses came from a Trezor
        // (source 'trezor'). The next one the device derives must continue
        // at index 3, not re-derive index 0. One account holds one device's
        // keys, so its records name a single device kind.
        const hwAddrs = [0, 1, 2].map((i) => createAddress({
            accountId: 'acct-a',
            chain: 'bitcoin',
            network: 'regtest',
            source: 'trezor',
            addressType: 'p2wpkh',
            derivationPath: `m/84'/0'/0'/0/${i}`,
            address: `hw_${i}`,
            publicKey: `hwpub_${i}`,
            role: 'receive',
        }));
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hwAddrs });
        const hwSigner = makeSigner('trezor');
        const rec = await receiveAddress(base(vault, hwSigner));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/3");
        expect(rec.source).toBe('trezor');
    });

    it('ignores imported-wif / watch-only (null derivationPath) when computing the next index', async () => {
        const imported = createAddress({
            accountId: 'acct-a',
            chain: 'bitcoin',
            network: 'regtest',
            source: 'imported-wif',
            addressType: 'p2wpkh',
            derivationPath: null,
            address: 'imp_0',
            publicKey: 'imppub_0',
            role: 'receive',
        });
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [imported] });
        const rec = await receiveAddress(base(vault, signer));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
    });

    it('refuses to rotate an imported-key-only wallet', async () => {
        const vault = makeVault({ accounts: [] });
        vault.wallets = memCollection([{ id: 'w1', format: 'wif-only' }]);

        await expect(receiveAddress(base(vault, signer)))
            .rejects.toThrow('imported-key wallets cannot rotate receive addresses');
        expect(signer.calls).toHaveLength(0);
    });
});

// Gap filling. A deleted HD record leaves a hole below the highest held
// index. Generate recovers the lowest unfunded hole, but never re-offers
// an address whose deleted record received funds.
describe('receiveAddress fills the lowest unfunded external index', () => {
    function hdAt(indices, { accountId = 'acct-a', account = 0, change = 0 } = {}) {
        return indices.map((i) => createAddress({
            accountId,
            chain: 'bitcoin',
            network: 'regtest',
            source: 'hd',
            addressType: 'p2wpkh',
            derivationPath: `m/84'/0'/${account}'/${change}/${i}`,
            address: `${accountId}_${change}_${i}`,
            publicKey: `pub_${accountId}_${change}_${i}`,
            role: change === 1 ? 'change' : 'receive',
            label: change === 1 ? `BTC Change #${i + 1}` : `BTC Address #${i + 1}`,
        }));
    }

    it('derives index 0 when 1..4 are held and 0 is missing', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hdAt([1, 2, 3, 4]) });
        const rec = await receiveAddress(base(vault, makeSigner('software')));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
        // The label follows the wallet's highest "BTC Address #N" (#5), not
        // the recovered index, so it never repeats a held label.
        expect(rec.label).toBe('BTC Address #6');
    });

    it('derives index 5 when 0..4 are held', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hdAt([0, 1, 2, 3, 4]) });
        const rec = await receiveAddress(base(vault, makeSigner('software')));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/5");
        expect(rec.label).toBe('BTC Address #6');
    });

    it('with 0, 1, 3 held derives 2, then 4, then 5 on successive calls', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hdAt([0, 1, 3]) });
        const signer = makeSigner('software');
        const paths = [];
        for (let i = 0; i < 3; i += 1) {
            // eslint-disable-next-line no-await-in-loop -- order is the assertion
            paths.push((await receiveAddress(base(vault, signer))).derivationPath);
        }
        expect(paths).toEqual([
            "m/84'/0'/0'/0/2",
            "m/84'/0'/0'/0/4",
            "m/84'/0'/0'/0/5",
        ]);
        expect(signer.calls.map((c) => c.startIndex)).toEqual([2, 4, 5]);
    });

    it.each([
        { held: [0, 2], expected: 3, edge: 'interior' },
        { held: [0], expected: 2, edge: 'frontier' },
    ])('skips a funded deleted $edge receive index', async ({ held, expected }) => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hdAt(held) });
        const fundedSdkRegistry = {
            get: () => ({
                explorer: {
                    getHistory: async (address) => (
                        address === 'addr_0_0_1' ? [{ tx_hash: 'funded' }] : []
                    ),
                },
            }),
        };

        const rec = await receiveAddress(base(vault, makeSigner('software'), {
            sdkRegistry: fundedSdkRegistry,
        }));
        expect(rec.derivationPath).toBe(`m/84'/0'/0'/0/${expected}`);
    });

    it.each([
        ['a body that does not parse', '<html>502 Bad Gateway</html>'],
        ['an error body', { status: 500, error: 'Internal Server Error' }],
        ['an empty object', {}],
    ])('never reissues a deleted interior index whose history is %s', async (_label, body) => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: hdAt([0, 2]) });
        const unreadableSdkRegistry = {
            get: () => ({ explorer: { getHistory: async () => body } }),
        };

        const rec = await receiveAddress(base(vault, makeSigner('software'), {
            sdkRegistry: unreadableSdkRegistry,
        }));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/3");
    });

    it('ignores the change branch: an internal index 0 does not fill external 0', async () => {
        const vault = makeVault({
            accounts: [ACCOUNT_A],
            addresses: [...hdAt([1, 2]), ...hdAt([0], { change: 1 })],
        });
        const rec = await receiveAddress(base(vault, makeSigner('software')));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
    });

    it('ignores another account: its index 0 does not fill this account', async () => {
        const vault = makeVault({
            accounts: [ACCOUNT_A, ACCOUNT_B],
            addresses: [...hdAt([1, 2]), ...hdAt([0], { accountId: 'acct-b', account: 1 })],
        });
        const rec = await receiveAddress(base(vault, makeSigner('software'), { accountId: 'acct-a' }));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
    });

    it('a dispenser-role record at an index still counts as held', async () => {
        const [disp] = hdAt([0]);
        disp.role = 'dispenser';
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [disp] });
        const rec = await receiveAddress(base(vault, makeSigner('software')));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/1");
    });
});

// §17.6: a fresh HARDWARE receive address is confirmed on the device's
// trusted screen (verify:true) before it is persisted, so a compromised
// host cannot silently substitute a deposit address.
function makeHwSigner(kind, { verifyReturns } = {}) {
    const calls = [];
    return {
        id: `signer-${kind}`,
        kind,
        calls,
        async getAddresses(params) {
            calls.push(params);
            const { accountIndex, change, startIndex, verify } = params;
            const address = verify && verifyReturns
                ? verifyReturns
                : `addr_${accountIndex}_${change}_${startIndex}`;
            return [{
                index: startIndex,
                address,
                publicKey: `pub_${accountIndex}_${change}_${startIndex}`,
                path: `m/84'/0'/${accountIndex}'/${change}/${startIndex}`,
            }];
        },
        lock() {},
    };
}

describe('receiveAddress hardware confirmation (§17.6)', () => {
    it('confirms the fresh HW address on the device (verify:true) before persisting', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const hw = makeHwSigner('trezor');
        const rec = await receiveAddress(base(vault, hw));
        expect(rec.source).toBe('trezor');
        // Two derivations: a silent one, then a device-confirmed one.
        expect(hw.calls.length).toBe(2);
        expect(hw.calls[0].verify).toBeFalsy();
        expect(hw.calls[1].verify).toBe(true);
        // The device-confirmed address is persisted.
        expect(await vault.addresses.get(rec.id)).toBeTruthy();
    });

    it('aborts without persisting when the device shows a different address', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const hw = makeHwSigner('ledger', { verifyReturns: 'addr_ATTACKER' });
        await expect(receiveAddress(base(vault, hw))).rejects.toThrow(/different address/i);
        expect((await vault.addresses.list()).length).toBe(0);
    });

    it('software addresses never trigger an on-device verify', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const sw = makeSigner('software');
        await receiveAddress(base(vault, sw));
        expect(sw.calls.length).toBe(1);
        expect(sw.calls[0].verify).toBeFalsy();
    });
});

// A counterwallet-legacy wallet derives m/0'/C/I for EVERY address type,
// so its types share ONE index space. Allocating per type there re-issued
// the key already held at that index under a different encoding, and
// disagreed with the wallet the user migrated from, whose "first segwit"
// address is index 1 (see crypto/counterwallet-interop.test.js).
describe('receiveAddress index space by wallet format', () => {
    const LEGACY_ADDR = createAddress({
        accountId: 'acct-a',
        chain: 'bitcoin',
        network: 'regtest',
        source: 'hd',
        addressType: 'p2pkh',
        derivationPath: "m/0'/0/0",
        address: 'n2XDwu_legacy_0',
        publicKey: 'pub0',
        label: 'BTC Address #1',
        signerId: 'signer-software',
    });

    function vaultWithFormat(format) {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [LEGACY_ADDR] });
        vault.wallets = memCollection([{ id: 'w1', format }]);
        return vault;
    }

    function legacySigner() {
        return {
            id: 'legacy-signer',
            kind: 'software',
            async getAddresses({ startIndex, addressType }) {
                return [{
                    index: startIndex,
                    address: `${addressType}_${startIndex}`,
                    publicKey: `pub_${startIndex}`,
                    path: `m/0'/0/${startIndex}`,
                }];
            },
            lock() {},
        };
    }

    it('continues past a p2pkh address when deriving p2wpkh for a legacy wallet', async () => {
        const vault = vaultWithFormat('counterwallet-legacy');
        const rec = await receiveAddress(
            base(vault, makeSigner('software'), { addressType: 'p2wpkh' }),
        );
        // Index 1, NOT a second copy of the key at index 0.
        expect(rec.derivationPath.endsWith('/1')).toBe(true);
        expect(rec.address).not.toBe(LEGACY_ADDR.address);
        expect(rec.label).toBe('BTC Address #2');
    });

    it('skips an index funded under another encoding in a legacy wallet', async () => {
        const vault = vaultWithFormat('counterwallet-legacy');
        const fundedSdkRegistry = {
            get: () => ({
                explorer: { getHistory: async (address) => (address === 'p2wpkh_1' ? [{}] : []) },
            }),
        };
        const rec = await receiveAddress(base(vault, legacySigner(), {
            addressType: 'p2pkh', sdkRegistry: fundedSdkRegistry,
        }));

        expect(rec.derivationPath).toBe("m/0'/0/2");
        expect(rec.address).toBe('p2pkh_2');
    });

    it('keeps per-type index spaces for a BIP39 wallet', async () => {
        const vault = vaultWithFormat('bip39');
        const rec = await receiveAddress(
            base(vault, makeSigner('software'), { addressType: 'p2wpkh' }),
        );
        // p2wpkh lives on its own BIP44 branch, so index 0 is unused there.
        expect(rec.derivationPath.endsWith('/0')).toBe(true);
    });

    it('advances legacy, SegWit, and Taproot indexes independently for a BIP39 wallet', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        vault.wallets = memCollection([{ id: 'w1', format: 'bip39' }]);
        const signer = makeSigner('software');

        for (const addressType of ['p2pkh', 'p2wpkh', 'p2tr']) {
            // eslint-disable-next-line no-await-in-loop -- type switches are the assertion
            await receiveAddress(base(vault, signer, { addressType }));
        }
        await receiveAddress(base(vault, signer, { addressType: 'p2wpkh' }));

        expect(signer.calls.map(({ addressType, startIndex }) => ({ addressType, startIndex })))
            .toEqual([
                { addressType: 'p2pkh', startIndex: 0 },
                { addressType: 'p2wpkh', startIndex: 0 },
                { addressType: 'p2tr', startIndex: 0 },
                { addressType: 'p2wpkh', startIndex: 1 },
            ]);
    });

    it('falls back to per-type spaces when the wallet record is unreadable', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [LEGACY_ADDR] });
        const rec = await receiveAddress(
            base(vault, makeSigner('software'), { addressType: 'p2wpkh' }),
        );
        expect(rec.derivationPath.endsWith('/0')).toBe(true);
    });

    it('rejects before deriving when the wallet lookup fails', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [LEGACY_ADDR] });
        vault.wallets = { get: async () => { throw new Error('read failed'); } };
        const signer = makeSigner('software');

        await expect(receiveAddress(
            base(vault, signer, { addressType: 'p2wpkh' }),
        )).rejects.toThrow('read failed');
        expect(signer.calls).toHaveLength(0);
        expect(await vault.addresses.list()).toHaveLength(1);
    });

    it('propagates a transient first wallet lookup failure without retrying', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A], addresses: [LEGACY_ADDR] });
        const readError = new Error('transient read failed');
        vault.wallets = {
            get: vi.fn()
                .mockRejectedValueOnce(readError)
                .mockResolvedValue({ id: 'w1', format: 'counterwallet-legacy' }),
        };
        const signer = makeSigner('software');

        await expect(receiveAddress(base(vault, signer))).rejects.toBe(readError);
        expect(vault.wallets.get).toHaveBeenCalledTimes(1);
        expect(signer.calls).toHaveLength(0);
        expect(await vault.addresses.list()).toHaveLength(1);
    });
});

describe('receiveAddress keeps a demo wallet off the explorer', () => {
    // xchain-wallet#78: the demo lands on mainnet, so the "ever funded?"
    // probe would hand a throwaway demo address to a public mainnet explorer.
    function probingSdk() {
        const getHistory = async () => [];
        const calls = [];
        return {
            calls,
            registry: { get: () => ({ explorer: { getHistory: async (...args) => { calls.push(args); return getHistory(); } } }) },
        };
    }

    it('derives the next index for a demo wallet without asking the explorer', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        vault.wallets = memCollection([{ id: 'w1', format: 'bip39', origin: 'demo' }]);
        const sdk = probingSdk();
        const rec = await receiveAddress(base(vault, makeSigner('software'), { sdkRegistry: sdk.registry }));
        expect(rec.derivationPath.endsWith('/0')).toBe(true);
        expect(sdk.calls).toEqual([]);
    });

    it('still probes the explorer for a real wallet', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        vault.wallets = memCollection([{ id: 'w1', format: 'bip39', origin: 'created' }]);
        const sdk = probingSdk();
        await receiveAddress(base(vault, makeSigner('software'), { sdkRegistry: sdk.registry }));
        expect(sdk.calls.length).toBeGreaterThan(0);
    });
});

describe('receiveAddress concurrent calls', () => {
    it('gives two simultaneous calls on one vault two different indexes', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        const [first, second] = await Promise.all([
            receiveAddress(base(vault, makeSigner('software'))),
            receiveAddress(base(vault, makeSigner('software'))),
        ]);
        expect(first.address).not.toBe(second.address);
        const stored = await vault.addresses.list();
        expect(new Set(stored.map((a) => a.address)).size).toBe(2);
    });

    it('lets a later call run after an earlier one fails', async () => {
        const vault = makeVault({ accounts: [ACCOUNT_A] });
        await expect(receiveAddress(base(vault, makeSigner('software'), { accountId: 'missing' }))).rejects.toThrow();
        const rec = await receiveAddress(base(vault, makeSigner('software')));
        expect(rec.derivationPath).toBe("m/84'/0'/0'/0/0");
    });
});

// Default labels are numbered across the whole wallet on one chain, whatever
// the address type, so a wallet holding bc1, 3... and 1... addresses never
// shows two "BTC Address #1" rows.
describe('receiveAddress default label is unique across address types', () => {
    const ACCOUNT_OTHER_WALLET = { schemaVersion: 1, id: 'acct-x', walletId: 'w2', name: 'X', index: 0, createdAt: '2026-01-01T00:00:00.000Z' };

    function held(overrides) {
        return createAddress({
            accountId: 'acct-a',
            chain: 'bitcoin',
            network: 'regtest',
            source: 'hd',
            addressType: 'p2wpkh',
            publicKey: 'pub',
            role: 'receive',
            ...overrides,
        });
    }

    function walletWithTwoSegwit(extra = [], { accounts = [ACCOUNT_A], importedKeys = [] } = {}) {
        const vault = makeVault({
            accounts,
            addresses: [
                held({ derivationPath: "m/84'/0'/0'/0/0", address: 'bc1_0', label: 'BTC Address #1' }),
                held({ derivationPath: "m/84'/0'/0'/0/1", address: 'bc1_1', label: 'BTC Address #2' }),
                ...extra,
            ],
        });
        vault.wallets = memCollection([
            { id: 'w1', format: 'bip39', importedKeys },
            { id: 'w2', format: 'bip39' },
        ]);
        return vault;
    }

    it('numbers a new address type on from the highest label in the wallet: #3, #4, then #5, #6', async () => {
        const vault = walletWithTwoSegwit();
        const signer = makeSigner('software');
        const labels = [];
        for (const addressType of ['p2tr', 'p2tr', 'p2pkh', 'p2pkh']) {
            // eslint-disable-next-line no-await-in-loop -- each add reads the one before
            labels.push((await receiveAddress(base(vault, signer, { addressType }))).label);
        }
        expect(labels).toEqual(['BTC Address #3', 'BTC Address #4', 'BTC Address #5', 'BTC Address #6']);
        // Each type still derives from its own index 0.
        expect(signer.calls.map((c) => c.startIndex)).toEqual([0, 1, 0, 1]);
    });

    it('ignores custom labels and leaves gaps: #1, #5 and "Savings" give #6', async () => {
        const vault = walletWithTwoSegwit([
            held({ derivationPath: "m/84'/0'/0'/0/2", address: 'bc1_2', label: 'Savings' }),
            held({ addressType: 'p2pkh', derivationPath: "m/44'/0'/0'/0/0", address: '1_0', label: 'BTC Address #5' }),
        ]);
        const rec = await receiveAddress(base(vault, makeSigner('software'), { addressType: 'p2tr' }));
        expect(rec.label).toBe('BTC Address #6');
    });

    it('counts another account of the same wallet', async () => {
        const vault = walletWithTwoSegwit([
            held({ accountId: 'acct-b', derivationPath: "m/84'/0'/1'/0/0", address: 'b_0', label: 'BTC Address #4' }),
        ], { accounts: [ACCOUNT_A, ACCOUNT_B] });
        const rec = await receiveAddress(base(vault, makeSigner('software'), { addressType: 'p2pkh' }));
        expect(rec.label).toBe('BTC Address #5');
    });

    it('ignores another wallet and another network', async () => {
        const vault = walletWithTwoSegwit([
            held({ accountId: 'acct-x', derivationPath: "m/84'/0'/0'/0/0", address: 'x_0', label: 'BTC Address #9' }),
            held({ network: 'testnet', derivationPath: "m/84'/1'/0'/0/0", address: 't_0', label: 'BTC Address #8' }),
        ], { accounts: [ACCOUNT_A, ACCOUNT_OTHER_WALLET] });
        const rec = await receiveAddress(base(vault, makeSigner('software'), { addressType: 'p2pkh' }));
        expect(rec.label).toBe('BTC Address #3');
    });

    it('counts an imported key only when its label has the default shape', async () => {
        const numbered = held({
            accountId: null, source: 'imported-wif', derivationPath: null, address: 'imp_7', label: 'BTC Address #7',
        });
        const plain = held({
            accountId: null, source: 'imported-wif', derivationPath: null, address: 'imp_x', label: 'Imported Address',
        });
        const counted = walletWithTwoSegwit([numbered, plain], {
            importedKeys: [{ addressId: numbered.id }, { addressId: plain.id }],
        });
        expect((await receiveAddress(base(counted, makeSigner('software'), { addressType: 'p2pkh' }))).label)
            .toBe('BTC Address #8');

        const onlyPlain = walletWithTwoSegwit([plain], { importedKeys: [{ addressId: plain.id }] });
        expect((await receiveAddress(base(onlyPlain, makeSigner('software'), { addressType: 'p2pkh' }))).label)
            .toBe('BTC Address #3');
    });

    it('keeps an explicit label as given', async () => {
        const vault = walletWithTwoSegwit();
        const rec = await receiveAddress(base(vault, makeSigner('software'), { addressType: 'p2pkh', label: 'Cold' }));
        expect(rec.label).toBe('Cold');
    });
});
