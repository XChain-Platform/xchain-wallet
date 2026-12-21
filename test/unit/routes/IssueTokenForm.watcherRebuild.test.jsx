// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Drive a watch-only ISSUE build, Build Another, then a coin-fee build that
// must reach the signing bundle, or hold a refused build on the review.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { IssueTokenForm } from '../../../packages/core/src/shared/routes/IssueTokenForm.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const ADDRESSES = {
    'bitcoin-mainnet': [{
        id: 'addr-1',
        address: 'bc1qexampleexampleexampleexampleexampleex',
        publicKey: '02ab',
        derivationPath: "m/84'/0'/0'/0/0",
        source: 'hd',
    }],
};

function hexResult(tag) {
    return {
        psbtHex: `70736274ff${tag}`,
        chainId: 'bitcoin-mainnet',
        fromAddress: ADDRESSES['bitcoin-mainnet'][0].address,
    };
}

function bundleResult(tag) {
    return {
        psbtHex: `70736274ff${tag}`,
        chainId: 'bitcoin-mainnet',
        fromAddress: ADDRESSES['bitcoin-mainnet'][0].address,
        bundle: {
            chainId: 'bitcoin-mainnet',
            carrier: 'P2WSH',
            commitPsbtHex: `00${tag}`,
            commitTxid: 'ab'.repeat(32),
            revealPsbtHex: `11${tag}`,
            commitFeeSats: 1240,
            revealFeeSats: 1860,
            carrierOutputSats: 5464,
            carrierScripts: ['0020abcd'],
            recovery: {},
        },
    };
}

function mountWatcherForm(second) {
    const buildActionPsbtRequest = vi.fn()
        .mockResolvedValueOnce(hexResult('0a'))
        .mockImplementationOnce(second);
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }),
        signerReady: vi.fn().mockResolvedValue({ ready: false }),
        listContacts: vi.fn().mockResolvedValue([]),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: 'aa00', encoding: 'psbt', actionString: 'ACT', version: 0,
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
        buildActionPsbtRequest,
    };
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'watcher' }], activeWalletId: 'w' });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <IssueTokenForm walletId="w" onBack={() => {}} />
        </MessagingProvider>,
    );
    return buildActionPsbtRequest;
}

async function setCoinFee(enabled) {
    const header = screen.getByRole('button', { name: /^Speed and Fees/ });
    if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header);
    const toggle = await screen.findByRole('switch', { name: /^Pay protocol fee in \S+/ })
        .catch(() => screen.findByRole('checkbox', { name: /^Pay protocol fee in \S+/ }));
    if (toggle.checked !== enabled) fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(enabled));
}

async function composeAndApprove(tick, nativeFee) {
    fireEvent.change(await screen.findByLabelText('Ticker'), { target: { value: tick } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Max supply' }), { target: { value: '1000' } });
    await setCoinFee(nativeFee);
    fireEvent.submit(screen.getByRole('form', { name: 'Issue Token' }));
    expect(await screen.findByTestId('confirm-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-approve'));
}

afterEach(() => {
    cleanup();
    resetWalletModes();
});

describe('IssueTokenForm watcher rebuild', () => {
    it('reaches the signing bundle after Build Another with the coin fee on', async () => {
        const build = mountWatcherForm(async () => bundleResult('0b'));

        await composeAndApprove('FEE1234567A', false);
        expect(await screen.findByRole('textbox', { name: 'Unsigned transaction code' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Build Another' }));
        await composeAndApprove('FEE1234567B', true);
        await waitFor(() => expect(screen.getByTestId('result-screen-notice'))
            .toHaveTextContent('Bundle ready for your signer'));

        expect(build).toHaveBeenCalledTimes(2);
        expect(build.mock.calls[0][0].actionData.params.TICK).toBe('FEE1234567A');
        expect(build.mock.calls[0][0].encoderOpts.payFeeInNativeCoin).toBeUndefined();
        expect(build.mock.calls[1][0].actionData.params.TICK).toBe('FEE1234567B');
        expect(build.mock.calls[1][0].encoderOpts.payFeeInNativeCoin).toBe(true);
        expect(screen.getByRole('button', { name: 'Save File' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Build Another' })).toBeNull();
    });

    it('keeps a refused second build on the review with its reason and no hand-off', async () => {
        mountWatcherForm(async () => {
            throw new Error('all 1 candidate input(s) are reserved by a transaction built in the last 5 minutes');
        });

        await composeAndApprove('FEE1234567A', false);
        fireEvent.click(await screen.findByRole('button', { name: 'Build Another' }));
        await composeAndApprove('FEE1234567B', true);

        await waitFor(() => expect(screen.getByTestId('confirm-modal')).toHaveTextContent(/still on hold for a transaction prepared/));
        // Show the refusal under the id the regtest watcher spec races its hand-off against.
        expect(screen.getByTestId('confirm-error')).toHaveTextContent(/still on hold for a transaction prepared/);
        expect(screen.queryByTestId('result-screen-notice')).toBeNull();
        expect(screen.queryByRole('textbox', { name: 'Unsigned transaction code' })).toBeNull();
    });
});
