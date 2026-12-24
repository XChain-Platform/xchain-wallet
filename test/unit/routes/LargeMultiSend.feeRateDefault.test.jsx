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
const DOGE = Object.freeze({
    chainId: 'dogecoin-mainnet',
    from: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
    to: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
    nativeTick: 'DOGE',
});

function host({ quote = null, fees = undefined } = {}) {
    return {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
        largeMultiSendEstimate: vi.fn().mockResolvedValue({ transactions: 3, fee: 1_000, coinNeeded: 2_000 }),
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
    return screen.findByLabelText('Fee rate');
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('LargeMultiSend default fee rate', () => {
    it('starts from the live Normal quote of the source chain and sends the job at it', async () => {
        const messaging = host({ quote: { low: { rate: 3 }, normal: { rate: 7 }, fast: { rate: 11 } } });
        const field = await review(messaging);

        await waitFor(() => expect(field).toHaveValue('7'));
        expect(messaging.estimateFee).toHaveBeenCalledWith({ chainId: BTC.chainId });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 7 })));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 7 })));
    });

    it('rounds a fractional quote up to the whole number the field takes', async () => {
        const field = await review(host({ quote: { normal: { rate: 7.2 } } }));
        await waitFor(() => expect(field).toHaveValue('8'));
    });

    it('converts a Dogecoin quote to the per-byte rate the job uses', async () => {
        const field = await review(host({ quote: { normal: { rate: 1_230 } } }), DOGE);
        await waitFor(() => expect(field).toHaveValue('1230'));
    });

    it('follows the fee speed saved for the chain, as Send does', async () => {
        const field = await review(host({
            quote: { low: { rate: 3 }, normal: { rate: 7 }, fast: { rate: 11 } },
            fees: { [BTC.chainId]: { strategy: 'fast' } },
        }));
        await waitFor(() => expect(field).toHaveValue('11'));
    });

    it('follows the custom rate saved for the chain, as Send does', async () => {
        const field = await review(host({
            quote: { normal: { rate: 7 } },
            fees: { [BTC.chainId]: { strategy: 'custom', customSatsPerKb: 9_000 } },
        }));
        await waitFor(() => expect(field).toHaveValue('9'));
    });

    it('still uses the quote when the settings cannot be read', async () => {
        const messaging = host({ quote: { normal: { rate: 7 } } });
        messaging.getSettings.mockRejectedValue(new Error('unavailable'));
        const field = await review(messaging);
        await waitFor(() => expect(field).toHaveValue('7'));
    });

    it.each([
        ['answers null', async () => null],
        ['fails', async () => { throw new Error('offline'); }],
    ])('keeps 1 when the quote %s', async (_name, estimateFee) => {
        const messaging = host();
        messaging.estimateFee.mockImplementation(estimateFee);
        const field = await review(messaging);
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await act(async () => {});
        expect(field).toHaveValue('1');
    });

    it('never replaces a typed rate with a late quote', async () => {
        const messaging = host();
        let answer;
        messaging.estimateFee.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        const field = await review(messaging);
        fireEvent.change(field, { target: { value: '4' } });
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await act(async () => { answer({ normal: { rate: 7 } }); });
        expect(field).toHaveValue('4');
    });

    it('never changes the rate behind an open confirm dialog', async () => {
        const messaging = host();
        let answer;
        messaging.estimateFee.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        await review(messaging);
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        await act(async () => { answer({ normal: { rate: 7 } }); });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Send' }));
        await waitFor(() => expect(messaging.largeMultiSendStart)
            .toHaveBeenCalledWith(expect.objectContaining({ feeRate: 1 })));
    });

    it('keeps a rate the caller passed in', async () => {
        const messaging = host({ quote: { normal: { rate: 7 } } });
        const field = await review(messaging, BTC, { initialFeeRate: 5 });
        await act(async () => {});
        expect(field).toHaveValue('5');
    });
});
