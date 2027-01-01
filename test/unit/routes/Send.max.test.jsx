// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

// The Asset field opens the token picker page; a stub with one button for the
// token under test keeps these cases about Max.
vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ title, chainIdFilter, onSelect, onBack }) => (
        <section aria-label={title}>
            <h2>{title}</h2>
            <button type="button" onClick={() => onSelect({ chainId: chainIdFilter, tick: 'PEPE' })}>Pick PEPE</button>
            <button type="button" onClick={onBack}>Back</button>
        </section>
    ),
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';

const CHAIN_ID = 'bitcoin-mainnet';
const FROM = 'bc1qsendersendersendersendersendersendersa';
const TO = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

function mount({ nativeQuantity = '100000000', tokens = [], quote } = {}) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [CHAIN_ID]: [{
                id: 'address-1',
                address: FROM,
                publicKey: '02ab',
                derivationPath: "m/84'/0'/0'/0/0",
                source: 'hd',
            }],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({
            [CHAIN_ID]: { id: 'address-1', address: FROM },
        }),
        getAddressBalances: vi.fn().mockResolvedValue({
            native: { tick: 'BTC', quantity: nativeQuantity, divisibility: 8 },
            tokens,
        }),
        getSettings: vi.fn().mockResolvedValue({
            grace: { testSendThresholdSats: 0 },
            fees: { [CHAIN_ID]: { strategy: 'normal', rbfByDefault: true } },
            privacy: { formDraftTtlMs: 0 },
        }),
        estimateFee: vi.fn().mockResolvedValue(null),
        quoteMaxSendable: quote || vi.fn().mockResolvedValue({
            maxSats: '99999000',
            feeSats: '1000',
            inputSats: '100000000',
            otherOutputSats: '0',
            source: 'encoder-quote',
        }),
        getSignerStatus: vi.fn().mockResolvedValue({ unlocked: false }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
    };
    const messaging = new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop !== 'string') return undefined;
            const stub = vi.fn().mockResolvedValue(null);
            target[prop] = stub;
            return stub;
        },
    });
    const { unmount } = render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Send walletId="wallet-1" onBack={() => {}} />
        </MessagingProvider>,
    );
    base.unmount = unmount;
    return messaging;
}

async function prepareNativeMax() {
    fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: TO } });
    const max = await screen.findByRole('button', { name: 'Use max available amount' });
    await waitFor(() => expect(max).toBeEnabled());
    fireEvent.click(max);
}

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('Send Max while the balance service is catching up', () => {
    const quoteFor = ({ feePerKb }) => {
        const fee = feePerKb === 12000 ? 2000 : 1000;
        return { maxSats: String(100000000 - fee), feeSats: String(fee), source: 'encoder-quote' };
    };
    const notReady = { trackerCatchingUp: 'UTXO_TRACKER_NOT_READY' };
    const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    async function pressMax(quote) {
        const messaging = mount({ quote });
        fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: TO } });
        const max = await screen.findByRole('button', { name: 'Use max available amount' });
        await waitFor(() => expect(max).toBeEnabled());
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        fireEvent.click(max);
        await advance(0);
        expect(quote).toHaveBeenCalledOnce();
        return { unmount: messaging.unmount };
    }

    it('asks again and fills in the exact amount', async () => {
        const quote = vi.fn(async (request) => quoteFor(request)).mockResolvedValueOnce(notReady);
        await pressMax(quote);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
        await advance(5_000);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99999000');
        expect(quote).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(/still catching up/)).toBeNull();
    });

    it('lets a new fee end the old wait, so only one runs', async () => {
        const quote = vi.fn(async (request) => (request.feePerKb === 12000 ? quoteFor(request) : notReady));
        await pressMax(quote);
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/, expanded: false }));
        fireEvent.change(screen.getByRole('slider', { name: 'Network fee' }), { target: { value: '2' } });
        await advance(0);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99998000');
        const asked = quote.mock.calls.length;
        await advance(60_000);
        expect(quote).toHaveBeenCalledTimes(asked);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99998000');
    });

    it('stops asking when the amount is typed over or the page is left', async () => {
        for (const leave of [
            () => fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: '0.5' } }),
            ({ unmount }) => unmount(),
        ]) {
            const quote = vi.fn(async () => notReady);
            const page = await pressMax(quote);
            act(() => { leave(page); });
            await advance(60_000);
            expect(quote).toHaveBeenCalledOnce();
            vi.useRealTimers();
            cleanup();
        }
    });

    it.each([
        ['after the wait', notReady, 46_000, 5],
        ['at once when blocks are missing', { trackerCatchingUp: 'UTXO_TRACKER_STALE' }, 0, 1],
    ])('says why the amount is an estimate %s', async (_name, answer, ms, least) => {
        const quote = vi.fn(async () => answer);
        await pressMax(quote);
        await advance(ms);
        expect(screen.getByText(/still catching up.*This amount is an estimate of what you can send after the network fee\./)).toBeInTheDocument();
        expect(quote.mock.calls.length).toBeGreaterThanOrEqual(least);
        expect(screen.getByLabelText(/^Amount \(/)).not.toHaveValue('');
    });
});

