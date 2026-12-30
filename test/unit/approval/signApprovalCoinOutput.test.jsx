// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// @vitest-environment jsdom

// A coin payment is shown with the address and amount of the output it pays.

import React from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const host = vi.hoisted(() => ({ describeAction: vi.fn() }));
vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({ formatNativeFee: () => null, formatProtocolFee: () => null }),
}));
vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({ walletMode: 'full' }),
    getAddressesByChain: async () => ({ 'bitcoin-mainnet': [{ address: 'bc1qownaddressownaddress' }] }),
    getAddressBalances: async () => { throw new Error('not needed'); },
    getTokenInfo: async () => null,
    parsePsbt: async () => { throw new Error('not needed'); },
    parseCoSign: async () => { throw new Error('not needed'); },
    resolveApproval: async () => ({}),
    requoteNativeFee: async () => null,
    preflight: async () => ({ verdict: 'pass', findings: [], unverified: [] }),
    describeAction: host.describeAction,
}));
vi.stubGlobal('React', React);

const { SignApproval } = await import('../../../packages/core/src/shared/approval/SignApproval.jsx');
const { nativeSendOutput } = await import('../../../packages/core/src/flows/nativePayment.js');

const LAST = 'bc1qlastaddresslastaddress';

host.describeAction.mockImplementation(async ({ params }) => ({
    summary: `Send ${params.AMOUNT} ${params.TICK} to ${params.DESTINATION}.`,
    details: [{ label: 'Amount', value: params.AMOUNT }, { label: 'To', value: params.DESTINATION }],
    warnings: [],
}));

afterEach(cleanup);
afterAll(() => vi.unstubAllGlobals());

function show(action, fields) {
    render(
        <SignApproval
            id="coin-output"
            kind="signAction"
            payload={{
                chainId: 'bitcoin-mainnet',
                action,
                payload: { ...fields, from: { address: 'bc1qownaddressownaddress' }, requested: fields },
            }}
            onReject={() => {}}
        />,
    );
}

describe('SignApproval names the coin output', () => {
    it.each([
        ['upper case', { TICK: 'BTC', AMOUNT: '0.10', DESTINATION: ` ${LAST} ` }, '0.1'],
        ['lower case', { tick: 'btc', amount: '0.25', destination: LAST }, '0.25'],
    ])('with field names in %s', async (_label, fields, amount) => {
        show('SEND', fields);
        await waitFor(() => expect(host.describeAction).toHaveBeenLastCalledWith(expect.objectContaining({
            params: expect.objectContaining({ TICK: 'BTC', AMOUNT: amount, DESTINATION: LAST }),
        })));
        expect(nativeSendOutput({ action: 'SEND', params: fields }, { coin: 'bitcoin' }))
            .toEqual({ address: LAST, value: String(Math.round(Number(amount) * 1e8)) });
        expect(await screen.findByTestId('confirm-sentence')).toHaveTextContent(`Send ${amount} BTC`);
        expect(document.querySelector(`[title="${LAST}"]`)).not.toBeNull();
    });

    it.each([
        ['a token send', 'SEND', { TICK: 'JDOG', AMOUNT: '0.10', DESTINATION: LAST }],
    ])('shows %s as it was sent', async (_label, action, fields) => {
        show(action, fields);
        await waitFor(() => expect(host.describeAction).toHaveBeenLastCalledWith(expect.objectContaining({
            params: expect.objectContaining(fields),
        })));
    });
});
