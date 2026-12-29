// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import { requireSdkDeep, sdkInstalled } from '../../helpers/sdkDeepPaths.js';
import { memCollection } from '../background/_addressesByChainFixture.js';

const installed = sdkInstalled();
const ORIGIN = 'https://coin-payment.example';

function tickerFor(chainId) {
    if (chainId.startsWith('bitcoin-')) return 'BTC';
    if (chainId.startsWith('litecoin-')) return 'LTC';
    return 'DOGE';
}

function sdkFor(chainId) {
    const XChainSDK = requireSdkDeep('xchainSdkIndex').XChainSDK;
    const registry = new SDKRegistry({ chainRegistry: defaultRegistry(), sdkFactory: adaptXChainSDK(XChainSDK) });
    const sdk = registry.get(chainId);
    sdk.explorer.get = async () => { throw new Error('unexpected explorer read'); };
    sdk.explorer.getPreflight = async () => ({
        supported: true,
        valid: false,
        status: 'invalid: TICK (unknown)',
        error: 'invalid: TICK (unknown)',
    });
    sdk.explorer.getStatus = async () => ({ last_block: { [sdk.explorer.coin]: 300000 } });
    sdk.explorer.getToken = async () => {
        throw Object.assign(new Error('Request failed with status code 404'), { code: 'EXPLORER_HTTP_404' });
    };
    sdk.getAddress = async () => ({ balances: { confirmed: '5' } });
    sdk.getBalances = async () => ({ data: [] });
    return sdk;
}

function harness(chainId) {
    const descriptor = defaultRegistry().get(chainId);
    const source = `source-${descriptor.coin}`;
    const site = {
        id: 'site-1',
        origin: ORIGIN,
        permissions: { chains: [chainId], accounts: [], canSignAction: {}, canSignMessage: false },
    };
    const connectedSites = memCollection([site]);
    connectedSites.update = async (id, decide) => {
        const current = await connectedSites.get(id);
        const next = decide(current);
        if (next != null) await connectedSites.put(next);
        return next != null;
    };
    const vault = {
        wallets: memCollection([{ id: 'wallet-1', name: 'Wallet 1' }]),
        accounts: memCollection([{ id: 'account-1', walletId: 'wallet-1' }]),
        addresses: memCollection([{
            id: 'address-1',
            accountId: 'account-1',
            chain: descriptor.coin,
            network: descriptor.networkKind,
            address: source,
            publicKey: '02aa',
            derivationPath: "m/44'/1'/0'/0/0",
        }]),
        signers: memCollection(),
        connectedSites,
        pendingTxs: memCollection(),
        settings: {
            async get() {
                return {
                    schemaVersion: 1,
                    activeNetwork: 'regtest',
                    blockedOrigins: [],
                    fees: {},
                    ads: { perChain: {} },
                    walletMode: 'full',
                };
            },
            async put() {},
        },
    };
    const sdk = sdkFor(chainId);
    const approvals = [];
    const host = createBackgroundHost({
        vault,
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: {
            signAction: async (request) => {
                approvals.push(request);
                return { approved: false };
            },
        },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return { host, approvals, source, descriptor };
}

async function approvalFromHandler(ctx, amountKey) {
    const tick = tickerFor(ctx.descriptor.id);
    const request = {
        origin: ORIGIN,
        chainId: ctx.descriptor.id,
        action: 'SEND',
        params: {
            fromAddress: ctx.source,
            toAddress: 'destination',
            asset: tick,
            [amountKey]: amountKey === 'amountRaw' ? '100000000' : '1',
        },
    };
    const response = await ctx.host.handle({ type: 'bridge.signAction', request });
    if (ctx.approvals.length === 0) {
        throw new Error(response.error?.message || 'handler did not open approval');
    }
    return ctx.approvals.at(-1);
}

afterEach(cleanup);

describe.skipIf(!installed)('website coin payment through handler, SDK pre-flight, and approval', () => {
    it.each([
        'bitcoin-regtest',
        'litecoin-regtest',
        'dogecoin-regtest',
    ])('does not pre-flight either %s request form as a token SEND', async (chainId) => {
        const ctx = harness(chainId);
        const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => {});
        const resolveApproval = vi.fn(async () => ({ approved: true }));
        const preflightCalls = vi.fn(async (request) => {
            const response = await ctx.host.handle({ type: 'action.preflight', request });
            if (!response.ok) throw new Error(response.error?.message || 'pre-flight failed');
            return response.result;
        });
        const direct = await preflightCalls({
            chainId,
            actionString: `SEND|0|${tickerFor(chainId)}|1|destination`,
            source: ctx.source,
            mode: 'report',
        });
        expect(direct.verdict).toBe('fail');
        expect(direct.findings.some((finding) => /TICK.*unknown/i.test(finding.message))).toBe(true);

        injectApprovalAdapter({
            listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
            fetchApproval: async () => null,
            resolveApproval,
            getAddressBalances: async () => ({
                native: { tick: tickerFor(chainId), divisibility: 8, quantity: '500000000' },
                tokens: [],
            }),
            getTokenInfo: async () => null,
            getAddressesByChain: async () => ({ [chainId]: [{ address: ctx.source }] }),
            getSettings: async () => ({ walletMode: 'full' }),
            parsePsbt: async () => { throw new Error('not used'); },
            requoteNativeFee: async () => { throw new Error('bare payment must not be quoted'); },
            preflight: preflightCalls,
            describeAction: async () => ({ summary: 'Send coin.', details: [], warnings: [] }),
            parseCoSign: async () => { throw new Error('not used'); },
        });

        for (const amountKey of ['amount', 'amountRaw']) {
            const approval = await approvalFromHandler(ctx, amountKey);
            expect(approval.payload.actionString).toBe(`SEND|0|${tickerFor(chainId)}|1|destination`);
            render(<SignApproval id={`${chainId}-${amountKey}`} kind="signAction" payload={approval} onReject={() => {}} />);
            expect(await screen.findByTestId('confirm-sentence')).toHaveTextContent('Send coin');
            fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
            expect(screen.queryByText('This will fail')).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
            await waitFor(() => expect(resolveApproval).toHaveBeenCalledWith(
                `${chainId}-${amountKey}`,
                expect.objectContaining({ approved: true, walletId: 'wallet-1', password: 'pw' }),
            ));
            cleanup();
        }
        await waitFor(() => expect(preflightCalls).toHaveBeenCalledTimes(1));
        expect(resolveApproval).toHaveBeenCalledTimes(2);
        closeWindow.mockRestore();
    }, 30_000);
});
