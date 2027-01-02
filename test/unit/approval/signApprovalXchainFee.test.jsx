// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// A website's transaction without a coin fee payment. Where the chain's servers
// take XCHAIN, the approval shows the XCHAIN fee and checks that lane; anywhere
// else it asks and shows what it did before.

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { FEE_DESTINATION_BY_CHAIN } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { clearFeeScheduleCache } from '../../../packages/core/src/shared/utils/feeScheduleCache.js';

vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({}),
    getAddressesByChain: async () => ({}),
    getAddressBalances: async () => null,
    getTokenInfo: async () => null,
    parsePsbt: vi.fn(),
    resolveApproval: vi.fn(async () => ({ approved: true })),
    requoteNativeFee: vi.fn(),
    preflight: vi.fn(),
    describeAction: vi.fn(async () => ({ summary: 'Create the token NEWTICK.', details: [], warnings: [] })),
    parseCoSign: async () => null,
}));
vi.stubGlobal('React', React);

const { SignApproval } = await import('../../../packages/core/src/shared/approval/SignApproval.jsx');
const { ADAPTER_METHODS, injectApprovalAdapter } = await import('../../../packages/core/src/shared/approval/adapter.js');
const messaging = await import('../../../packages/core/src/shared/approval/index.js');

const COIN_CHAINS = ['litecoin-mainnet', 'dogecoin-mainnet'];
const CHAINS = ['bitcoin-mainnet', ...COIN_CHAINS];
const YES = { gasSchedule: { ISSUE: 1 }, xchainFeeAccepted: true };
const SILENT = { gasSchedule: { ISSUE: 1 } };

function site(chainId, { schedule, pays = false, action = 'ISSUE', quote, report } = {}) {
    const getFeeSchedule = vi.fn(async () => schedule);
    injectApprovalAdapter({
        ...Object.fromEntries(ADAPTER_METHODS.map((name) => [name, async () => null])),
        ...(schedule === undefined ? {} : { getFeeSchedule }),
    });
    messaging.parsePsbt.mockResolvedValue({
        decomposed: {
            inputs: [{ address: 'signer', value: 1_000_000 }],
            outputs: [
                { address: 'signer', value: 900_000 },
                ...(pays ? [{ address: FEE_DESTINATION_BY_CHAIN[chainId], value: 90_000 }] : []),
            ],
        },
        action: { actionString: `${action}|0|NEWTICK`, action, version: 0 },
        actionDecodeReason: null,
    });
    messaging.requoteNativeFee.mockImplementation(async ({ feeMode }) => (quote ? quote(feeMode) : {
        supported: true, valid: true, xchainFee: '0.50000000', requiredFeeSats: 90_000,
        feeDestination: FEE_DESTINATION_BY_CHAIN[chainId],
    }));
    messaging.preflight.mockResolvedValue(report || { verdict: 'pass', findings: [], unverified: [] });
    render(<SignApproval id={`site-${chainId}`} kind="signPsbt" onReject={() => {}}
        payload={{ chainId, payload: { psbtHex: '70736274ff' } }} />);
    return { getFeeSchedule };
}

const protocolFee = () => screen.queryByTestId('confirm-fee-protocol');
const lanes = () => messaging.preflight.mock.calls.map(([o]) => o.feeMode);
const checked = () => waitFor(() => expect(messaging.preflight).toHaveBeenCalled());

beforeEach(() => clearFeeScheduleCache());
afterEach(() => { cleanup(); vi.clearAllMocks(); });
afterAll(() => vi.unstubAllGlobals());

describe('a website transaction without a coin fee payment', () => {
    it.each(CHAINS)('%s: shows the XCHAIN fee and checks that lane where XCHAIN is taken', async (chainId) => {
        site(chainId, { schedule: YES });
        await waitFor(() => expect(protocolFee()).toHaveTextContent('0.5 XCHAIN'));
        await checked();
        expect(lanes().at(-1)).toBe('xchain');
        expect(messaging.requoteNativeFee).toHaveBeenCalledTimes(1);
    });

    for (const chainId of CHAINS) {
        it.each([['silent server', SILENT], ['no answer', null], ['a shell without the route', undefined]])(
            `${chainId}: %s changes nothing`, async (_name, schedule) => {
                site(chainId, { schedule });
                await checked();
                expect(lanes().every((lane) => lane === undefined)).toBe(true);
                expect(protocolFee()).toBeNull();
                expect(messaging.requoteNativeFee.mock.calls[0][0]).not.toHaveProperty('feeMode');
            },
        );
        it(`${chainId}: a coin payment stays checked as coin`, async () => {
            const { getFeeSchedule } = site(chainId, { schedule: YES, pays: true });
            await checked();
            expect(lanes().at(-1)).toBe('native');
            expect(protocolFee()).toBeNull();
            expect(getFeeSchedule).not.toHaveBeenCalled();
        });
    }

    it.each(COIN_CHAINS)('%s: a contract call is priced for the XCHAIN lane', async (chainId) => {
        site(chainId, {
            schedule: YES, action: 'EXECUTE',
            quote: (feeMode) => ({ supported: true, valid: null, xchainFee: feeMode === 'xchain' ? '0.1' : '0.7' }),
        });
        await waitFor(() => expect(protocolFee()).toHaveTextContent('0.1 XCHAIN'));
    });

    it('prefers the figure of the check, which ran for this lane', async () => {
        site('dogecoin-mainnet', {
            schedule: YES, report: { verdict: 'pass', findings: [], unverified: [], quote: { xchainFee: '0.25000000' } },
        });
        await waitFor(() => expect(protocolFee()).toHaveTextContent('0.25 XCHAIN'));
    });

    it('says the fee is not known when it could not be priced, and shows none for a free action', async () => {
        site('dogecoin-mainnet', { schedule: YES, quote: () => { throw new Error('offline'); } });
        await waitFor(() => expect(protocolFee()).toHaveTextContent('Not known yet'));
        expect(lanes().at(-1)).toBe('xchain');
        cleanup(); vi.clearAllMocks();
        site('dogecoin-mainnet', { schedule: YES, action: 'BROADCAST', quote: () => ({ supported: true, valid: true, xchainFee: '0.00000000' }) });
        await checked();
        expect(protocolFee()).toBeNull();
    });
});
