// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PollDetail } from '../../../packages/core/src/shared/routes/PollDetail.jsx';

const CHAIN = 'bitcoin-mainnet';
const VOTER = 'bc1qrevoterrevoterrevoterrevoterrevoter0';
const ADDRESS = {
    id: 'address-1',
    address: 'bc1qvotervotervotervotervotervoterxx',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};

// An open poll as the explorer serves it, with a close block far away.
const OPEN_POLL = Object.freeze({
    action_index: '653',
    tick: 'XCHAIN',
    question: 'Red, Green or Blue',
    options: ['Red', 'Green', 'Blue'],
    tally_mode: 'approval',
    weight_mode: 'balance',
    max_selections: 1,
    end_block: '9999999999',
    poll_status: 'open',
    total_voters: null,
    total_weight: null,
    winning_option: null,
});

// The voter chose Blue, then voted again for Green.
const BALLOTS = Object.freeze([
    { action: 'VOTE', action_index: '665', block_index: '167412', choice: 1, poll_index: '653', share: '1', source: VOTER, status: 'valid', tx_hash: '16'.padEnd(64, '0') },
    { action: 'VOTE', action_index: '664', block_index: '167411', choice: 2, poll_index: '653', share: '1', source: VOTER, status: 'valid', tx_hash: '6d'.padEnd(64, '0') },
]);

function messagingFor(poll, ballots) {
    return {
        governancePoll: vi.fn().mockResolvedValue(poll),
        governancePollResults: vi.fn().mockResolvedValue({ data: [] }),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 167500 }),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: ADDRESS.id } }),
        governanceVotes: vi.fn().mockImplementation(({ type }) => Promise.resolve({ data: type === 'poll' ? ballots : [] })),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        composeForConfirm: vi.fn(),
    };
}

async function mount(poll, ballots) {
    render(
        <MessagingProvider shell="web" messaging={messagingFor(poll, ballots)}>
            <PollDetail walletId="wallet-1" chainId={CHAIN} pollIndex={653} onBack={vi.fn()} />
        </MessagingProvider>,
    );
    await screen.findByRole('heading', { level: 2, name: poll.question });
    await waitFor(() => expect(document.querySelector('[data-poll-hero-counts]')).not.toBeNull());
    return document.querySelector('[data-outcome-hero]');
}

afterEach(cleanup);

describe('PollDetail after a voter votes again', () => {
    it('counts only the latest ballot in the hero and in Details', async () => {
        const hero = await mount(OPEN_POLL, BALLOTS);
        expect(hero.querySelector('[data-poll-hero-counts]').textContent).toBe('1 vote · 1 voter');

        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        const panel = screen.getByRole('tabpanel', { name: 'Details' });
        const facts = Object.fromEntries([...panel.querySelectorAll('dt')]
            .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
        expect(facts['Votes cast']).toBe('1');
        expect(facts.Voters).toBe('1');
    });

    it('keeps the frozen shares beside each option once the poll is finalized', async () => {
        const finalized = { ...OPEN_POLL, poll_status: 'finalized', winning_option: 1, total_voters: 1 };
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    ...messagingFor(finalized, BALLOTS),
                    governancePollResults: vi.fn().mockResolvedValue({
                        data: [{ option_index: 1, total_weight: '250', voter_count: 1 }],
                    }),
                }}
            >
                <PollDetail walletId="wallet-1" chainId={CHAIN} pollIndex={653} onBack={vi.fn()} />
            </MessagingProvider>,
        );
        await screen.findByRole('heading', { level: 2, name: finalized.question });
        await waitFor(() => expect(document.querySelector('[data-outcome-hero] ul li')?.textContent).toMatch(/%$/));
        const hero = document.querySelector('[data-outcome-hero]');
        expect([...hero.querySelector('ul').querySelectorAll('li')].map((li) => li.textContent))
            .toEqual(['Red0%', 'Green100%', 'Blue0%']);
    });
});
