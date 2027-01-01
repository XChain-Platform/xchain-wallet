// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Create Token on the three chains, against servers that do and do not take
// the protocol fee from an XCHAIN balance: what the form offers, what it sends
// to be composed, and what the confirm page says.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { IssueTokenForm } from '../../../packages/core/src/shared/routes/IssueTokenForm.jsx';
import { __clearFeeScheduleCache } from '../../../packages/core/src/shared/hooks/useFeeSchedule.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAINS = [
    ['bitcoin-mainnet', 'BTC', 'bc1qexampleexampleexampleexampleexampleex'],
    ['litecoin-mainnet', 'LTC', 'ltc1qexampleexampleexampleexampleexamplee'],
    ['dogecoin-mainnet', 'DOGE', 'DExampleExampleExampleExampleExample'],
];
const QUOTE = { supported: true, valid: true, xchainFee: '0.50000000', requiredFeeSats: 5_000_000 };
const SHORT = {
    verdict: 'fail',
    findings: [{
        code: 'DRYRUN_INVALID', severity: 'error', overridable: true,
        message: 'The network reports this will fail: insufficient funds (FEE)',
        data: { status: 'invalid: insufficient funds (FEE)' },
    }],
};

function mount([chainId, , address], schedule, { preflight = { verdict: 'pass', findings: [] } } = {}) {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [chainId]: [{ id: 'a1', address, publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }],
        }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        listContacts: vi.fn().mockResolvedValue([]),
        getFeeSchedule: vi.fn().mockResolvedValue(schedule),
        quoteProtocolFee: vi.fn().mockResolvedValue(QUOTE),
        composeForConfirm: vi.fn(async ({ encoderOpts }) => {
            const coin = encoderOpts?.payFeeInNativeCoin === true;
            return {
                psbt: 'aa00', encoding: 'psbt', actionString: 'ISSUE|0|NEWTICK', action: 'ISSUE', version: 0,
                payFeeInNativeCoin: coin, xchainFeeChosen: encoderOpts?.payFeeInNativeCoin === false,
                quote: coin ? { requiredFeeSats: 5_000_000 } : null, protocolFeeSats: coin ? 5_000_000 : 0,
                xchainFee: coin ? null : '0.50000000', networkFeeSats: 1000,
            };
        }),
        preflight: vi.fn().mockResolvedValue(preflight),
        issueToken: vi.fn().mockResolvedValue({ txid: 'ab'.repeat(32) }),
    };
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    render(<MessagingProvider shell="web" messaging={messaging}><IssueTokenForm walletId="w" onBack={() => {}} /></MessagingProvider>);
    return messaging;
}

async function openFees(ticker) {
    const header = await screen.findByRole('button', { name: /^Speed and Fees/ });
    if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header);
    return screen.findByRole('switch', { name: `Pay protocol fee in ${ticker}` });
}

async function review() {
    fireEvent.change(await screen.findByLabelText('Ticker'), { target: { value: 'NEWTICKER' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Max supply' }), { target: { value: '1000' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Issue Token' }));
    return screen.findByTestId('confirm-modal');
}

beforeEach(() => __clearFeeScheduleCache());
afterEach(() => { cleanup(); resetWalletModes(); });

describe('Create Token against servers that do not offer XCHAIN', () => {
    const schedule = { gasSchedule: { ISSUE: 1 }, gasPrice: '1' };
    for (const chain of CHAINS) {
        it.each([['without the field', schedule], ['with no answer', null]])(`${chain[0]} ${'%s'} is as before`, async (_n, answer) => {
            const messaging = mount(chain, answer);
            const fee = await openFees(chain[1]);
            await waitFor(() => expect(messaging.getFeeSchedule).toHaveBeenCalled());
            const btc = chain[1] === 'BTC';
            expect(fee.checked).toBe(!btc);
            expect(fee.disabled).toBe(!btc);
            await review();
            expect(messaging.composeForConfirm.mock.calls[0][0].encoderOpts.payFeeInNativeCoin).toBe(btc ? undefined : true);
            await waitFor(() => expect(messaging.preflight).toHaveBeenCalled());
            expect(messaging.preflight.mock.calls.every(([o]) => o.feeMode === (btc ? undefined : 'native'))).toBe(true);
            expect(messaging.getFeeSchedule).toHaveBeenCalledTimes(1);
        });
    }
});

describe('Create Token against servers that take XCHAIN', () => {
    const schedule = { gasSchedule: { ISSUE: 1 }, gasPrice: '1', xchainFeeAccepted: true };

    it.each(CHAINS.slice(1))('%s opens with coin on and lets the user switch to XCHAIN', async (...chain) => {
        const messaging = mount(chain, schedule);
        const fee = await openFees(chain[1]);
        await waitFor(() => expect(fee.disabled).toBe(false));
        expect(fee.checked).toBe(true);
        fireEvent.click(fee);
        expect(fee.checked).toBe(false);

        const modal = await review();
        expect(messaging.composeForConfirm.mock.calls[0][0].encoderOpts).toMatchObject({ payFeeInNativeCoin: false });
        await waitFor(() => expect(messaging.preflight).toHaveBeenCalled());
        expect(messaging.preflight.mock.calls.every(([o]) => o.feeMode === 'xchain')).toBe(true);
        await waitFor(() => expect(modal).toHaveTextContent('0.5 XCHAIN'));
        expect(modal).not.toHaveTextContent(`0.05 ${chain[1]}`);

        fireEvent.click(screen.getByTestId('confirm-approve'));
        await waitFor(() => expect(messaging.issueToken).toHaveBeenCalled());
        expect(messaging.issueToken.mock.calls[0][0].payFeeInNativeCoin).toBe(false);
    });

    it.each(CHAINS.slice(1))('%s pays in coin when the user changes nothing', async (...chain) => {
        const messaging = mount(chain, schedule);
        const fee = await openFees(chain[1]);
        await waitFor(() => expect(fee.disabled).toBe(false));
        const modal = await review();
        expect(messaging.composeForConfirm.mock.calls[0][0].encoderOpts.payFeeInNativeCoin).toBe(true);
        await waitFor(() => expect(modal).toHaveTextContent(`0.05 ${chain[1]}`));
        expect(modal).not.toHaveTextContent('0.5 XCHAIN');
    });

    it('says the same on every chain when the payer has too little XCHAIN', async () => {
        const said = [];
        for (const chain of CHAINS) {
            __clearFeeScheduleCache();
            const messaging = mount(chain, schedule, { preflight: SHORT });
            const fee = await openFees(chain[1]);
            if (chain[1] !== 'BTC') {
                await waitFor(() => expect(fee.disabled).toBe(false));
                fireEvent.click(fee);
            }
            await review();
            const status = await screen.findByTestId('confirm-status');
            await waitFor(() => expect(status).toHaveAttribute('data-state', 'fail'));
            await screen.findByTestId('ack-DRYRUN_INVALID');
            said.push(status.textContent);
            fireEvent.click(screen.getByTestId('confirm-approve'));
            expect(await screen.findByTestId('confirm-blocked')).toBeInTheDocument();
            expect(messaging.issueToken).not.toHaveBeenCalled();
            cleanup();
        }
        expect(said[0]).toMatch(/insufficient funds/);
        expect(new Set(said).size).toBe(1);
    });
});
