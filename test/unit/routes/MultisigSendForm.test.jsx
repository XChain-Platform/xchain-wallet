// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coinReadRefusal, LAGGING } from '../../helpers/trackerRefusals.js';

const startMultisigSend = vi.fn();
const cancelMultisigSigningSession = vi.fn(async () => ({}));
const getSettings = vi.fn(async () => ({}));
const messaging = { startMultisigSend, cancelMultisigSigningSession, getSettings };
vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging }),
}));

const { MultisigSendForm } = await import(
    '../../../packages/core/src/shared/routes/MultisigSendForm.jsx');

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.resetAllMocks();
});

describe('while the balance service is catching up', () => {
    const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    async function start() {
        vi.useFakeTimers();
        const onSessionStarted = vi.fn();
        const view = render(
            <MultisigSendForm
                walletId="wallet-1"
                chainId="bitcoin-mainnet"
                multisigConfigId="config-1"
                multisig={{
                    multisigConfigId: 'config-1', address: 'bc1qmultisig', scheme: 'p2wsh-multisig', threshold: 2, cosignerCount: 3,
                }}
                onSessionStarted={onSessionStarted}
            />,
        );
        fireEvent.change(screen.getByLabelText('To'), { target: { value: 'bc1qdestination' } });
        fireEvent.change(screen.getByLabelText('Amount (BTC)'), { target: { value: '0.001' } });
        const button = screen.getByRole('button', { name: /^Start signing$/i });
        fireEvent.click(button);
        fireEvent.click(button);
        await advance(0);
        return { ...view, button, onSessionStarted };
    }

    it('keeps the button busy, asks again and opens one session', async () => {
        startMultisigSend.mockRejectedValueOnce(coinReadRefusal()).mockResolvedValue({ id: 'session-9' });
        const { button, onSessionStarted } = await start();
        expect(startMultisigSend).toHaveBeenCalledOnce();
        expect(button).toBeDisabled();
        expect(screen.queryByText(/catching up/)).toBeNull();
        await advance(5_000);
        expect(startMultisigSend).toHaveBeenCalledTimes(2);
        expect(onSessionStarted).toHaveBeenCalledExactlyOnceWith('session-9');
    });

    it.each([
        ['an edited amount', () => fireEvent.change(screen.getByLabelText('Amount (BTC)'), { target: { value: '0.002' } })],
        ['leaving', ({ unmount }) => unmount()],
    ])('asks no more after %s', async (_name, end) => {
        startMultisigSend.mockRejectedValue(coinReadRefusal());
        const view = await start();
        act(() => { end(view); });
        await advance(60_000);
        expect(startMultisigSend).toHaveBeenCalledOnce();
        expect(view.onSessionStarted).not.toHaveBeenCalled();
        expect(screen.queryByText(/catching up/)).toBeNull();
    });

    it.each([
        ['an edited amount', () => fireEvent.change(screen.getByLabelText('Amount (BTC)'), { target: { value: '0.002' } })],
        ['an edited address', () => fireEvent.change(screen.getByLabelText('To'), { target: { value: 'bc1qother' } })],
        ['leaving', ({ unmount }) => unmount()],
    ])('opens no session for the old payment when %s comes while a start is under way', async (_name, end) => {
        let answer;
        startMultisigSend.mockRejectedValueOnce(coinReadRefusal())
            .mockImplementationOnce(() => new Promise((done) => { answer = () => done({ id: 'session-old' }); }));
        const view = await start();
        await advance(5_000);
        expect(answer).toBeTypeOf('function');
        act(() => { end(view); });
        await act(async () => { answer(); });
        await advance(60_000);
        expect(view.onSessionStarted).not.toHaveBeenCalled();
        expect(cancelMultisigSigningSession).toHaveBeenCalledExactlyOnceWith({ sessionId: 'session-old' });
        expect(startMultisigSend).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['after the wait', undefined, 46_000],
        ['at once when blocks are missing', LAGGING, 0],
    ])('shows the plain sentence %s', async (_name, text, ms) => {
        startMultisigSend.mockRejectedValue(coinReadRefusal(text));
        const { button } = await start();
        await advance(ms);
        expect(screen.getByText(/still catching up/)).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent(/utxo-tracker/);
        expect(button).toBeEnabled();
    });
});