describe('Send Max', () => {
    it('re-quotes an active native Max when the selected fee rate changes', async () => {
        const quote = vi.fn().mockImplementation(async ({ feePerKb }) => {
            const fee = feePerKb === 12000 ? 2000 : 1000;
            return {
                maxSats: String(100000000 - fee),
                feeSats: String(fee),
                inputSats: '100000000',
                otherOutputSats: '0',
                source: 'encoder-quote',
            };
        });
        mount({ quote });
        await prepareNativeMax();

        await waitFor(() => expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99999000'));
        expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ feePerKb: 6000 }));

        // The Fees section starts closed: open it to reach the slider.
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/, expanded: false }));
        fireEvent.change(screen.getByRole('slider', { name: 'Network fee' }), {
            target: { value: '2' },
        });

        await waitFor(() => expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99998000'));
        expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ feePerKb: 12000 }));
    });

    it('keeps token Max at the token balance and reserves native coin for the fee', async () => {
        const messaging = mount({
            nativeQuantity: '2000',
            tokens: [{ tick: 'PEPE', quantity: '123456789', divisibility: 8 }],
        });
        fireEvent.click(await screen.findByRole('button', { name: /^Asset/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Pick PEPE' }));
        const max = await screen.findByRole('button', { name: 'Use max available amount' });
        await waitFor(() => expect(max).toBeEnabled());
        fireEvent.click(max);

        await waitFor(() => expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('1.23456789'));
        expect(screen.getByText(/keeps the native coin separate for the network fee/)).toHaveTextContent(
            'estimated 0.000015 BTC',
        );
        expect(messaging.quoteMaxSendable).not.toHaveBeenCalled();
    });

    it('keeps the amount blank and says why when other sends hold every coin', async () => {
        mount({
            quote: vi.fn().mockResolvedValue({
                maxSats: '0',
                feeSats: '0',
                inputSats: '0',
                otherOutputSats: '0',
                source: 'encoder-quote',
                coinsHeld: true,
            }),
        });
        await prepareNativeMax();

        await screen.findByText(/held by another send from this wallet that hasn't gone out yet, so Max can't create a payment/);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
        // G130: Send stays enabled; a press answers with the Max note on the amount.
        expect(screen.getByRole('button', { name: /^Send$/ })).toBeEnabled();
    });

    describe('right after a send took every coin', () => {
        const pending = { maxSats: '0', feeSats: '0', inputSats: '0', otherOutputSats: '0', source: 'encoder-quote', coinsHeld: true, changePending: true };
        const wait = () => screen.findByRole('dialog', { name: /^Waiting for the change from your last transaction\./ });
        const note = /its change isn't ready to spend yet\. Wait a minute and try again\. Nothing was signed or sent\./;

        it('waits for the change in plain sight and then fills in the exact amount', async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            const quote = vi.fn().mockResolvedValueOnce(pending).mockResolvedValue({
                maxSats: '99999000', feeSats: '1000', inputSats: '100000000', otherOutputSats: '0', source: 'encoder-quote',
            });
            mount({ quote });
            await prepareNativeMax();
            await wait();
            await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
            await waitFor(() => expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('0.99999000'));
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(quote).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['Cancel is pressed', async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); }],
            ['the change does not come', async () => { await vi.advanceTimersByTimeAsync(80_000); }],
        ])('fills in no estimate when %s', async (_name, end) => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            mount({ quote: vi.fn().mockResolvedValue(pending) });
            await prepareNativeMax();
            await wait();
            await act(end);
            await screen.findByText(note);
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
        });
    });

    it('names the unfinished large send that set the coins aside', async () => {
        mount({
            quote: vi.fn().mockResolvedValue({
                maxSats: '0', feeSats: '0', inputSats: '0', otherOutputSats: '0',
                source: 'encoder-quote', coinsHeld: true, heldForLargeSend: true,
            }),
        });
        await prepareNativeMax();

        await screen.findByText(/set aside for an unfinished large send, so Max has no coins to use\. Open Large Send/);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
    });

    it('says other sends hold every coin when held coins leave the available line at zero', async () => {
        // The available line leaves held coins out, so a queued send that
        // holds every coin reads as a zero balance. The note still names
        // the reason, not a wallet with nothing in it.
        mount({
            nativeQuantity: '0',
            tokens: [{ tick: 'PEPE', quantity: '1', divisibility: 0 }],
            quote: vi.fn().mockResolvedValue({
                maxSats: '0',
                feeSats: '0',
                inputSats: '0',
                otherOutputSats: '0',
                source: 'encoder-quote',
                coinsHeld: true,
            }),
        });
        await prepareNativeMax();

        await screen.findByText(/held by another send from this wallet that hasn't gone out yet/);
        expect(screen.queryByText(/There is no spendable balance/)).toBeNull();
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
    });

    it('keeps the amount blank and shows a plain note when Max is below dust', async () => {
        mount({
            nativeQuantity: '1000',
            quote: vi.fn().mockResolvedValue({
                maxSats: '400',
                feeSats: '600',
                inputSats: '1000',
                otherOutputSats: '0',
                source: 'encoder-quote',
            }),
        });
        await prepareNativeMax();

        await screen.findByText(/below the 0\.00000546 BTC dust minimum/);
        expect(screen.getByLabelText(/^Amount \(/)).toHaveValue('');
        // G130: Send stays enabled; a press answers with the Max note on the amount.
        expect(screen.getByRole('button', { name: /^Send$/ })).toBeEnabled();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('clears a stale amount and refuses Send when the selected fee consumes the balance', async () => {
        mount({
            nativeQuantity: '1000',
            quote: vi.fn().mockResolvedValue({
                maxSats: '0',
                feeSats: '1200',
                inputSats: '1000',
                otherOutputSats: '0',
                source: 'encoder-quote',
            }),
        });
        const amount = await screen.findByLabelText(/^Amount \(/);
        fireEvent.change(amount, { target: { value: '0.00000546' } });
        await prepareNativeMax();

        await screen.findByText('The selected network fee uses the available balance, so Max can\'t create a payment.');
        expect(amount).toHaveValue('');
        // G130: Send stays enabled; a press answers with the Max note on the amount.
        expect(screen.getByRole('button', { name: /^Send$/ })).toBeEnabled();
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        expect(await screen.findByRole('alert', { name: /form errors/i }))
            .toHaveTextContent('The selected network fee uses the available balance, so Max can\'t create a payment.');
    });
});
