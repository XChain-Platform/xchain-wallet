// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PollDetail } from '../../../packages/core/src/shared/routes/PollDetail.jsx';

const CHAIN = 'dogecoin-testnet';
const NOW_SECONDS = 1797995803;
const HEIGHT = 68204977;

// Mirror a finished poll as the explorer serves it: created 56 days before NOW,
// closed 145 blocks later, on a chain slower than its target interval.
const CLOSED_POLL = Object.freeze({
    action_index: '5794',
    block_index: '68025718',
    timestamp: '1793135319',
    end_block: '68025863',
    effective_close_block: '68025863',
    finalized_action_index: '5800',
    tick: 'MGRTEST',
    question: 'Delegation and ballot replacement',
    options: ['YES', 'NO'],
    tally_mode: 'approval',
    weight_mode: 'balance',
    max_selections: 1,
    poll_status: 'finalized',
    total_voters: '2',
    total_weight: '199',
    winning_option: 0,
});
const FINALIZE_ACTION = Object.freeze({
    action: 'VOTE',
    action_index: '5800',
    block_index: '68025863',
    poll_ref: '5794',
    timestamp: '1793141347',
});

function messagingFor(poll, getActionByIndex) {
    return {
        governancePoll: vi.fn().mockResolvedValue(poll),
        governancePollResults: vi.fn().mockResolvedValue({ data: [] }),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: HEIGHT }),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [] }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        governanceVotes: vi.fn().mockResolvedValue({ data: [] }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        ...(getActionByIndex ? { getActionByIndex } : {}),
    };
}

async function mount(poll, getActionByIndex) {
    const messaging = messagingFor(poll, getActionByIndex);
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <PollDetail walletId="wallet-1" chainId={CHAIN} pollIndex={5794} onBack={vi.fn()} />
        </MessagingProvider>,
    );
    await screen.findByRole('heading', { level: 2, name: poll.question });
    return messaging;
}

const hero = () => document.querySelector('[data-outcome-hero]').textContent;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_SECONDS * 1000);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('PollDetail closed age', () => {
    it('counts from the closing block time, not from blocks at the target interval', async () => {
        const read = vi.fn().mockResolvedValue(FINALIZE_ACTION);
        await mount(CLOSED_POLL, read);
        await waitFor(() => expect(hero()).toMatch(/Closed \d+ days ago/));
        expect(hero()).toContain('Closed 56 days ago');
        expect(read).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledWith({ chainId: CHAIN, actionIndex: '5800' });
    });

    it('uses the closing block time over the poll creation time', async () => {
        // Close it 10 days before NOW, though it opened 56 days before.
        const read = vi.fn().mockResolvedValue({ ...FINALIZE_ACTION, timestamp: String(NOW_SECONDS - 10 * 86400) });
        await mount(CLOSED_POLL, read);
        await waitFor(() => expect(hero()).toContain('Closed 10 days ago'));
    });

    it('shows the measured estimate, never other text, while the closing block time loads', async () => {
        let resolve;
        const read = vi.fn(() => new Promise((done) => { resolve = done; }));
        await mount(CLOSED_POLL, read);
        await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
        expect(hero()).toContain('Closed 56 days ago');
        expect(hero()).not.toContain('Voting closed');
        await act(async () => { resolve({ ...FINALIZE_ACTION, timestamp: String(NOW_SECONDS - 10 * 86400) }); });
        expect(hero()).toContain('Closed 10 days ago');
    });

    it.each([
        ['the shell has no action read', undefined],
        ['the action read fails', () => Promise.reject(new Error('Explorer returned HTTP 502'))],
        ['the action carries no time', () => Promise.resolve({ ...FINALIZE_ACTION, timestamp: null })],
        ['the action belongs to another poll', () => Promise.resolve({ ...FINALIZE_ACTION, poll_ref: '1', timestamp: String(NOW_SECONDS - 86400) })],
    ])('estimates from the pace since the poll opened when %s', async (_label, read) => {
        await mount(CLOSED_POLL, read && vi.fn(read));
        await waitFor(() => expect(hero()).toMatch(/Closed \d+ days ago/));
        expect(hero()).toContain('Closed 56 days ago');
    });

    it('estimates an early decision from its own close block, not the scheduled one', async () => {
        // Decide it a third of the way from the opening block to the tip.
        const opened = Number(CLOSED_POLL.block_index);
        await mount({
            ...CLOSED_POLL,
            decided_early: 1,
            timestamp: String(NOW_SECONDS - 60 * 86400),
            effective_close_block: String(opened + Math.round((HEIGHT - opened) / 3)),
            end_block: String(HEIGHT - 1),
        });
        await waitFor(() => expect(hero()).toContain('Closed 40 days ago'));
    });

    it('falls back to the target interval when the row has no time at all', async () => {
        await mount({ ...CLOSED_POLL, timestamp: null, finalized_action_index: null });
        await waitFor(() => expect(hero()).toContain('Closed 124 days ago'));
    });

    it('reads no closing action for an open poll', async () => {
        const read = vi.fn().mockResolvedValue(FINALIZE_ACTION);
        await mount({
            ...CLOSED_POLL, poll_status: 'open', end_block: String(HEIGHT + 1440), finalized_action_index: null,
        }, read);
        // Expect 1,440 blocks at the pace since the poll opened, about 27 seconds each.
        await waitFor(() => expect(hero()).toContain('Closes in 11 h'));
        expect(read).not.toHaveBeenCalled();
    });
});
