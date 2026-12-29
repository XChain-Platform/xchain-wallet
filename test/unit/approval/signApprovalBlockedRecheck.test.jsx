// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

import React from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const approvalMocks = vi.hoisted(() => ({ preflight: vi.fn() }));

vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({ formatNativeFee: () => null }),
}));

vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({ walletMode: 'full' }),
    getAddressesByChain: async () => ({
        'bitcoin-mainnet': [{ address: 'bc1qsourceaddress' }],
    }),
    getAddressBalances: async () => ({
        native: { tick: 'BTC', divisibility: 8, quantity: '1000000' },
        tokens: [{ tick: 'ABC', divisibility: 0, quantity: '10000' }],
    }),
    getTokenInfo: async () => null,
    parsePsbt: async () => { throw new Error('not used'); },
    parseCoSign: async () => { throw new Error('not used'); },
    requoteNativeFee: async () => null,
    resolveApproval: vi.fn(async () => ({ approved: true })),
    describeAction: vi.fn(async () => ({
        summary: 'Send 1000 ABC to bc1qrecipientaddress.',
        details: [],
        warnings: [],
    })),
    preflight: approvalMocks.preflight,
}));

vi.stubGlobal('React', React);

const { SignApproval } = await import(
    '../../../packages/core/src/shared/approval/SignApproval.jsx'
);

const OLD_ACTION = 'SEND|1|ABC|1000|bc1qrecipientaddress';
const NEW_ACTION = 'SEND|1|ABC|2000|bc1qrecipientaddress';
const failedReport = {
    verdict: 'fail',
    findings: [{
        code: 'BALANCE_INSUFFICIENT',
        severity: 'error',
        overridable: false,
        message: 'The action would exceed the available balance.',
    }],
    unverified: [],
};
const clearReport = { verdict: 'pass', findings: [], unverified: [] };

function propsFor(actionString) {
    return {
        id: 'blocked-recheck',
        kind: 'signAction',
        payload: {
            origin: 'https://app.example/request',
            chainId: 'bitcoin-mainnet',
            action: 'SEND',
            actionString,
            payload: {
                from: { address: 'bc1qsourceaddress' },
                TICK: 'ABC',
                AMOUNT: actionString === OLD_ACTION ? '1000' : '2000',
                DESTINATION: 'bc1qrecipientaddress',
            },
        },
        onReject: () => {},
    };
}

afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
    cleanup();
    approvalMocks.preflight.mockReset();
});

describe('SignApproval blocked feedback during a preflight recheck', () => {
    it('keeps the tapped blocker visible while checking, then shows the current blocker', async () => {
        let settleRecheck;
        const recheck = new Promise((resolve) => { settleRecheck = resolve; });
        approvalMocks.preflight.mockImplementation(({ actionString }) => (
            actionString === OLD_ACTION ? Promise.resolve(failedReport) : recheck
        ));

        const { rerender } = render(<SignApproval {...propsFor(OLD_ACTION)} />);
        await screen.findByText('9,000 ABC');
        await waitFor(() => {
            expect(screen.getByTestId('confirm-status')).toHaveAttribute('data-tone', 'danger');
        });

        fireEvent.click(screen.getByTestId('confirm-approve'));
        expect(screen.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'fails');

        rerender(<SignApproval {...propsFor(NEW_ACTION)} />);
        expect(screen.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'fails');

        await act(async () => { settleRecheck(clearReport); });
        await waitFor(() => {
            expect(screen.getByTestId('confirm-blocked')).toHaveAttribute(
                'data-reason',
                'credentials',
            );
        });
    });
});
