// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { LargeMultiSend } from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';

const BTC = Object.freeze({
    chainId: 'bitcoin-mainnet',
    from: '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr',
    to: '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs',
    nativeTick: 'BTC',
});
const LTC = Object.freeze({
    chainId: 'litecoin-mainnet',
    from: 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9',
    to: 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9',
    nativeTick: 'LTC',
});
const DOGE = Object.freeze({
    chainId: 'dogecoin-mainnet',
    from: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
    to: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
    nativeTick: 'DOGE',
});

function host({ quote = null, fees = undefined, estimate = null } = {}) {
    const defaultEstimate = { transactions: 3, fee: 1_000, coinNeeded: 2_000 };
    return {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
        largeMultiSendEstimate: vi.fn().mockImplementation((request) => Promise.resolve(
            typeof estimate === 'function' ? estimate(request) : (estimate || defaultEstimate),
        )),
        largeMultiSendStart: vi.fn().mockResolvedValue({ jobId: 'job-new' }),
        largeMultiSendStatus: vi.fn().mockResolvedValue({
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            batches: [{ index: 0, state: 'planned', txids: [] }],
        }),
        estimateFee: vi.fn().mockImplementation(async () => quote),
        getSettings: vi.fn().mockResolvedValue({ fees }),
    };
}

