// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const flowMocks = vi.hoisted(() => ({
    advancedAction: vi.fn(async () => ({ txid: 'site-tx' })),
    sendToken: vi.fn(async () => ({ txid: 'send-tx' })),
    sweepToken: vi.fn(async () => ({ txid: 'sweep-tx' })),
    addressBalances: vi.fn(async ({ chainId }) => ({
        native: {
            tick: chainId.startsWith('bitcoin-') ? 'BTC'
                : chainId.startsWith('litecoin-') ? 'LTC' : 'DOGE',
            divisibility: 8,
            quantity: '100000000',
        },
        tokens: [],
    })),
    prepareGatedSend: vi.fn(async () => null),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        flows: { ...actual.flows, ...flowMocks },
    };
});

const { MessageHost } = await import('../../../packages/extension/src/background/MessageHost.js');
const { registerBridgeHandlers } = await import('../../../packages/extension/src/bridge/handlers.js');

const ORIGIN = 'https://native-fee.example';
const FROM = 'site-source-address';
const approvalRequests = [];

function descriptorFor(chainId) {
    const [coin, networkKind] = chainId.split('-');
    return { id: chainId, coin, networkKind };
}

function harness(chainId) {
    const descriptor = descriptorFor(chainId);
    const site = {
        id: 'site-1',
        origin: ORIGIN,
        permissions: {
            chains: [chainId],
            accounts: [],
            canSignAction: {},
            canSignMessage: false,
        },
    };
    const vault = {
        settings: {
            get: async () => ({ activeNetwork: descriptor.networkKind, blockedOrigins: [] }),
            put: async () => {},
        },
        connectedSites: {
            findBy: async (field, value) => [site].filter((row) => row[field] === value),
            update: async (id, decide) => decide(id === site.id ? site : null) != null,
        },
        wallets: { list: async () => [{ id: 'wallet-1' }] },
        accounts: { list: async () => [], get: async () => ({ walletId: 'wallet-1' }) },
        addresses: {
            list: async () => [{
                id: 'address-1',
                accountId: 'account-1',
                chain: descriptor.coin,
                network: descriptor.networkKind,
                address: FROM,
                publicKey: '02aa',
                derivationPath: "m/44'/1'/0'/0/0",
            }],
        },
    };
    const chainRegistry = {
        get: (id) => (id === chainId ? descriptor : null),
        descriptorFor: (id) => (id === chainId ? descriptor : null),
        supportedChains: () => [descriptor],
    };
    const sdk = {
        validateAction: vi.fn(async () => ({ valid: true, errors: [] })),
        actions: {
            createAction: vi.fn((actionData) => ({
                ...actionData,
                actionString: actionData.action === 'BATCH'
                    ? `BATCH|0|${actionData.params.COMMAND}`
                    : `${actionData.action}|0`,
            })),
            composeActionString: vi.fn(({ action, params }) => ({
                action,
                version: 0,
                actionString: action === 'SEND'
                    ? `${action}|0|${params.TICK}|${params.AMOUNT}|${params.DESTINATION}`
                    : `${action}|0`,
            })),
        },
    };
    const host = new MessageHost({ vault, chainRegistry, sdkRegistry: { get: () => sdk } });
    registerBridgeHandlers(host, {
        approvals: {
            signAction: async (approval) => {
                approvalRequests.push(approval);
                return {
                    approved: true,
                    password: 'pw',
                    walletId: 'wallet-1',
                    approvedNativeFeeSats: '5460',
                };
            },
            parallel: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }),
        },
    });
    return host;
}

async function request(chainId) {
    return harness(chainId).handle({
        type: 'bridge.signAction',
        request: {
            origin: ORIGIN,
            chainId,
            from: FROM,
            action: 'SEND',
            params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'destination' },
        },
    });
}

beforeEach(() => {
    for (const mock of Object.values(flowMocks)) mock.mockClear();
    flowMocks.prepareGatedSend.mockResolvedValue(null);
    approvalRequests.length = 0;
});

