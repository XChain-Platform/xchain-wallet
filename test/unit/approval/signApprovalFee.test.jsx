// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// @vitest-environment jsdom

import React from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const feeFiat = vi.hoisted(() => ({
    formatNativeFee: vi.fn((amount) => ({
        '0.000015': '~$1.50',
        '0.00002': '~$2.00',
        '0.0000546': '~$5.46',
    }[amount] ?? null)),
    requoteNativeFee: vi.fn(async () => null),
    resolveApproval: vi.fn(async () => ({ approved: true })),
    preflight: vi.fn(async () => ({ verdict: 'pass', findings: [], unverified: [] })),
}));

vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({
        formatNativeFee: feeFiat.formatNativeFee,
        formatProtocolFee: vi.fn(() => null),
    }),
}));

vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({
        walletMode: 'full',
        fiatCurrency: 'USD',
        privacy: { priceDataEnabled: true },
    }),
    getAddressesByChain: async () => ({
        'bitcoin-mainnet': [{ address: 'bc1qownaddressownaddress' }],
        'litecoin-mainnet': [{ address: 'bc1qownaddressownaddress' }],
        'dogecoin-mainnet': [{ address: 'bc1qownaddressownaddress' }],
    }),
    getAddressBalances: async () => { throw new Error('preview not needed'); },
    getTokenInfo: async () => null,
    parsePsbt: async () => { throw new Error('not used by signAction'); },
    resolveApproval: feeFiat.resolveApproval,
    requoteNativeFee: feeFiat.requoteNativeFee,
    preflight: feeFiat.preflight,
    describeAction: vi.fn(async ({ action }) => ({
        summary: action === 'SWEEP' ? 'Sweep this account.' : 'Send 1 BTC.',
        details: [],
        warnings: [],
    })),
    parseCoSign: async () => { throw new Error('not used by signAction'); },
}));

vi.stubGlobal('React', React);

const { SignApproval } = await import(
    '../../../packages/core/src/shared/approval/SignApproval.jsx'
);

function renderAction(action, requested, { chainId = 'bitcoin-mainnet', actionString, payload = {} } = {}) {
    render(
        <SignApproval
            id={`fee-${action}`}
            kind="signAction"
            payload={{
                chainId,
                action,
                payload: {
                    from: { address: 'bc1qownaddressownaddress' },
                    requested,
                    ...payload,
                    ...(actionString ? { actionString } : {}),
                },
            }}
            onReject={() => {}}
        />,
    );
}

afterAll(() => vi.unstubAllGlobals());

afterEach(() => {
    cleanup();
    feeFiat.formatNativeFee.mockClear();
    feeFiat.requoteNativeFee.mockReset();
    feeFiat.requoteNativeFee.mockResolvedValue(null);
    feeFiat.resolveApproval.mockClear();
    feeFiat.preflight.mockClear();
});