async function review(messaging, chain = BTC, props = {}) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <LargeMultiSend
                walletId="wallet-a"
                chainId={chain.chainId}
                from={chain.from}
                balances={{ [chain.nativeTick]: '10' }}
                divisibilityByTick={{ [chain.nativeTick]: 8 }}
                nativeTick={chain.nativeTick}
                onBack={() => {}}
                {...props}
            />
        </MessagingProvider>,
    );
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([`${chain.to},1`], 'one.csv', { type: 'text/csv' })] },
    });
    await screen.findByText('View people');
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('LargeMultiSend default fee rate', () => {
    it('starts from the live Normal quote of the source chain and sends the job at it', async () => {
        const messaging = host({ quote: { low: { rate: 3 }, normal: { rate: 7 }, fast: { rate: 11 } } });
        await review(messaging);

        expect(messaging.estimateFee).toHaveBeenCalledWith({ chainId: BTC.chainId });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it('rounds a fractional quote up to the whole number the field takes', async () => {
        const messaging = host({ quote: { normal: { rate: 7.2 } } });
        await review(messaging);
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 8 })));
    });

    it('converts a Dogecoin quote to the per-byte rate the job uses', async () => {
        const messaging = host({ quote: { normal: { rate: 1_230 } } });
        await review(messaging, DOGE);
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 1_230 })));
    });

    it('follows the fee speed saved for the chain, as Send does', async () => {
        const messaging = host({
            quote: { low: { rate: 3 }, normal: { rate: 7 }, fast: { rate: 11 } },
            fees: { [BTC.chainId]: { strategy: 'fast' } },
        });
        await review(messaging);
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 11 })));
    });

    it('follows the custom rate saved for the chain, as Send does', async () => {
        const messaging = host({
            quote: { normal: { rate: 7 } },
            fees: { [BTC.chainId]: { strategy: 'custom', customSatsPerKb: 9_000 } },
        });
        await review(messaging);
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 9 })));
    });

    it('still uses the quote when the settings cannot be read', async () => {
        const messaging = host({ quote: { normal: { rate: 7 } } });
        messaging.getSettings.mockRejectedValue(new Error('unavailable'));
        await review(messaging);
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it.each([
        ['answers null', async () => null],
        ['fails', async () => { throw new Error('offline'); }],
    ])('keeps 1 when the quote %s', async (_name, estimateFee) => {
        const messaging = host();
        messaging.estimateFee.mockImplementation(estimateFee);
        await review(messaging);
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await act(async () => {});
        expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 1 }));
    });

    it.each([
        [BTC, '0.002', 2],
        [LTC, '0.002', 2],
        [DOGE, '0.2', 200],
    ])('keeps the typed total for a measured %s job', async (chain, typedFee, expectedRate) => {
        const vsize = 100_000;
        const messaging = host({
            estimate: ({ feeRate }) => ({
                transactions: 3,
                fee: feeRate * vsize,
                coinNeeded: feeRate * vsize * 2,
            }),
        });
        await review(messaging, chain, { initialFeeRate: 5 });
        await screen.findByText('Transactions');

        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        const input = await screen.findByLabelText(`Network fee amount (${chain.nativeTick})`);
        for (const value of ['0', '0.', typedFee]) {
            fireEvent.change(input, { target: { value } });
        }

        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: expectedRate })));
        expect(messaging.largeMultiSendEstimate).not.toHaveBeenCalledWith(
            expect.objectContaining({ feeRate: 800 }),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: expectedRate })));
    });

    it('remeasures merged rows before converting another typed total', async () => {
        const mergedMeasure = {};
        mergedMeasure.promise = new Promise((resolve) => { mergedMeasure.resolve = resolve; });
        const messaging = host({
            estimate: ({ feeRate, rows }) => {
                if (rows.length === 1 && feeRate === 2) return mergedMeasure.promise;
                const vsize = rows.length === 1 ? 50_000 : 100_000;
                return {
                    transactions: 3,
                    fee: feeRate * vsize,
                    coinNeeded: feeRate * vsize * 2,
                };
            },
        });
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend
                    walletId="wallet-a"
                    chainId={BTC.chainId}
                    from={BTC.from}
                    balances={{ BTC: '10' }}
                    divisibilityByTick={{ BTC: 8 }}
                    nativeTick="BTC"
                    initialFeeRate={5}
                    onBack={() => {}}
                />
            </MessagingProvider>,
        );
        const fileInput = await screen.findByLabelText('Large send CSV file');
        await waitFor(() => expect(fileInput).toBeEnabled());
        fireEvent.change(fileInput, {
            target: { files: [new File([`${BTC.to},1\n${BTC.to},2`], 'repeats.csv', { type: 'text/csv' })] },
        });
        await screen.findByText('1 person is listed more than once');
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        const feeInput = await screen.findByLabelText('Network fee amount (BTC)');
        fireEvent.change(feeInput, { target: { value: '0.002' } });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 2 })));

        fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));
        fireEvent.change(feeInput, { target: { value: '0.003' } });
        await act(async () => {});
        expect(messaging.largeMultiSendEstimate).not.toHaveBeenCalledWith(expect.objectContaining({
            feeRate: 3,
            rows: [{ address: BTC.to, tick: BTC.nativeTick, amount: '3' }],
        }));

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The estimate is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        await act(async () => {
            mergedMeasure.resolve({ transactions: 3, fee: 100_000, coinNeeded: 200_000 });
        });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 6 })));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 6 })));
    });

    it('uses a late quote after an early Continue refusal', async () => {
        let resolveQuote;
        const quote = new Promise((resolve) => { resolveQuote = resolve; });
        const firstEstimate = new Promise(() => {});
        const messaging = host();
        messaging.estimateFee.mockReturnValue(quote);
        messaging.largeMultiSendEstimate.mockImplementation(({ feeRate }) => (
            feeRate === 1
                ? firstEstimate
                : Promise.resolve({ transactions: 3, fee: feeRate * 1_000, coinNeeded: feeRate * 2_000 })
        ));
        await review(messaging);

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The network fee is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        await act(async () => { resolveQuote({ normal: { rate: 7 } }); });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it('waits for the live quote before continuing', async () => {
        let resolveQuote;
        const messaging = host();
        messaging.estimateFee.mockReturnValue(new Promise((resolve) => { resolveQuote = resolve; }));
        await review(messaging);
        await screen.findByText('Transactions');

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The network fee is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        await act(async () => { resolveQuote({ normal: { rate: 7 } }); });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it('uses ordered relay-floor fallback rates after the live quote times out', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            const messaging = host();
            messaging.estimateFee.mockReturnValue(new Promise(() => {}));
            await review(messaging, DOGE);
            await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

            expect(screen.getByText('The network fee couldn’t be read. The lowest fee is used, so this may take longer.'))
                .toBeInTheDocument();
            const quoteCalls = messaging.estimateFee.mock.calls.length;
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            await waitFor(() => expect(messaging.estimateFee.mock.calls.length).toBeGreaterThan(quoteCalls));
            expect(screen.getByText('The network fee couldn’t be read. The lowest fee is used, so this may take longer.'))
                .toBeInTheDocument();
            fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
            fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
            const slider = screen.getByRole('slider', { name: 'Network fee' });
            const rates = [];
            for (const value of ['0', '1', '2']) {
                fireEvent.change(slider, { target: { value } });
                rates.push(messaging.largeMultiSendEstimate.mock.lastCall[0].feeRate);
            }
            expect(rates[0]).toBeLessThanOrEqual(rates[1]);
            expect(rates[1]).toBeLessThanOrEqual(rates[2]);
            expect([...document.querySelectorAll('[class*=sliderTickEta]')]).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each(['', '0', 'abc'])('treats the typed fee %j as a fee problem', async (typedFee) => {
        const messaging = host();
        await review(messaging, BTC, { initialFeeRate: 5 });
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        fireEvent.change(await screen.findByLabelText('Network fee amount (BTC)'), {
            target: { value: typedFee },
        });

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        const refusal = screen.getByTestId('large-send-refusal');
        expect(within(refusal).getByText('Choose a valid network fee')).toBeInTheDocument();
        expect(refusal).not.toHaveTextContent(/estimate|try again/i);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('describes the fallback rate actually in use and keeps the notice during retries', async () => {
        const vsize = 100_000;
        const messaging = host({
            estimate: ({ feeRate }) => ({
                transactions: 3,
                fee: feeRate * vsize,
                coinNeeded: feeRate * vsize * 2,
            }),
        });
        await review(messaging);
        await waitFor(() => expect(screen.getByText(
            'The network fee couldn’t be read. The lowest fee is used, so this may take longer.',
        )).toBeInTheDocument());

        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        fireEvent.change(await screen.findByLabelText('Network fee amount (BTC)'), {
            target: { value: '0.002' },
        });
        await waitFor(() => expect(screen.getByText(
            'The network fee couldn’t be read. Check the fee before you continue.',
        )).toBeInTheDocument());

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText(
            'The network fee couldn’t be read. Check the fee before you continue.',
        )).toBeInTheDocument();
    });

    it('applies a quote that arrives under confirm after Cancel and keeps a typed total', async () => {
        const vsize = 100_000;
        let resolveRetryQuote;
        const messaging = host({
            estimate: ({ feeRate }) => ({
                transactions: 3,
                fee: feeRate * vsize,
                coinNeeded: feeRate * vsize * 2,
            }),
        });
        messaging.estimateFee
            .mockResolvedValueOnce(null)
            .mockReturnValueOnce(new Promise((resolve) => { resolveRetryQuote = resolve; }));
        await review(messaging);
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        const feeInput = await screen.findByLabelText('Network fee amount (BTC)');
        fireEvent.change(feeInput, { target: { value: '0.002' } });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 2 })));

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => {
            resolveRetryQuote({ low: { rate: 3 }, normal: { rate: 7 }, fast: { rate: 11 } });
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

        expect(screen.getByRole('button', { name: 'Edit exact fee amount' }))
            .toHaveTextContent('0.002');
        fireEvent.click(document.querySelector('button[aria-label="Fast"]'));
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 11 })));
    });

    it('retries failed settings without opening confirm and then uses safe defaults', async () => {
        const messaging = host({ quote: { normal: { rate: 7 } } });
        messaging.getSettings.mockRejectedValue(new Error('unavailable'));
        await review(messaging);
        await screen.findByText('Transactions');
        await screen.findByText('The fee settings couldn’t be read. Try again.');

        const settingsCalls = messaging.getSettings.mock.calls.length;
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await waitFor(() => expect(messaging.getSettings.mock.calls.length)
            .toBeGreaterThan(settingsCalls));
        await waitFor(() => expect(screen.queryByText(
            'The fee settings couldn’t be read. Try again.',
        )).not.toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('reports a typed total as loading until its job size is measured', async () => {
        let resolveFirst;
        const first = new Promise((resolve) => { resolveFirst = resolve; });
        const messaging = host();
        messaging.largeMultiSendEstimate
            .mockReturnValueOnce(first)
            .mockImplementation(({ feeRate }) => Promise.resolve({
                transactions: 3,
                fee: feeRate * 100_000,
                coinNeeded: feeRate * 200_000,
            }));
        await review(messaging, BTC, { initialFeeRate: 5 });
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        fireEvent.change(await screen.findByLabelText('Network fee amount (BTC)'), {
            target: { value: '0.002' },
        });

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The estimate is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        expect(screen.queryByText('Choose a valid network fee before continuing.')).not.toBeInTheDocument();

        await act(async () => {
            resolveFirst({ transactions: 3, fee: 500_000, coinNeeded: 1_000_000 });
        });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 2 })));
        await waitFor(() => expect(screen.queryByText(
            'The estimate is still loading. Wait for it before continuing.',
        )).not.toBeInTheDocument());
    });

    it('retries a failed measurement before deriving a typed total', async () => {
        let failing = true;
        const messaging = host({
            estimate: ({ feeRate }) => {
                if (failing) throw new Error('estimate unavailable');
                return {
                    transactions: 3,
                    fee: feeRate * 100_000,
                    coinNeeded: feeRate * 200_000,
                };
            },
        });
        await review(messaging, BTC, { initialFeeRate: 5 });
        await waitFor(() => expect(screen.getByText('The estimate couldn’t be loaded. Try again.')).toBeTruthy());
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        fireEvent.change(await screen.findByLabelText('Network fee amount (BTC)'), {
            target: { value: '0.002' },
        });

        failing = false;
        const beforeRetry = messaging.largeMultiSendEstimate.mock.calls.length;
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await waitFor(() => expect(messaging.largeMultiSendEstimate.mock.calls.length).toBeGreaterThan(beforeRetry));
        expect(messaging.largeMultiSendEstimate.mock.calls.slice(beforeRetry))
            .toEqual(expect.arrayContaining([
                [expect.objectContaining({ feeRate: 5 })],
            ]));
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 2 })));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toBeTruthy();
    });

    it('times out settings and estimate reads and ignores their late answers', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            let answerSettings;
            let answerEstimate;
            let settingsPending = true;
            const settingsPromise = new Promise((resolve) => { answerSettings = resolve; });
            const messaging = host({ quote: { normal: { rate: 7 } } });
            messaging.getSettings.mockImplementation(() => (
                settingsPending ? settingsPromise : Promise.resolve({})
            ));
            messaging.largeMultiSendEstimate.mockReturnValue(new Promise((resolve) => { answerEstimate = resolve; }));
            await review(messaging);

            await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
            expect(screen.getByText('The fee settings couldn’t be read. Try again.')).toBeTruthy();
            settingsPending = false;
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            await act(async () => {});
            await act(async () => { answerSettings({ fees: { [BTC.chainId]: { strategy: 'fast' } } }); });
            expect(messaging.largeMultiSendEstimate)
                .not.toHaveBeenCalledWith(expect.objectContaining({ feeRate: 11 }));

            await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
            expect(screen.getByText('The estimate couldn’t be loaded. Try again.')).toBeTruthy();
            await act(async () => { answerEstimate({ transactions: 99, fee: 99, coinNeeded: 99 }); });
            expect(screen.getByText('The estimate couldn’t be loaded. Try again.')).toBeTruthy();
            expect(screen.queryByText('99', { selector: '[data-fact-value]' })).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('names the lowest fee only for a typed total that resolves to the relay floor', async () => {
        const vsize = 35_000;
        const messaging = host({
            quote: { low: { rate: 1 }, normal: { rate: 4 }, fast: { rate: 8 } },
            estimate: ({ feeRate }) => ({
                transactions: 3,
                fee: feeRate * vsize,
                coinNeeded: feeRate * vsize * 2,
            }),
        });
        await review(messaging, BTC, { initialFeeRate: 4 });
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '3' },
        });
        const input = await screen.findByLabelText('Network fee amount (BTC)');
        fireEvent.change(input, { target: { value: '0.002' } });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 6 })));
        fireEvent.blur(input);
        expect(screen.queryByText(/The lowest fee for this send/)).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Edit exact fee amount' }));
        const lowestInput = await screen.findByLabelText('Network fee amount (BTC)');
        fireEvent.change(lowestInput, { target: { value: '0.00034' } });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 1 })));
        fireEvent.blur(lowestInput);
        expect(screen.getByText('The lowest fee for this send is 0.00035.')).toBeTruthy();

        fireEvent.click(document.querySelector('button[aria-label="Slow"]'));
        expect(screen.queryByText(/The lowest fee for this send/)).toBeNull();
    });

    it('uses the Dogecoin relay floor when no quote is available', async () => {
        const messaging = host();
        await review(messaging, DOGE);
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 100 })));
    });

    it('never replaces a picked rate with a late quote', async () => {
        const messaging = host();
        let answer;
        messaging.estimateFee.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        await review(messaging);
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '2' },
        });
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await act(async () => { answer({ normal: { rate: 7 } }); });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 12 })));
    });

    it('waits for a late quote before opening confirm and then keeps that rate', async () => {
        const messaging = host();
        let answer;
        messaging.estimateFee.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        await review(messaging);
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await act(async () => { answer({ normal: { rate: 7 } }); });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it('keeps a rate the caller passed in', async () => {
        const messaging = host({ quote: { normal: { rate: 7 } } });
        await review(messaging, BTC, { initialFeeRate: 5 });
        await act(async () => {});
        expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 5 }));
    });
});
