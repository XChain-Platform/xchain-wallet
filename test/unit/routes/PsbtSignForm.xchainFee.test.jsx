// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// A pasted transaction shows and checks the way it pays its protocol fee, as
// its own outputs tell it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PsbtSignForm } from '../../../packages/core/src/shared/routes/PsbtSignForm.jsx';
import { FEE_DESTINATION_BY_CHAIN } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { clearFeeScheduleCache } from '../../../packages/core/src/shared/utils/feeScheduleCache.js';

const PSBT = '70736274ff01020304';
const YES = { gasSchedule: { ISSUE: 1 }, xchainFeeAccepted: true };
const SILENT = { gasSchedule: { ISSUE: 1 } };
const QUOTE = { supported: true, valid: true, xchainFee: '0.50000000', requiredFeeSats: 90_000 };

async function review(chainId, { schedule = YES, pays = false, quote = QUOTE, action = true } = {}) {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [chainId]: [{ id: 'own', address: 'own-address', publicKey: '02aa', derivationPath: 'm/0', source: 'hd' }],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        parsePsbtRequest: vi.fn().mockResolvedValue({
            decomposed: {
                inputs: [{ address: 'own-address', value: 1_000_000, prevTxHash: '11'.repeat(32), prevTxIndex: 0 }],
                outputs: [
                    { address: 'own-address', value: 900_000 },
                    ...(pays ? [{ address: FEE_DESTINATION_BY_CHAIN[chainId], value: 90_000 }] : []),
                ],
            },
            action: action ? {
                actionString: 'ISSUE|0|NEWTICK', action: 'ISSUE', version: 0, summary: 'Create the token NEWTICK.', details: [], warnings: [],
            } : null,
            actionDecodeReason: action ? null : 'NO_OP_RETURN',
        }),
        requoteNativeFee: vi.fn(async () => ({ ...quote, feeDestination: FEE_DESTINATION_BY_CHAIN[chainId] })),
        getFeeSchedule: vi.fn(async () => schedule),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [], unverified: [] }),
        checkInputLiveness: vi.fn().mockResolvedValue({ verdict: 'live', spent: [], unknown: [] }),
    };
    const messaging = new Proxy(target, {
        get: (value, property) => (property in value ? value[property] : vi.fn().mockResolvedValue({})),
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <PsbtSignForm walletId="wallet" onBack={() => {}} />
        </MessagingProvider>,
    );
    await screen.findByRole('button', { name: /Network: /, hidden: true });
    fireEvent.change(screen.getByLabelText('Unsigned transaction code'), { target: { value: PSBT } });
    await screen.findAllByTestId('psbt-sign-output');
    fireEvent.click(screen.getByRole('button', { name: /^Sign transaction$/i }));
    await waitFor(() => expect(screen.getByTestId('confirm-approve')).toBeEnabled());
    return target;
}

const protocolFee = () => screen.queryByTestId('confirm-fee-protocol');
const lanes = (target) => target.preflight.mock.calls.map(([asked]) => asked.feeMode);

beforeEach(() => clearFeeScheduleCache());
afterEach(cleanup);

describe('the protocol fee of a pasted transaction', () => {
    it.each(['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'])(
        '%s: shows the XCHAIN fee and checks that lane where XCHAIN is taken', async (chainId) => {
            const target = await review(chainId);
            await waitFor(() => expect(protocolFee()).toHaveTextContent('0.5 XCHAIN'));
            expect(lanes(target)).toEqual(['xchain']);
        },
    );

    it.each(['litecoin-mainnet', 'dogecoin-mainnet'])('%s: a coin payment is checked as coin', async (chainId) => {
        const target = await review(chainId, { pays: true });
        expect(lanes(target)).toEqual(['native']);
        expect(protocolFee()).toBeNull();
        expect(target.getFeeSchedule).not.toHaveBeenCalled();
    });

    it.each([['a silent server', SILENT], ['no answer', null]])('%s changes nothing', async (_name, schedule) => {
        const target = await review('dogecoin-mainnet', { schedule });
        expect(lanes(target)).toEqual([undefined]);
        expect(protocolFee()).toBeNull();
    });

    it('says the fee is not known when it could not be priced, and shows none for a free action', async () => {
        await review('dogecoin-mainnet', { quote: {} });
        await waitFor(() => expect(protocolFee()).toHaveTextContent('Not known yet'));
        cleanup();
        await review('dogecoin-mainnet', { quote: { ...QUOTE, xchainFee: '0.00000000' } });
        expect(protocolFee()).toBeNull();
    });

    it('asks for no fee when there is no action to pay for', async () => {
        const target = await review('dogecoin-mainnet', { action: false });
        expect(target.requoteNativeFee).not.toHaveBeenCalled();
        expect(target.preflight).not.toHaveBeenCalled();
    });
});
