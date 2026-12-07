// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

const flowMocks = vi.hoisted(() => ({
    signMessageFlow: vi.fn(),
    signPsbtFlow: vi.fn(),
    signSignInChallengeFlow: vi.fn(),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, ...flowMocks } };
});

const { MessageHost } = await import(
    '../../../packages/extension/src/background/MessageHost.js'
);
const { registerBridgeHandlers } = await import(
    '../../../packages/extension/src/bridge/handlers.js'
);

const ORIGIN = 'https://dapp.example';
const CHAIN = 'bitcoin-regtest';
const ADDRESS = 'bcrt1qfromaddress';
const SHARED_PATH = "m/84'/1'/0'/0/0";
const SITE = {
    id: 'site-1',
    origin: ORIGIN,
    appName: 'dApp',
    permissions: {
        chains: [CHAIN],
        accounts: ['acct-1'],
        canSignMessage: true,
        canSignAction: {},
    },
};
const DESCRIPTOR = {
    id: CHAIN,
    coin: 'bitcoin',
    networkKind: 'regtest',
};
const chainRegistry = {
    get: (id) => (id === CHAIN ? DESCRIPTOR : null),
    descriptorFor: (id) => (id === CHAIN ? DESCRIPTOR : null),
    chainIdFor: () => CHAIN,
    supportedChains: () => [DESCRIPTOR],
};
const approvals = { signAction: vi.fn(), signIn: vi.fn(), signMessage: vi.fn(), signPsbt: vi.fn() };

function makeVault(settings = { activeNetwork: 'regtest', blockedOrigins: [] }) {
    return {
        settings: { get: async () => settings },
        connectedSites: {
            list: async () => [SITE],
            findBy: async (field, value) => (SITE[field] === value ? [SITE] : []),
            put: async (site) => site,
            update: async (id, decide) => decide(SITE.id === id ? SITE : null) != null,
        },
        accounts: {
            list: async () => [{ id: 'acct-1', name: 'Primary', walletId: 'wallet-1' }],
            get: async (id) => (id === 'acct-1'
                ? { id, name: 'Primary', walletId: 'wallet-1' }
                : null),
        },
        addresses: {
            list: async () => [{
                id: 'addr-1',
                accountId: 'acct-1',
                address: ADDRESS,
                chain: 'bitcoin',
                network: 'regtest',
                derivationPath: "m/84'/1'/0'/0/0",
            }],
        },
        wallets: { list: async () => [{ id: 'wallet-1' }] },
    };
}

function makeRoutingVault(grantedAccounts, { duplicateInWalletOne = false, deviceWalletOne = false } = {}) {
    const site = {
        ...SITE,
        permissions: { ...SITE.permissions, accounts: grantedAccounts },
    };
    const accounts = [
        { id: 'acct-1', name: 'First', walletId: 'wallet-1' },
        { id: 'acct-2', name: 'Second', walletId: 'wallet-2' },
        { id: 'acct-3', name: 'Third', walletId: 'wallet-3' },
    ];
    const addresses = [
        {
            id: 'addr-1', accountId: 'acct-1', address: ADDRESS, chain: 'bitcoin', network: 'regtest', derivationPath: SHARED_PATH,
            ...(deviceWalletOne ? { source: 'ledger', signerId: 'signer-1' } : {}),
        },
        { id: 'addr-2', accountId: 'acct-2', address: ADDRESS, chain: 'bitcoin', network: 'regtest', derivationPath: SHARED_PATH },
        { id: 'addr-3', accountId: 'acct-3', address: ADDRESS, chain: 'bitcoin', network: 'regtest', derivationPath: SHARED_PATH },
        ...(duplicateInWalletOne ? [{
            id: 'imported-1', address: ADDRESS, chain: 'bitcoin', network: 'regtest', source: 'imported-wif',
        }] : []),
    ];
    const wallets = [
        { id: 'wallet-1', importedKeys: duplicateInWalletOne ? [{ addressId: 'imported-1' }] : [] },
        { id: 'wallet-2', importedKeys: [] },
        { id: 'wallet-3', importedKeys: [] },
    ];
    return {
        settings: { get: async () => ({ activeNetwork: 'regtest', blockedOrigins: [] }) },
        connectedSites: {
            list: async () => [site],
            findBy: async (field, value) => (site[field] === value ? [site] : []),
            put: async (record) => record,
            update: async (id, decide) => decide(site.id === id ? site : null) != null,
        },
        accounts: {
            list: async () => accounts,
            get: async (id) => accounts.find((account) => account.id === id) ?? null,
        },
        addresses: { list: async () => addresses },
        wallets: { list: async () => wallets },
    };
}

