// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A site asking the wallet to sign a batched contract call it composed.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const flowMocks = vi.hoisted(() => ({ advancedAction: vi.fn(), signPsbtFlow: vi.fn() }));
vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, ...flowMocks } };
});

const { MessageHost } = await import('../../../packages/extension/src/background/MessageHost.js');
const { registerBridgeHandlers } = await import('../../../packages/extension/src/bridge/handlers.js');
const { FEE_DESTINATION_BY_CHAIN } = await import('../../../packages/core/src/sdk/nativeFeePreflight.js');
const { defaultRegistry } = await import('../../../packages/core/src/registry/index.js');
const { psbtCarrying, sdkWithQuote } = await import('../../helpers/batchExecutePsbt.js');

const ORIGIN = 'https://dapp.example';
const COMMAND = 'EXECUTE|0|6441|spin';

function harness(chainId) {
    const [coin, network] = chainId.split('-');
    const sdk = sdkWithQuote(chainId, vi.fn(async () => ({
        supported: true, valid: true, validated: true, estimatedGasCost: 50_000,
    })));
    sdk.validateAction = async () => ({ valid: true, errors: [] });
    const { psbtHex, source } = psbtCarrying({
        sdk, action: `BATCH|0|${COMMAND}`, payTo: FEE_DESTINATION_BY_CHAIN[chainId],
    });
    const site = {
        id: 'site-1',
        origin: ORIGIN,
        permissions: { chains: [chainId], accounts: [], canSignAction: {}, canSignMessage: false },
    };
    const approve = async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' });
    const approvals = { signAction: vi.fn(approve), signPsbt: vi.fn(approve) };
    const host = new MessageHost({
        vault: {
            settings: { get: async () => ({ activeNetwork: network, blockedOrigins: [] }) },
            connectedSites: {
                findBy: async (field, value) => [site].filter((row) => row[field] === value),
                update: async (id, decide) => decide(id === site.id ? site : null) != null,
            },
            wallets: { list: async () => [{ id: 'wallet-1' }] },
            accounts: { list: async () => [], get: async () => ({ walletId: 'wallet-1' }) },
            addresses: {
                list: async () => [{
                    id: 'address-1', accountId: 'account-1', chain: coin, network,
                    address: source, publicKey: '02aa', derivationPath: "m/44'/2'/0'/0/0",
                }],
            },
        },
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => sdk },
    });
    registerBridgeHandlers(host, { approvals });
    const ask = (type, fields) => host.handle({ type, request: { origin: ORIGIN, chainId, ...fields } });
    return {
        approvals,
        signAction: () => ask('bridge.signAction', {
            from: source, action: 'BATCH', params: { VERSION: '0', COMMAND },
        }),
        signPsbt: () => ask('bridge.signPsbt', { psbtHex, signingPaths: [{ inputIndex: 0, address: source }] }),
    };
}

beforeEach(() => {
    flowMocks.advancedAction.mockReset().mockResolvedValue({ txid: 'ab'.repeat(32) });
    flowMocks.signPsbtFlow.mockReset().mockResolvedValue({ signedPsbtHex: 'aa' });
});

describe('a site request to sign a batched contract call', () => {
    it.each(['litecoin-mainnet', 'dogecoin-mainnet', 'bitcoin-mainnet'])(
        'refuses a composed PSBT paying its fee natively on %s before asking the user', async (chainId) => {
            const h = harness(chainId);
            const { error } = await h.signPsbt();
            expect(error).toMatchObject({ code: 'INVALID_PARAMS' });
            expect(error.message).toContain('Send the contract call as its own transaction.');
            expect(h.approvals.signPsbt).not.toHaveBeenCalled();
            expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
        },
    );

    it.each(['litecoin-mainnet', 'dogecoin-mainnet'])(
        'refuses the action on %s before asking the user', async (chainId) => {
            const h = harness(chainId);
            const { error } = await h.signAction();
            expect(error).toMatchObject({ code: 'INVALID_PARAMS' });
            expect(error.message).toContain('Send the contract call as its own transaction.');
            expect(h.approvals.signAction).not.toHaveBeenCalled();
            expect(flowMocks.advancedAction).not.toHaveBeenCalled();
        },
    );

    it('still signs the action on Bitcoin, where a site batch pays from an XCHAIN balance', async () => {
        const h = harness('bitcoin-mainnet');
        const response = await h.signAction();
        expect(response.result, JSON.stringify(response)).toMatchObject({ ok: true });
        expect(flowMocks.advancedAction).toHaveBeenCalledOnce();
    });
});
