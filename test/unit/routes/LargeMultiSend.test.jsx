// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import {
    LargeMultiSend,
    LargeMultiSendResumeBanner,
} from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';

const CHAIN = 'bitcoin-mainnet';
const FROM = '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr';
const ALICE = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const BOB = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';

function host({ jobs = [], statuses = {}, startStatus = null } = {}) {
    const messaging = {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs }),
        largeMultiSendStart: vi.fn().mockResolvedValue({ jobId: 'job-new' }),
        largeMultiSendStatus: vi.fn().mockImplementation(({ jobId }) => Promise.resolve(
            jobId === 'job-new' ? startStatus : statuses[jobId],
        )),
        largeMultiSendResume: vi.fn().mockResolvedValue({ jobId: 'job-old' }),
    };
    return messaging;
}

function mount(messaging, { balances = { BTC: '10' } } = {}) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <LargeMultiSend
                walletId="wallet-a"
                chainId={CHAIN}
                from={FROM}
                balances={balances}
                divisibilityByTick={{ BTC: 8 }}
                nativeTick="BTC"
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
}

async function uploadCsv(text, name = 'recipients.csv') {
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([text], name, { type: 'text/csv' })] },
    });
    await screen.findByText('Recipients in this file');
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('LargeMultiSend upload and review', () => {
    it('picks the token for a two-column file, reports invalid rows, and merges duplicates', async () => {
        mount(host());

        expect(await screen.findByText('Token for a two-column file')).toBeInTheDocument();
        expect(screen.getByText('Available: 10 BTC')).toBeInTheDocument();

        await uploadCsv([
            `${ALICE},1`,
            `${ALICE},2`,
            'not-an-address,3',
        ].join('\n'));

        expect(screen.getByText('Address is invalid.')).toBeInTheDocument();
        const invalid = screen.getByText('Invalid rows').parentElement;
        const duplicates = screen.getByText('Duplicate groups').parentElement;
        expect(invalid).toHaveTextContent('1');
        expect(duplicates).toHaveTextContent('1');
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));

        expect(screen.getByText('Duplicate groups').parentElement).toHaveTextContent('0');
        expect(screen.queryByRole('button', { name: 'Merge Duplicates' })).not.toBeInTheDocument();
    });

    it('blocks Continue when a token total exceeds its balance', async () => {
        mount(host(), { balances: { BTC: '1' } });
        await uploadCsv(`${ALICE},2`);

        expect(screen.getByText('2 of 1 available')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    });
});

describe('LargeMultiSend confirmation and progress', () => {
    it('opens the job panel directly from the ordinary Send view banner', async () => {
        const stopped = {
            state: 'stopped',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'stopped', txids: ['tx-banner'] }],
            stoppedReason: 'The connection was lost.',
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...stopped }],
            statuses: { 'job-old': stopped },
        });
        const open = vi.fn();
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSendResumeBanner walletId="wallet-a" onOpen={open} />
            </MessagingProvider>,
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        expect(open).toHaveBeenCalledOnce();
        cleanup();

        mount(messaging);

        expect(await screen.findByText('Batch 1 stopped: The connection was lost.')).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('confirms once, starts exactly once, and links every transaction to the explorer', async () => {
        const messaging = host({
            startStatus: {
                state: 'running',
                batchIndex: 0,
                batchCount: 2,
                batches: [
                    { index: 0, state: 'broadcast', txids: ['tx-one'] },
                    { index: 1, state: 'planned', txids: [] },
                ],
                stoppedReason: null,
            },
        });
        mount(messaging);
        await uploadCsv(`${ALICE},1\n${BOB},2`);

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getByRole('button', { name: 'Confirm Send' });
        fireEvent.click(confirm);
        fireEvent.click(confirm);

        await screen.findByText('Sending batch 1 of 2.');
        expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(messaging.largeMultiSendStart).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            chainId: CHAIN,
            from: FROM,
            rows: [
                { address: ALICE, tick: 'BTC', amount: '1' },
                { address: BOB, tick: 'BTC', amount: '2' },
            ],
            feeRate: 1,
        });
        expect(messaging.largeMultiSendStatus).toHaveBeenCalledOnce();
        const link = screen.getByRole('link', { name: /tx-one/ });
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(link.getAttribute('href')).toContain('/tx/tx-one');
    });

    it('opens an unfinished stopped job without resuming, then resumes exactly once', async () => {
        const stopped = {
            state: 'stopped',
            batchIndex: 1,
            batchCount: 3,
            chainId: CHAIN,
            batches: [
                { index: 0, state: 'broadcast', txids: ['tx-old'] },
                { index: 1, state: 'stopped', txids: ['tx-stopped'] },
                { index: 2, state: 'planned', txids: [] },
            ],
            stoppedReason: 'The network fee changed.',
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...stopped }],
            statuses: { 'job-old': stopped },
        });
        mount(messaging);

        expect(await screen.findByText('Large Send Waiting')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('Batch 2 stopped: The network fee changed.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-old/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-stopped/ })).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-old',
        });
    });

    it('offers Resume for a job a reload interrupted, then resumes exactly once', async () => {
        const interrupted = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'signed', txids: [] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...interrupted }],
            statuses: { 'job-old': interrupted },
        });
        mount(messaging);

        expect(await screen.findByText('Large Send Waiting')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('Sending batch 1 of 1.')).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-old',
        });
    });

    it('shows the done state after an opened job completes', async () => {
        const listed = {
            jobId: 'job-old',
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', txids: [] }],
            stoppedReason: null,
        };
        const complete = {
            state: 'complete',
            batchIndex: 0,
            batchCount: 1,
            batches: [{ index: 0, state: 'confirmed', txids: ['tx-done'] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [listed],
            statuses: { 'job-old': complete },
        });
        mount(messaging);

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('Every batch is done.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-done/ })).toBeInTheDocument();
    });
});