function buildHost(vault = makeVault()) {
    const host = new MessageHost({ vault, chainRegistry, sdkRegistry: {} });
    registerBridgeHandlers(host, {
        approvals,
        signThrottle: { check: () => ({ allowed: true }) },
    });
    return host;
}

function request(broadcast, signingPaths = [{ inputIndex: 0, address: ADDRESS }]) {
    return {
        type: 'bridge.signPsbt',
        request: {
            origin: ORIGIN,
            chainId: CHAIN,
            psbtHex: '70736274',
            signingPaths,
            ...(broadcast === undefined ? {} : { broadcast }),
        },
    };
}

beforeEach(() => {
    approvals.signAction.mockReset().mockResolvedValue({ approved: false });
    approvals.signMessage.mockReset().mockResolvedValue({ approved: true, walletId: 'wallet-1', password: 'pw' });
    approvals.signPsbt.mockReset().mockResolvedValue({ approved: true, walletId: 'wallet-1', password: 'pw' });
    flowMocks.signMessageFlow.mockReset().mockResolvedValue({ signature: 'signed', signatureFormat: 'legacy' });
    flowMocks.signSignInChallengeFlow.mockReset().mockResolvedValue({ signature: 'signed-in' });
    approvals.signIn.mockReset().mockResolvedValue({ approved: false });
    flowMocks.signPsbtFlow.mockReset().mockResolvedValue({
        signedPsbtHex: 'signed',
        txHex: 'finalized',
        txid: 'calculated-not-broadcast',
    });
});

describe('bridge.signMessage address owner scope', () => {
    it('uses the sole granted owner when an ungranted duplicate lists first', async () => {
        const response = await buildHost(makeRoutingVault(['acct-2'])).handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: ADDRESS, message: 'hello' },
        });

        expect(response.ok).toBe(true);
        expect(flowMocks.signMessageFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });

    it('uses the approved owner only when several granted wallets hold the address', async () => {
        approvals.signMessage.mockResolvedValueOnce({ approved: true, walletId: 'wallet-3', password: 'pw' });
        const response = await buildHost(makeRoutingVault([])).handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: ADDRESS, message: 'hello' },
        });

        expect(response.ok).toBe(true);
        expect(flowMocks.signMessageFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-3' }));
    });
});

describe('bridge.signPsbt broadcast contract', () => {
    it.each([undefined, false])(
        'returns signed payloads without a broadcast receipt for %s',
        async (broadcast) => {
            const response = await buildHost().handle(request(broadcast));

            expect(response.ok).toBe(true);
            expect(response.result).toEqual({
                ok: true,
                signedPsbtHex: 'signed',
                txHex: 'finalized',
            });
            expect(approvals.signPsbt).toHaveBeenCalledOnce();
            expect(flowMocks.signPsbtFlow).toHaveBeenCalledOnce();
        },
    );

    it.each([true, 'yes'])(
        'refuses unsupported broadcast value %s before prompting',
        async (broadcast) => {
            const response = await buildHost().handle(request(broadcast));

            expect(response.ok).toBe(false);
            expect(response.error.code).toBe('INVALID_PARAMS');
            expect(approvals.signPsbt).not.toHaveBeenCalled();
            expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
        },
    );

    it('refuses an inactive network before prompting', async () => {
        const response = await buildHost(makeVault({ activeNetwork: 'mainnet', blockedOrigins: [] }))
            .handle(request(false));

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/CHAIN_NOT_PERMITTED/);
        expect(approvals.signPsbt).not.toHaveBeenCalled();
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });

    it('keeps INVALID_PARAMS for broadcast true on an inactive network', async () => {
        const response = await buildHost(makeVault({ activeNetwork: 'mainnet', blockedOrigins: [] }))
            .handle(request(true));

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(approvals.signPsbt).not.toHaveBeenCalled();
    });

    it('refuses when the network changes during approval', async () => {
        const settings = { activeNetwork: 'regtest', blockedOrigins: [] };
        approvals.signPsbt.mockImplementationOnce(async () => {
            settings.activeNetwork = 'mainnet';
            return { approved: true, password: 'pw' };
        });
        const response = await buildHost(makeVault(settings)).handle(request(false));

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/CHAIN_NOT_PERMITTED/);
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });
});

