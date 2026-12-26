// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { LargeMultiSend } from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';

const CHAIN = 'bitcoin-mainnet';
const FROM = '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr';
const ALICE = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const BOB = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const polling = vi.hoisted(() => ({ callback: null }));

vi.mock('../../../packages/core/src/shared/utils/visibleInterval.js', () => ({
    startVisibleInterval: (callback) => {
        polling.callback = callback;
        return () => {
            if (polling.callback === callback) polling.callback = null;
        };
    },
}));

function status(batchIndex, state = 'running') {
    return {
        state,
        batchIndex,
        batchCount: 2,
        batches: [0, 1].map((index) => ({
            index,
            state: index < batchIndex ? 'confirmed' : 'planned',
            txids: index < batchIndex ? [`tx-${index + 1}`] : [],
        })),
        stoppedReason: null,
    };
}

async function poll() {
    await act(async () => { await polling.callback?.(); });
}

// Confirm a two-row send whose start request stays open until it is settled.
async function confirmHeldStart() {
    let settle;
    const messaging = {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
        largeMultiSendEstimate: vi.fn().mockResolvedValue({ jobId: 'job-new', transactions: 5, fee: 1_000, coinNeeded: 2_000 }),
        largeMultiSendStart: vi.fn(() => new Promise((resolve, reject) => { settle = { resolve, reject }; })),
        largeMultiSendStatus: vi.fn().mockResolvedValue(status(0)),
        largeMultiSendResume: vi.fn(),
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <LargeMultiSend
                walletId="wallet-a"
                chainId={CHAIN}
                from={FROM}
                balances={{ BTC: '10' }}
                divisibilityByTick={{ BTC: 8 }}
                nativeTick="BTC"
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
    const file = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(file).toBeEnabled());
    fireEvent.change(file, {
        target: { files: [new File([`${ALICE},1\n${BOB},2`], 'list.csv', { type: 'text/csv' })] },
    });
    await screen.findByText('Recipients in this file');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Send' }));
    await waitFor(() => expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce());
    messaging.largeMultiSendList.mockResolvedValue({
        jobs: [{ jobId: 'job-new', chainId: CHAIN, ...status(0) }],
    });
    return { messaging, settle };
}

afterEach(() => {
    cleanup();
    polling.callback = null;
    vi.restoreAllMocks();
});

describe('LargeMultiSend progress while the start request is open', () => {
    it('leaves the dialog for the progress view and counts batches without a reload', async () => {
        const { messaging, settle } = await confirmHeldStart();

        await poll();
        expect(screen.getByText('Sending to group 1 of 2. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();

        messaging.largeMultiSendStatus.mockResolvedValue(status(1));
        await poll();
        expect(screen.getByText('Sending to group 2 of 2. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open Send to group 1.*Confirmed/ })).toBeInTheDocument();

        messaging.largeMultiSendStatus.mockResolvedValue(status(1, 'complete'));
        await act(async () => { settle.resolve({ jobId: 'job-new' }); });
        expect(await screen.findByText('All payments are recorded.')).toBeInTheDocument();
        expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('goes back to the dialog with the error when the start fails part way', async () => {
        const { settle } = await confirmHeldStart();
        await poll();
        expect(screen.getByText('Sending to group 1 of 2. Keep the wallet open.')).toBeInTheDocument();

        await act(async () => { settle.reject(new Error('encoder offline')); });
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('alert')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Confirm Send' })).toBeEnabled();
        expect(screen.queryByText(/Sending to group/)).not.toBeInTheDocument();
    });

    it('asks for a check first, and never to try again, when the start loses its reply', async () => {
        const CHECK_FIRST = 'Check your activity first: it may already have gone through.';
        const { settle } = await confirmHeldStart();
        await act(async () => {
            settle.reject(Object.assign(new Error(CHECK_FIRST), { name: 'RuntimeConnectionError', code: 'RUNTIME_DISCONNECTED', userFacing: true }));
        });
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('alert')).toHaveTextContent(CHECK_FIRST);
        expect(document.body).toHaveTextContent(CHECK_FIRST);
        expect(document.body).not.toHaveTextContent(/try again/i);
    });

    // Batch 1 signed with its first transaction out keeps the signed state.
    const signedFirst = { ...status(0), batches: [{ index: 0, state: 'signed', txids: ['tx-1'] }, { index: 1, state: 'planned', txids: [] }] };
    it.each([
        ['the encoder refuses batch 2', status(1), 2, Object.assign(new Error('Encoder RPC error: dust'), { name: 'SDKEncoderError' })],
        ['the encoder is offline', status(1), 2, new Error('encoder offline')],
        ['the second half of batch 1 fails', signedFirst, 1, new Error('encoder offline')],
    ])('says to check first and names the unfinished batch when %s', async (_name, reached, batch, failure) => {
        const { messaging, settle } = await confirmHeldStart();
        await poll();
        messaging.largeMultiSendList.mockResolvedValue({ jobs: [{ jobId: 'job-new', chainId: CHAIN, ...reached }] });
        await act(async () => { settle.reject(failure); });

        const text = `Check your activity first: it may already have gone through. An unfinished large send is at batch ${batch} of 2.`;
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('alert')).toHaveTextContent(text);
        expect(screen.getAllByText(text)).toHaveLength(2);
        expect(document.body).not.toHaveTextContent(/try again|dust|encoder/i);
        expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('keeps its own error when only another large send has sent a batch', async () => {
        const { messaging, settle } = await confirmHeldStart();
        messaging.largeMultiSendList.mockResolvedValue({
            jobs: [{ jobId: 'job-old', chainId: CHAIN, ...status(1) }, { jobId: 'job-new', chainId: CHAIN, ...status(0) }],
        });
        await act(async () => { settle.reject(new Error('encoder offline')); });
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('alert')).toHaveTextContent('encoder offline');
        expect(document.body).not.toHaveTextContent(/Check your activity first/);
    });

    it('stays on the start screen when Done is pressed before the start answers', async () => {
        const { messaging, settle } = await confirmHeldStart();
        await poll();
        messaging.largeMultiSendStatus.mockResolvedValue(status(1, 'complete'));
        await poll();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(await screen.findByLabelText('Large send CSV file')).toBeInTheDocument();

        await act(async () => { settle.resolve({ jobId: 'job-new' }); });
        expect(screen.queryByText('All payments are recorded.')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Large send CSV file')).toBeInTheDocument();
    });
});