describe('SignApproval network fee summary', () => {
    it('shows an exact SEND fee in the native coin with the shared fiat formatter', async () => {
        renderAction('SEND', { fee: 1500, feePerKb: 6000 });

        await screen.findByText('Send 1 BTC.');
        // No Total block (G127 revised 2026-11-16): the fee is one row in the
        // facts card with its fiat value.
        expect(screen.queryByTestId('confirm-total-main')).toBeNull();
        const fee = screen.getByTestId('confirm-fee-network');
        expect(fee).toHaveTextContent('0.000015 BTC ($1.50)');
        expect(fee.closest('[data-testid="confirm-facts"]')).not.toBeNull();
        expect(screen.queryByTestId('sign-approval-fee')).toBeNull();
        expect(feeFiat.formatNativeFee).toHaveBeenCalledWith('0.000015');
    });

    it('names an unknown SWEEP network fee by the site\'s rate, in one row', async () => {
        renderAction('SWEEP', { feePerKb: 12000 });

        await screen.findByText('Sweep this account.');
        expect(screen.getAllByTestId('confirm-fee-network')).toHaveLength(1);
        expect(screen.getByTestId('confirm-fee-network')).toHaveTextContent(/^Set by the site/);
        expect(feeFiat.formatNativeFee).not.toHaveBeenCalled();
    });

    it('names an unknown SEND network fee once', async () => {
        renderAction('SEND', {});

        await screen.findByText('Send 1 BTC.');
        expect(screen.getByTestId('confirm-fee-network')).toHaveTextContent('Set by the site');
        expect(screen.getByTestId('confirm-fee-network')).not.toHaveTextContent('sat/vB');
    });

    it('shows network and dust-rounded protocol fees as separate rows', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({ requiredFeeSats: 2000, dustThresholdSats: 5460 });
        renderAction('SEND', { fee: 1500 }, {
            chainId: 'litecoin-mainnet',
            actionString: 'SEND|0|JDOG|1|destination',
        });

        await screen.findByText('Send 1 BTC.');
        await waitFor(() => expect(screen.getByTestId('confirm-fee-network'))
            .toHaveTextContent('0.000015 LTC ($1.50)'));
        expect(screen.getAllByTestId('confirm-fee-network')).toHaveLength(1);
        expect(screen.getByTestId('confirm-fee-protocol'))
            .toHaveTextContent('0.0000546 LTC ($5.46)');
        expect(screen.getByText('Protocol fee')).toBeTruthy();
        expect(feeFiat.requoteNativeFee).toHaveBeenCalledWith({
            chainId: 'litecoin-mainnet',
            actionString: 'SEND|0|JDOG|1|destination',
            source: 'bc1qownaddressownaddress',
        });
    });

    it('shows the protocol fee for a generic website action with no site network fee', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({ requiredFeeSatsExact: '2000', dustThresholdSats: 100000 });
        renderAction('ISSUE', {}, {
            chainId: 'dogecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        await waitFor(() => expect(screen.getByTestId('confirm-fee-protocol'))
            .toHaveTextContent('0.001 DOGE'));
        expect(screen.queryByTestId('confirm-fee-network')).toBeNull();
    });

    it('shows the mandatory quote failure only once after an approval attempt', async () => {
        feeFiat.requoteNativeFee.mockRejectedValue(new Error('offline'));
        renderAction('ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        const message = "The protocol fee couldn't be checked. Try again.";
        expect(await screen.findByText(message)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Approve' })).not.toBeDisabled();
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        expect(screen.getAllByText(message)).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        expect(screen.queryByTestId('confirm-blocked')).toBeNull();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
    });

    it('keeps Approve enabled and answers a tap while the mandatory quote is loading', async () => {
        let finishQuote;
        feeFiat.requoteNativeFee.mockImplementation(() => new Promise((resolve) => {
            finishQuote = resolve;
        }));
        renderAction('ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        const approve = screen.getByRole('button', { name: 'Approve' });
        expect(approve).not.toBeDisabled();
        await waitFor(() => expect(finishQuote).toBeTypeOf('function'));
        fireEvent.click(approve);
        expect(await screen.findByText(
            'The wallet is still checking the protocol fee. Try again when the check finishes.',
        )).toBeTruthy();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
        finishQuote({ requiredFeeSats: 2000, dustThresholdSats: 5460 });
        await waitFor(() => expect(approve).not.toBeDisabled());
    });

    it('uses the standard spaced notice action for Check Again', async () => {
        feeFiat.requoteNativeFee.mockRejectedValue(new Error('offline'));
        renderAction('ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        const retry = await screen.findByRole('button', { name: 'Check Again' });
        expect(retry.className).toMatch(/recovery/);
        expect(retry.closest('[data-testid="protocol-fee-unavailable"]')).toBeTruthy();
    });

    it.each([
        ['lock busy', {
            valid: false,
            busy: true,
            retryable: true,
            retryAfterMs: 0,
            error: 'fee quote busy (the indexer is processing a block; waited 3000ms for the database transaction lock); retry shortly',
        }, "The network is busy and couldn't check this yet. Nothing was sent. Try again in a few seconds.", 2],
        ['admission busy', {
            valid: false,
            busy: true,
            retryable: true,
            retryAfterMs: 0,
            error: 'fee quote busy (8 quotes already pending); retry shortly',
        }, "The network is busy and couldn't check this yet. Nothing was sent. Try again in a few seconds.", 2],
        ['stale price', {
            supported: true,
            valid: false,
            xchainFee: null,
            error: 'no current oracle price for LTC/USD (missing or stale beyond 1800s)',
        }, "The protocol fee couldn't be checked. Try again.", 1],
        ['no verdict', {
            valid: null,
            retryable: true,
            noVerdict: true,
            status: null,
            validated: false,
            xchainFee: null,
            blockIndex: 100,
            blockTime: 200,
            error: 'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly',
        }, "The protocol fee couldn't be checked. Try again.", 1],
    ])('treats the indexer %s answer as a failed check with retry', async (label, answer, message, calls) => {
        feeFiat.requoteNativeFee.mockResolvedValue(answer);
        const isBusy = label.includes('busy');
        renderAction(isBusy ? 'EXECUTE' : 'ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: isBusy ? 'EXECUTE|0|7|run' : 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        expect(await screen.findByText(message)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Approve' })).not.toBeDisabled();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
        expect(feeFiat.requoteNativeFee).toHaveBeenCalledTimes(calls);
    });

    it('does not retry Busy for another website action kind', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            valid: false,
            busy: true,
            retryable: true,
            retryAfterMs: 0,
            error: 'fee quote busy; retry shortly',
        });
        renderAction('ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        expect(await screen.findByText("The protocol fee couldn't be checked. Try again.")).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Approve' })).not.toBeDisabled();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
        expect(feeFiat.requoteNativeFee).toHaveBeenCalledOnce();
    });

    it.each([
        ['invalid oracle price for LTC/USD', /^The LTC fee price is temporarily unavailable/],
        ['dry-run produced no status', /dry-run produced no status/],
    ])('stops a Litecoin website call when the answer is: %s', async (error, words) => {
        feeFiat.requoteNativeFee.mockResolvedValue({ supported: true, valid: false, error });
        renderAction('EXECUTE', {}, { chainId: 'litecoin-mainnet', actionString: 'EXECUTE|0|7|run' });
        expect(await screen.findByTestId('protocol-fee-unavailable')).toHaveTextContent(words);
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
    });

    const NO_VERDICT = {
        supported: true,
        valid: null,
        retryable: true,
        noVerdict: true,
        status: null,
        validated: false,
        xchainFee: null,
        retryAfterMs: 0,
        error: 'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly',
    };
    const TOO_HEAVY = {
        supported: true, staticQuote: true, validated: false, valid: false, xchainFee: null,
        error: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)',
    };
    const NOT_PUBLISHED = {
        supported: true, valid: false, status: 'invalid: contract (not active)', error: 'invalid: contract (not active)',
    };
    const DEPLOY_STRING = 'DEPLOY|0|Y29kZQ==|100000';
    const CALL_STRING = 'EXECUTE|0|7|run';
    const CALL_BATCH_STRING = 'BATCH|0|DEPOSIT|0|7|XCHAIN|1;EXECUTE|0|7|run';

    it.each(['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'].flatMap((chainId) => [
        [chainId, 'DEPLOY', DEPLOY_STRING, TOO_HEAVY, 'This contract is too heavy for the network to load'],
        [chainId, 'EXECUTE', CALL_STRING, NOT_PUBLISHED, "This contract can't be called because its publish didn't complete"],
    ]))('blocks a %s website %s request on a final refusal', async (chainId, action, actionString, answer, words) => {
        feeFiat.requoteNativeFee.mockResolvedValue(answer);
        renderAction(action, {}, { chainId, actionString });

        expect(await screen.findByText(new RegExp(words))).toBeTruthy();
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
    });

    it('stops a Litecoin website batch holding a call', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            supported: false, action: 'BATCH', coin: 'LTC', denied: true, valid: false, deniedSubAction: 'EXECUTE',
            error: 'native fee quote not supported for BATCH with a EXECUTE sub-command (the public quote cannot safely run it)',
        });
        renderAction('BATCH', {}, { chainId: 'litecoin-mainnet', actionString: CALL_BATCH_STRING });
        expect(await screen.findByTestId('protocol-fee-unavailable')).toHaveTextContent(/contract call/i);
    });

    it('says busy when a coin-paid website call gets no verdict', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue(NO_VERDICT);
        renderAction('EXECUTE', {}, { chainId: 'litecoin-mainnet', actionString: CALL_STRING });
        expect(await screen.findByText(/^The network is busy and couldn't check this yet/)).toBeTruthy();
        expect(feeFiat.requoteNativeFee).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['priced publish', 'DEPLOY', DEPLOY_STRING, {
            supported: true, staticQuote: true, validated: false, valid: null, error: null, xchainFee: '1.01303000',
            requiredFeeNative: '0.00001013', requiredFeeSats: 1013, requiredFeeSatsExact: '1013',
        }, 1],
        ['priced call', 'EXECUTE', CALL_STRING, {
            supported: true, validated: true, valid: true, status: 'valid', error: null, xchainFee: '0.01200000',
            requiredFeeNative: '0.00000012', requiredFeeSats: 12, requiredFeeSatsExact: '12',
        }, 1],
        ['batch the service does not price', 'BATCH', CALL_BATCH_STRING, {
            supported: false, action: 'BATCH', coin: 'BTC', valid: false, denied: true,
            error: 'native fee pre-flight not supported for BATCH (pay the fee in XCHAIN)',
        }, 1],
        ['stale price', 'EXECUTE', CALL_STRING, {
            supported: true, valid: false, error: 'no current oracle price for BTC/USD (missing or stale beyond 1800s)',
        }, 1],
        ['publish price fault', 'DEPLOY', DEPLOY_STRING, {
            supported: true, valid: false, error: 'invalid oracle price for BTC/USD',
        }, 1],
        ['call price fault', 'EXECUTE', CALL_STRING, {
            supported: true, valid: false, error: 'invalid oracle price for XCHAIN/USD',
        }, 1],
        ['dry run without a status', 'EXECUTE', CALL_STRING, {
            supported: true, valid: false, error: 'dry-run produced no status',
        }, 1],
        ['refusal that can clear', 'EXECUTE', CALL_STRING, {
            supported: true, valid: false, error: 'invalid: insufficient funds (GAS)', status: 'invalid: insufficient funds (GAS)',
        }, 1],
        ['busy service', 'DEPLOY', DEPLOY_STRING, {
            supported: true, valid: false, busy: true, retryable: true, retryAfterMs: 0,
            error: 'fee quote busy (8 quotes already pending); retry shortly',
        }, 2],
        ['answer without a verdict', 'EXECUTE', CALL_STRING, NO_VERDICT, 2],
    ])('approves a Bitcoin request paid in XCHAIN with no coin fee: %s', async (_label, action, actionString, answer, calls) => {
        const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => {});
        feeFiat.requoteNativeFee.mockResolvedValue(answer);
        renderAction(action, {}, { chainId: 'bitcoin-mainnet', actionString });

        await waitFor(() => expect(feeFiat.requoteNativeFee).toHaveBeenCalledTimes(calls));
        fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
        await waitFor(() => {
            fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
            expect(feeFiat.resolveApproval).toHaveBeenCalled();
        });
        expect(feeFiat.resolveApproval.mock.calls[0][1]).not.toHaveProperty('approvedNativeFeeSats');
        expect(screen.queryByTestId('protocol-fee-unavailable')).toBeNull();
        expect(screen.queryByTestId('confirm-fee-protocol')).toBeNull();
        closeWindow.mockRestore();
    });

    it.each([
        ['timeout', new Error('timeout')],
        ['HTTP 503', Object.assign(new Error('Request failed with status code 503'), { status: 503 })],
    ])('treats a %s as a failed check with retry', async (_label, failure) => {
        feeFiat.requoteNativeFee.mockRejectedValue(failure);
        renderAction('ISSUE', {}, {
            chainId: 'dogecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        expect(await screen.findByText("The protocol fee couldn't be checked. Try again.")).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
    });

    it.each(['litecoin-mainnet', 'dogecoin-mainnet'])(
        'uses the unsupported action reason for a controller-bound token on %s',
        async (chainId) => {
            feeFiat.requoteNativeFee.mockResolvedValue({
                supported: false,
                valid: false,
                guardInert: true,
                guardInertReason: 'contract 7 controls transfer for token LOCKED',
                error: 'native fee pre-flight not supported for a controller-bound SEND (contract 7 controls transfer for token LOCKED; pay the fee in XCHAIN)',
            });
            renderAction('SEND', {}, {
                chainId,
                actionString: 'SEND|0|LOCKED|1|destination',
            });

            expect(await screen.findByText(/This action cannot be submitted on this network/)).toBeTruthy();
            expect(screen.queryByText(/pay the fee in XCHAIN/i)).toBeNull();
            expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        },
    );

    it('uses the unsupported action reason for a denied quote', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            supported: true,
            denied: true,
            error: 'action is not supported',
        });
        renderAction('XEXEC', {}, {
            chainId: 'dogecoin-mainnet',
            actionString: 'XEXEC|0|1|payload',
        });

        expect(await screen.findByText(/This action cannot be submitted on this network/)).toBeTruthy();
        expect(screen.queryByText("The protocol fee couldn't be checked. Try again.")).toBeNull();
    });

    it('returns the displayed dust-rounded protocol fee with approval', async () => {
        const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => {});
        feeFiat.requoteNativeFee.mockResolvedValue({ requiredFeeSats: 2000, dustThresholdSats: 5460 });
        renderAction('ISSUE', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ISSUE|0|NEWTOKEN|1|1|0|0||0',
        });

        await screen.findByTestId('confirm-fee-protocol');
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await waitFor(() => expect(feeFiat.resolveApproval).toHaveBeenCalledWith(
            'fee-ISSUE',
            expect.objectContaining({ approvedNativeFeeSats: '5460' }),
        ));
        closeWindow.mockRestore();
    });

    it('uses the selected start-up amount as the DEPLOY approval bound', async () => {
        const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => {});
        feeFiat.requoteNativeFee.mockResolvedValue({
            requiredFeeSats: 2354421,
            requiredFeeSatsExact: '2354421',
            dustThresholdSats: 5460,
            constructorFeeSelected: true,
        });
        renderAction('DEPLOY', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'DEPLOY|0|source|100000',
            payload: { CODE: 'module.exports = { initialize() {} };', GAS_LIMIT: '100000' },
        });

        await waitFor(() => expect(feeFiat.requoteNativeFee).toHaveBeenCalledWith({
            chainId: 'litecoin-mainnet',
            actionString: 'DEPLOY|0|source|100000',
            source: 'bc1qownaddressownaddress',
        }));
        expect(screen.getByTestId('confirm-fee-protocol')).toHaveTextContent('0.02354421 LTC');
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await waitFor(() => expect(feeFiat.resolveApproval).toHaveBeenCalledWith(
            'fee-DEPLOY',
            expect.objectContaining({ approvedNativeFeeSats: '2354421' }),
        ));
        closeWindow.mockRestore();
    });

    it.each([
        ['bitcoin-mainnet', 'BTC'],
        ['litecoin-mainnet', 'LTC'],
        ['dogecoin-mainnet', 'DOGE'],
    ])('keeps a website %s coin payment out of token pre-flight', async (chainId, tick) => {
        renderAction('SEND', {}, {
            chainId,
            actionString: `SEND|0|${tick}|1|destination`,
            payload: {
                from: { address: 'bc1qownaddressownaddress' },
                TICK: tick,
                AMOUNT: '1',
                DESTINATION: 'destination',
            },
        });

        await screen.findByText('Send 1 BTC.');
        await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy());
        expect(feeFiat.preflight).not.toHaveBeenCalled();
        expect(feeFiat.requoteNativeFee).not.toHaveBeenCalled();
        expect(screen.queryByText('This will fail')).toBeNull();
    });

    it('shows a precision error for a malformed website coin amount and blocks Approve', async () => {
        renderAction('SEND', {}, {
            chainId: 'bitcoin-mainnet',
            actionString: 'SEND|0|BTC|0.123456789|destination',
            payload: {
                from: { address: 'bc1qownaddressownaddress' },
                TICK: 'BTC',
                AMOUNT: '0.123456789',
                DESTINATION: 'destination',
            },
        });

        fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        expect(await screen.findByText('Amount can have at most 8 decimal places.')).toBeTruthy();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
        expect(feeFiat.preflight).not.toHaveBeenCalled();
    });

    it('shows a network rejection reason instead of a quote failure', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            supported: true,
            valid: false,
            error: 'invalid: MINT_START_BLOCK',
        });
        renderAction('MINT', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'MINT|0|NEWTOKEN|1',
        });

        const reason = await screen.findByText(/MINT_START_BLOCK/);
        expect(reason).toBeTruthy();
        expect(reason).not.toHaveTextContent('Waiting will not change this');
        expect(screen.queryByText("The protocol fee couldn't be checked. Try again.")).toBeNull();
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        expect(screen.getAllByText(/MINT_START_BLOCK/)).toHaveLength(1);
        expect(screen.queryByTestId('confirm-blocked')).toBeNull();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
    });

    it('shows the shared cross-chain notice for a refused website trade', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            supported: true,
            valid: false,
            error: 'invalid: GET_COIN (cross-chain not enabled)',
        });
        renderAction('ORDER', {}, {
            chainId: 'litecoin-mainnet',
            actionString: 'ORDER|0|LTC|JDOG|1||BTC|XCHAIN|2|||99',
        });

        const message = "Trades between two chains aren't open on mainnet yet. Nothing was signed or sent.";
        expect(await screen.findByText(message)).toBeTruthy();
        expect(screen.queryByText(/Waiting will not change this/i)).toBeNull();
        expect(screen.getByRole('button', { name: 'Check Again' })).toBeTruthy();
        expect(feeFiat.resolveApproval).not.toHaveBeenCalled();
    });

    it('shows the stale oracle remedy instead of a generic quote failure', async () => {
        feeFiat.requoteNativeFee.mockResolvedValue({
            supported: true,
            valid: false,
            error: 'invalid: ORACLE_ADDRESS (stale oracle price)',
        });
        renderAction('DISPENSE', {}, {
            chainId: 'dogecoin-mainnet',
            actionString: 'DISPENSE|0|1',
        });

        expect(await screen.findByText(/no price in effect right now/i)).toHaveTextContent(
            /wait for a pending price or publish a new one/i,
        );
        expect(screen.queryByText("The protocol fee couldn't be checked. Try again.")).toBeNull();
    });
});