describe('bridge.signPsbt wallet scope', () => {
    const byPath = [{ inputIndex: 0, derivationPath: SHARED_PATH }];

    it('uses the granted wallet chosen in the approval when paths repeat', async () => {
        approvals.signPsbt.mockResolvedValueOnce({ approved: true, walletId: 'wallet-2', password: 'pw' });
        const response = await buildHost(makeRoutingVault(['acct-2']))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });

    it('refuses a chosen wallet outside the scoped account grant', async () => {
        const response = await buildHost(makeRoutingVault(['acct-2', 'acct-3']))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/ADDRESS_NOT_PERMITTED/);
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });

    it('uses the sole granted wallet when the approval picked an ungranted first match', async () => {
        const response = await buildHost(makeRoutingVault(['acct-2']))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });

    it('uses the chosen wallet under a wildcard grant', async () => {
        approvals.signPsbt.mockResolvedValueOnce({ approved: true, walletId: 'wallet-2', password: 'pw' });
        const response = await buildHost(makeRoutingVault([]))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });

    it('refuses an ambiguous path when an approval has no wallet', async () => {
        approvals.signPsbt.mockResolvedValueOnce({ approved: true, password: 'pw' });
        const response = await buildHost(makeRoutingVault([]))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });

    it('applies the chosen wallet to duplicate address records too', async () => {
        approvals.signPsbt.mockResolvedValueOnce({ approved: true, walletId: 'wallet-2', password: 'pw' });
        const response = await buildHost(makeRoutingVault([])).handle(request(undefined));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });
});

describe('bridge signing owner grouping', () => {
    const byPath = [{ inputIndex: 0, derivationPath: SHARED_PATH }];

    it('collapses HD and imported-WIF records owned by the same wallet', async () => {
        const response = await buildHost(makeRoutingVault([], { duplicateInWalletOne: true }))
            .handle(request(undefined));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-1' }));
    });

    it('signs with the granted software wallet when a device wallet shares the path', async () => {
        const response = await buildHost(makeRoutingVault(['acct-1', 'acct-2'], { deviceWalletOne: true }))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(true);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });

    it('still refuses a path held only by a device wallet', async () => {
        const response = await buildHost(makeRoutingVault(['acct-1'], { deviceWalletOne: true }))
            .handle(request(undefined, byPath));

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/ADDRESS_NOT_SIGNABLE/);
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });
});

describe('bridge.signIn address owner scope', () => {
    it('signs in with the sole granted owner when an ungranted duplicate lists first', async () => {
        approvals.signIn.mockResolvedValueOnce({
            approved: true, password: 'pw', walletId: 'wallet-1', address: ADDRESS, chainId: CHAIN,
        });
        const response = await buildHost(makeRoutingVault(['acct-2'])).handle({
            type: 'bridge.signIn',
            request: { origin: ORIGIN, appId: 'owner-scope-test', chainId: CHAIN, nonce: 'n-owner-scope' },
        });

        expect(response.ok).toBe(true);
        expect(flowMocks.signSignInChallengeFlow).toHaveBeenCalledWith(expect.objectContaining({ walletId: 'wallet-2' }));
    });
});

describe('bridge.signAction source shared by two wallets', () => {
    function duplicateSourceVault() {
        const site = { ...SITE, permissions: { ...SITE.permissions, accounts: [] } };
        const record = (id) => ({
            id, chain: 'bitcoin', network: 'regtest', address: ADDRESS, publicKey: '02aa', source: 'imported-wif',
        });
        const addresses = [record('imported-a'), record('imported-b')];
        const wallets = [
            { id: 'wallet-a', importedKeys: [{ addressId: 'imported-a' }] },
            { id: 'wallet-b', importedKeys: [{ addressId: 'imported-b' }] },
        ];
        return {
            ...makeRoutingVault([]),
            connectedSites: {
                list: async () => [site],
                findBy: async (field, value) => (site[field] === value ? [site] : []),
                put: async (stored) => stored,
                update: async (id, decide) => decide(site.id === id ? site : null) != null,
            },
            accounts: { list: async () => [], get: async () => null },
            addresses: { list: async () => addresses },
            wallets: { list: async () => wallets },
        };
    }

    it('reaches the approval when one imported key is held by two wallets', async () => {
        const sdkRegistry = {
            get: () => ({
                getAddress: async () => ({ balances: { confirmed: '1.5' } }),
                getBalances: async () => ({ data: [] }),
            }),
        };
        const host = new MessageHost({ vault: duplicateSourceVault(), chainRegistry, sdkRegistry });
        registerBridgeHandlers(host, { approvals, signThrottle: { check: () => ({ allowed: true }) } });

        const response = await host.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                action: 'SEND',
                params: { fromAddress: ADDRESS, toAddress: 'bcrt1qto', asset: 'BTC', amountRaw: '10000' },
            },
        });

        expect(approvals.signAction).toHaveBeenCalledTimes(1);
        expect(response.ok).toBe(false);
        expect(response.error.code).not.toBe('INVALID_PARAMS');
    });
});
