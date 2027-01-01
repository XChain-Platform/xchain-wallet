// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// The wallet builds a site's action itself and pays its protocol fee in coin
// wherever coin is the default, so the check is asked about exactly that.

import React from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { createWebApprovalAdapter } from '../../../packages/web/src/approvalAdapter.js';

const SIGNER = 'signeraddress';
vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({}),
    getAddressesByChain: async () => ({}),
    getAddressBalances: async () => null,
    getTokenInfo: async () => null,
    parsePsbt: vi.fn(),
    resolveApproval: vi.fn(async () => ({ approved: true })),
    requoteNativeFee: vi.fn(async () => ({ supported: true, valid: true, requiredFeeSats: 90_000 })),
    preflight: vi.fn(async () => ({ verdict: 'pass', findings: [], unverified: [] })),
    describeAction: vi.fn(async () => ({ summary: 'Create the token NEWTICK.', details: [], warnings: [] })),
    parseCoSign: async () => null,
}));
vi.stubGlobal('React', React);

const { SignApproval } = await import('../../../packages/core/src/shared/approval/SignApproval.jsx');
const messaging = await import('../../../packages/core/src/shared/approval/index.js');

async function checkedLanes(chainId) {
    render(<SignApproval id={`action-${chainId}`} kind="signAction" onReject={() => {}}
        payload={{
            chainId,
            action: 'ISSUE',
            payload: { from: { address: SIGNER }, actionString: 'ISSUE|0|NEWTICK', TICK: 'NEWTICK' },
        }} />);
    await screen.findByText('Create the token NEWTICK.');
    await waitFor(() => expect(messaging.preflight).toHaveBeenCalled());
    return messaging.preflight.mock.calls.map(([asked]) => asked);
}

const answerChange = (changePending) => injectApprovalAdapter({ ...createWebApprovalAdapter(async () => null), changePending });

afterEach(() => { cleanup(); vi.useRealTimers(); answerChange(undefined); vi.clearAllMocks(); });
afterAll(() => vi.unstubAllGlobals());

describe('the fee a site action is checked with', () => {
    it.each(['litecoin-mainnet', 'dogecoin-mainnet'])('%s: names the coin payment the wallet will make', async (chainId) => {
        const asked = await checkedLanes(chainId);
        expect(asked.every(({ feeMode }) => feeMode === 'native')).toBe(true);
    });

    it('names it again on the review that opens after a wait for change', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        let pending = true;
        answerChange(async () => ({ changePending: pending }));
        await checkedLanes('litecoin-mainnet');
        await screen.findByTestId('change-wait');
        const before = messaging.preflight.mock.calls.length;
        pending = false;
        await act(() => vi.advanceTimersByTimeAsync(15_000));
        expect(screen.queryByTestId('change-wait')).toBeNull();
        await waitFor(() => expect(messaging.preflight.mock.calls.length).toBeGreaterThan(before));
        for (const [asked] of messaging.preflight.mock.calls) expect(asked.feeMode).toBe('native');
    });

    it('bitcoin-mainnet: asks as before, without naming a way to pay', async () => {
        const asked = await checkedLanes('bitcoin-mainnet');
        for (const request of asked) expect(request).not.toHaveProperty('feeMode');
    });
});