describe('bridge.signAction native protocol fee', () => {
    it.each([
        'litecoin-mainnet',
        'litecoin-testnet',
        'litecoin-regtest',
        'dogecoin-mainnet',
        'dogecoin-testnet',
        'dogecoin-regtest',
    ])('requires the native fee output on %s', async (chainId) => {
        const response = await request(chainId);

        expect(response.result).toMatchObject({ ok: true, chainId });
        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(1);
        expect(flowMocks.advancedAction.mock.calls[0][0])
            .toMatchObject({ payFeeInNativeCoin: true });
    });

    it.each([
        'bitcoin-mainnet',
        'bitcoin-testnet',
        'bitcoin-regtest',
    ])('leaves the optional native fee lane off on %s', async (chainId) => {
        await request(chainId);

        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(1);
        expect(flowMocks.advancedAction.mock.calls[0][0])
            .not.toHaveProperty('payFeeInNativeCoin');
    });

    it('passes the mandatory fee lane through compatibility SEND and SWEEP', async () => {
        const sendHost = harness('litecoin-mainnet');
        const send = await sendHost.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: 'litecoin-mainnet',
                action: 'SEND',
                params: {
                    fromAddress: FROM,
                    toAddress: 'destination',
                    asset: 'JDOG',
                    amount: '1',
                },
            },
        });
        expect(send.result).toMatchObject({ ok: true, txid: 'send-tx' });
        expect(flowMocks.sendToken.mock.calls[0][0]).toMatchObject({
            payFeeInNativeCoin: true,
            approvedNativeFeeSats: '5460',
        });
        expect(approvalRequests[0].payload.actionString).toBe('SEND|0|JDOG|1|destination');

        const sweepHost = harness('dogecoin-testnet');
        const sweep = await sweepHost.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: 'dogecoin-testnet',
                action: 'SWEEP',
                params: { fromAddress: FROM, toAddress: 'destination' },
            },
        });
        expect(sweep.result).toMatchObject({ ok: true, txid: 'sweep-tx' });
        expect(flowMocks.sweepToken.mock.calls[0][0]).toMatchObject({ payFeeInNativeCoin: true });
        expect(approvalRequests[1].payload.actionString).toMatch(/^SWEEP\|/);
    });

    it('quotes the generic website request form with its composed action string', async () => {
        await request('dogecoin-mainnet');
        expect(approvalRequests[0].payload.actionString).toBe('SEND|0|JDOG|1|destination');
    });

    it.each([
        ['bitcoin-mainnet', 'BTC'],
        ['litecoin-mainnet', 'LTC'],
        ['dogecoin-mainnet', 'DOGE'],
    ])('hands both website %s coin forms to approval as plain payments', async (chainId, tick) => {
        const generic = harness(chainId);
        await generic.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId,
                from: FROM,
                action: 'SEND',
                params: { TICK: tick, AMOUNT: '1', DESTINATION: 'destination' },
            },
        });
        expect(approvalRequests.at(-1).payload).toMatchObject({
            TICK: tick,
            AMOUNT: '1',
            actionString: `SEND|0|${tick}|1|destination`,
        });

        const published = harness(chainId);
        await published.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId,
                action: 'SEND',
                params: {
                    fromAddress: FROM,
                    toAddress: 'destination',
                    asset: tick,
                    amountRaw: '100000000',
                },
            },
        });
        expect(approvalRequests.at(-1).payload).toMatchObject({
            TICK: tick,
            AMOUNT: '1',
            actionString: `SEND|0|${tick}|1|destination`,
        });
    });

    it('quotes and signs the same gated BATCH for an older-form token send', async () => {
        const gatedPlan = {
            actionData: {
                action: 'BATCH',
                params: { VERSION: '0', COMMAND: 'SEND|0|LOCKED|1|destination;MESSAGE|2|LTC|destination|ciphertext' },
            },
            attachedKeyHashes: ['aa'],
            missingKeyHashes: [],
            warnings: [],
        };
        flowMocks.prepareGatedSend.mockResolvedValueOnce(gatedPlan);

        const host = harness('litecoin-mainnet');
        await host.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: 'litecoin-mainnet',
                action: 'SEND',
                params: {
                    fromAddress: FROM,
                    toAddress: 'destination',
                    asset: 'LOCKED',
                    amount: '1',
                },
            },
        });

        expect(approvalRequests[0].payload.actionString).toMatch(/^BATCH\|0\|SEND\|/);
        expect(flowMocks.sendToken).toHaveBeenCalledWith(expect.objectContaining({
            preparedGatedPlan: gatedPlan,
        }));
    });

    it('uses the same mandatory fee lane for every parallel slot', async () => {
        const chainId = 'litecoin-regtest';
        const host = harness(chainId);
        const response = await host.handle({
            type: 'bridge.parallel',
            request: {
                origin: ORIGIN,
                actions: [
                    { chainId, from: FROM, action: 'SEND', params: { TICK: 'A', AMOUNT: '1', DESTINATION: 'one' } },
                    { chainId, from: FROM, action: 'SEND', params: { TICK: 'B', AMOUNT: '2', DESTINATION: 'two' } },
                ],
            },
        });

        expect(response.result).toHaveLength(2);
        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(2);
        for (const [options] of flowMocks.advancedAction.mock.calls) {
            expect(options).toMatchObject({ payFeeInNativeCoin: true });
        }
    });
});