it('submits typed native amount and fee rate, then opens the new session', async () => {
    startMultisigSend.mockResolvedValue({ id: 'session-9' });
    const onSessionStarted = vi.fn();
    render(
        <MultisigSendForm
            walletId="wallet-1"
            chainId="bitcoin-mainnet"
            multisigConfigId="config-1"
            multisig={{
                multisigConfigId: 'config-1',
                address: 'bc1qmultisig',
                scheme: 'p2wsh-multisig',
                threshold: 2,
                cosignerCount: 3,
            }}
            onSessionStarted={onSessionStarted}
        />,
    );

    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'bc1qdestination' } });
    fireEvent.change(screen.getByLabelText('Amount (BTC)'), { target: { value: '0.001' } });
    fireEvent.click(screen.getByRole('button', { name: /^Start signing$/i }));

    await waitFor(() => expect(startMultisigSend).toHaveBeenCalledWith({
        walletId: 'wallet-1',
        chainId: 'bitcoin-mainnet',
        multisigConfigId: 'config-1',
        destination: 'bc1qdestination',
        amountSats: '100000',
        feeRate: 6,
    }));
    expect(onSessionStarted).toHaveBeenCalledWith('session-9');
});

it('keeps Start Signing enabled and reports each missing payment field without sending', async () => {
    render(
        <MultisigSendForm
            walletId="wallet-1"
            chainId="bitcoin-mainnet"
            multisigConfigId="config-1"
            multisig={{
                multisigConfigId: 'config-1',
                address: 'bc1qmultisig',
                scheme: 'p2wsh-multisig',
                threshold: 2,
                cosignerCount: 3,
            }}
        />,
    );

    const submit = screen.getByRole('button', { name: /^Start signing$/i });
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);

    await waitFor(() => expect(document.querySelector('[data-form-errors]')).toHaveTextContent(
        'Enter the destination address.',
    ));
    expect(screen.getByLabelText('To')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Amount (BTC)')).toHaveAttribute('aria-invalid', 'true');
    expect(startMultisigSend).not.toHaveBeenCalled();
});

it('shows the Taproot limitation and disables starting', () => {
    render(
        <MultisigSendForm
            walletId="wallet-1"
            chainId="bitcoin-mainnet"
            multisigConfigId="config-1"
            multisig={{
                multisigConfigId: 'config-1',
                address: 'bc1ptaproot',
                scheme: 'taproot-musig2',
                threshold: 2,
                cosignerCount: 3,
            }}
        />,
    );

    expect(screen.getByText('Sending from a Taproot multisig isn\'t available yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Start signing$/i })).toBeDisabled();
});


it('starts at the custom rate saved for the chain in Settings', async () => {
    getSettings.mockResolvedValue({
        fees: { 'litecoin-mainnet': { strategy: 'custom', customSatsPerKb: 2500, rbfByDefault: null } },
    });
    startMultisigSend.mockResolvedValue({ id: 'session-9' });
    render(
        <MultisigSendForm
            walletId="wallet-1"
            chainId="litecoin-mainnet"
            multisigConfigId="config-1"
            multisig={{
                multisigConfigId: 'config-1', address: 'ltc1qmultisig', scheme: 'p2wsh-multisig', threshold: 2, cosignerCount: 3,
            }}
            onSessionStarted={() => {}}
        />,
    );
    await act(async () => {});
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ltc1qdestination' } });
    fireEvent.change(screen.getByLabelText('Amount (LTC)'), { target: { value: '0.001' } });
    fireEvent.click(screen.getByRole('button', { name: /^Start signing$/i }));
    await waitFor(() => expect(startMultisigSend).toHaveBeenCalledWith(expect.objectContaining({ feeRate: 2.5 })));
});
