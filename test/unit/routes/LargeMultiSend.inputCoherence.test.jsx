// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { LargeMultiSend } from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';

const dogeAddress = base58check(sha256);
const BTC_CHAIN = 'bitcoin-mainnet';
const DOGE_CHAIN = 'dogecoin-mainnet';
const BTC_FROM_A = '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr';
const BTC_FROM_B = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const DOGE_FROM_A = dogeAddress.encode(new Uint8Array([30, ...new Uint8Array(20).fill(1)]));
const DOGE_FROM_B = dogeAddress.encode(new Uint8Array([30, ...new Uint8Array(20).fill(2)]));
const DOGE_TO = dogeAddress.encode(new Uint8Array([30, ...new Uint8Array(20).fill(3)]));

function permutations(values) {
    if (values.length === 1) return [values];
    return values.flatMap((value, index) => permutations(values.filter((_, i) => i !== index))
        .map((rest) => [value, ...rest]));
}

function host() {
    return {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
        largeMultiSendEstimate: vi.fn().mockResolvedValue({ transactions: 1, fee: 1_000, coinNeeded: 2_000 }),
        largeMultiSendStart: vi.fn().mockResolvedValue({ jobId: 'job-new' }),
        largeMultiSendStatus: vi.fn().mockResolvedValue({
            state: 'running', batchIndex: 0, batchCount: 1, batches: [],
        }),
        getSettings: vi.fn().mockResolvedValue({ activeNetwork: 'mainnet' }),
        getAddressesByChain: vi.fn().mockResolvedValue({
            [BTC_CHAIN]: [{ id: 'btc-a', address: BTC_FROM_A }, { id: 'btc-b', address: BTC_FROM_B }],
            [DOGE_CHAIN]: [{ id: 'doge-a', address: DOGE_FROM_A }, { id: 'doge-b', address: DOGE_FROM_B }],
        }),
        getActiveAddresses: vi.fn().mockImplementation((_walletId, accountId) => Promise.resolve({
            [BTC_CHAIN]: { address: accountId === 'account-b' ? BTC_FROM_B : BTC_FROM_A },
            [DOGE_CHAIN]: { address: accountId === 'account-b' ? DOGE_FROM_B : DOGE_FROM_A },
        })),
        getAddressBalances: vi.fn().mockImplementation((chainId) => Promise.resolve({
            native: {
                tick: chainId === DOGE_CHAIN ? 'DOGE' : 'BTC', divisibility: 8, quantity: '100000000000',
            },
            tokens: [{ tick: 'XCHAIN', divisibility: 8, quantity: '100000000000' }],
            unavailable: [],
        })),
        estimateFee: vi.fn().mockResolvedValue({ normal: { rate: 7 } }),
    };
}

async function chooseFile(text, name) {
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([text], name, { type: 'text/csv' })] },
    });
    await screen.findByTestId('confirm-sentence');
}

async function backToFileStep() {
    fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
    await screen.findByText('Choose a CSV File');
}

async function reviewRetainedFile() {
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByTestId('confirm-sentence');
    await backToFileStep();
}

async function pickDogecoin() {
    fireEvent.click(await screen.findByRole('button', { name: /^Network: / }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Network' }))
        .getByRole('button', { name: 'Select Dogecoin' }));
    await screen.findByRole('button', { name: 'Network: Dogecoin' });
    await waitFor(() => expect(screen.getByLabelText('Large send CSV file')).toBeEnabled());
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('LargeMultiSend input coherence', () => {
    it.each(permutations(['token', 'network', 'address', 'file']))(
        're-reads the retained file and starts the reviewed rows after %s, %s, %s, %s',
        async (...order) => {
            const messaging = host();
            let accountId = 'account-a';
            const view = render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <LargeMultiSend walletId="wallet-a" accountId={accountId} onBack={() => {}} />
                </MessagingProvider>,
            );
            await chooseFile(`${DOGE_TO},1`, 'first.csv');
            await backToFileStep();

            for (const change of order) {
                if (change === 'token') {
                    fireEvent.click(screen.getByLabelText('Token for a two-column file'));
                    fireEvent.click(screen.getByRole('option', { name: /XCHAIN.*Available:/ }));
                } else if (change === 'network') {
                    await pickDogecoin();
                } else if (change === 'address') {
                    accountId = 'account-b';
                    view.rerender(
                        <MessagingProvider shell="web" messaging={messaging}>
                            <LargeMultiSend walletId="wallet-a" accountId={accountId} onBack={() => {}} />
                        </MessagingProvider>,
                    );
                    await waitFor(() => expect(messaging.getAddressBalances)
                        .toHaveBeenCalledWith(expect.any(String), expect.stringMatching(new RegExp(`(?:${BTC_FROM_B}|${DOGE_FROM_B})`))));
                } else {
                    await chooseFile(`${DOGE_TO},2`, 'second.csv');
                    await backToFileStep();
                    continue;
                }
                await reviewRetainedFile();
            }

            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            expect(await screen.findByText('Send 2 XCHAIN to 1 person')).toBeInTheDocument();
            await screen.findByText('Transaction');
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            fireEvent.click(within(await screen.findByRole('dialog'))
                .getByRole('button', { name: 'Confirm Send' }));

            await waitFor(() => expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce());
            expect(messaging.largeMultiSendStart).toHaveBeenCalledWith(expect.objectContaining({
                chainId: DOGE_CHAIN,
                from: DOGE_FROM_B,
                rows: [{ address: DOGE_TO, tick: 'XCHAIN', amount: '2' }],
            }));
        },
        20_000,
    );
});
