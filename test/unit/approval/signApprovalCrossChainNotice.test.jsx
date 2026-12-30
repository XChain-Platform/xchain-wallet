// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { batchStepDetails } from '../../helpers/batchStepDetails.js';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { XChainSDK } from 'xchain-sdk';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';
import { CROSS_CHAIN_OFFER_STATUS } from '../../../packages/core/src/flows/walletPreflightPolicy.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import { memCollection } from '../background/_addressesByChainFixture.js';

const SOURCE = 'source-address';
const NETWORKS = [
    ['bitcoin-mainnet', 'BTC', 'BTC', 'LTC'],
    ['bitcoin-testnet', 'TBTC', 'BTC', 'LTC'],
    ['litecoin-mainnet', 'LTC', 'LTC', 'BTC'],
    ['litecoin-testnet', 'TLTC', 'LTC', 'BTC'],
    ['dogecoin-mainnet', 'DOGE', 'DOGE', 'BTC'],
    ['dogecoin-testnet', 'TDOGE', 'DOGE', 'BTC'],
];

const trade = (giveCoin, getCoin) => `ORDER|0|${giveCoin}|JDOG|1||${getCoin}|XCHAIN|2|||99999999`;

function sdkFor(chainId, explorerCoin, verdict) {
    const sdk = new XChainSDK({ network: chainId, preflight: 'report' });
    Object.defineProperty(sdk, 'explorer', { value: {
        coin: explorerCoin,
        getPreflight: async () => ({ blockIndex: CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS[chainId], ...verdict }),
        getToken: async (tick) => ({ tick, decimals: 8 }),
        getBalances: async () => ({ data: [{ tick: 'JDOG', quantity: '500' }], total: 1 }),
    }, configurable: true });
    return sdk;
}

function hostFor(sdk) {
    return createBackgroundHost({
        vault: {
            wallets: memCollection(),
            accounts: memCollection(),
            addresses: memCollection(),
            signers: memCollection(),
            pendingTxs: memCollection(),
            settings: {
                async get() { return { schemaVersion: 1, fees: {}, ads: { perChain: {} } }; },
                async put() {},
            },
        },
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
}

function openRequest({ chainId, explorerCoin, action, actionString, verdict }) {
    const host = hostFor(sdkFor(chainId, explorerCoin, verdict));
    const preflight = vi.fn(async (request) => {
        const response = await host.handle({ type: 'action.preflight', request });
        if (!response.ok) throw new Error(response.error?.message || 'pre-flight failed');
        return response.result;
    });
    injectApprovalAdapter({
        listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
        fetchApproval: async () => null,
        resolveApproval: async () => ({ approved: true }),
        getAddressBalances: async () => ({
            native: { tick: explorerCoin, divisibility: 8, quantity: '500000000' }, tokens: [],
        }),
        getTokenInfo: async () => null,
        getAddressesByChain: async () => ({ [chainId]: [{ address: SOURCE }] }),
        getSettings: async () => ({ walletMode: 'full' }),
        parsePsbt: async () => { throw new Error('not used'); },
        parseCoSign: async () => { throw new Error('not used'); },
        requoteNativeFee: async () => ({ valid: true, requiredFeeSatsExact: '1000' }),
        preflight,
        describeAction: async () => ({ summary: 'Trade.', details: batchStepDetails(actionString), warnings: [] }),
    });
    render(
        <SignApproval
            id={`${chainId}-${action}`}
            kind="signAction"
            payload={{
                origin: 'https://app.example/request',
                chainId,
                action,
                actionString,
                payload: { from: { address: SOURCE }, requested: { fee: 1500 } },
            }}
            onReject={() => {}}
        />,
    );
    return preflight;
}

async function expectOneNotice(chainId, preflight) {
    await waitFor(
        () => expect(screen.getByTestId('confirm-status')).toHaveAttribute('data-tone', 'danger'),
        { timeout: 10_000 },
    );
    expect(preflight).toHaveBeenCalled();
    const status = screen.getByTestId('confirm-status');
    const place = chainId.endsWith('-mainnet') ? 'on mainnet' : 'on this network';
    expect(status.textContent.match(/Trades between two chains aren't open on [a-z ]+ yet\./g))
        .toEqual([`Trades between two chains aren't open ${place} yet.`]);
    expect(within(status).getAllByRole('checkbox')).toHaveLength(1);
    // The wallet mode and the protocol fee quote load before the check is asked about.
    await waitFor(() => {
        fireEvent.click(screen.getByTestId('confirm-approve'));
        expect(screen.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'signAnyway');
    });
    fireEvent.click(within(status).getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('confirm-approve'));
    expect(screen.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'credentials');
}

afterEach(cleanup);

describe('website trade between two chains at the start height', () => {
    it.each(NETWORKS)('shows one notice for a refused batch command on %s', async (
        chainId, explorerCoin, giveCoin, getCoin,
    ) => {
        const preflight = openRequest({
            chainId,
            explorerCoin,
            action: 'BATCH',
            actionString: `BATCH|0|${trade(giveCoin, getCoin)};${trade(giveCoin, giveCoin)}`,
            verdict: {
                valid: true,
                status: 'valid',
                subCommands: [
                    { position: 0, action: 'ORDER', status: CROSS_CHAIN_OFFER_STATUS },
                    { position: 1, action: 'ORDER', status: 'valid' },
                ],
            },
        });
        await expectOneNotice(chainId, preflight);
    }, 30_000);

    it.each(NETWORKS)('shows one notice for a trade the network accepts on %s', async (
        chainId, explorerCoin, giveCoin, getCoin,
    ) => {
        const preflight = openRequest({
            chainId,
            explorerCoin,
            action: 'ORDER',
            actionString: trade(giveCoin, getCoin),
            verdict: { valid: true, status: 'valid' },
        });
        await expectOneNotice(chainId, preflight);
    }, 30_000);
});
