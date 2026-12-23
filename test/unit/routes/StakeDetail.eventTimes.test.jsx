// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { StakeDetail } from '../../../packages/core/src/shared/routes/StakeDetail.jsx';

const ADDRESS = 'tb1qstakingtimesstakingtimesstakingtimes';
const HEIGHT = 1000;
const daysAgo = (days) => Math.floor(Date.now() / 1000) - days * 86400;
const dateText = (seconds) => `~${new Date(seconds * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

afterEach(cleanup);

function mount({ stakes, delegations = [] }) {
    render(
        <MessagingProvider
            shell="web"
            messaging={{
                getStakesForAddress: vi.fn().mockResolvedValue(stakes),
                getDelegationsForAddress: vi.fn().mockResolvedValue(delegations),
                getRewardsForAddress: vi.fn().mockResolvedValue([]),
                getRewardClaimsForAddress: vi.fn().mockResolvedValue([]),
                getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: HEIGHT }),
            }}
        >
            <StakeDetail walletId="wallet-times" kind="validator" chainId="bitcoin-testnet" address={ADDRESS} onBack={vi.fn()} />
        </MessagingProvider>,
    );
}

describe('StakeDetail event times', () => {
    it('dates the stake and its delegation from their own block times', async () => {
        const stakedAt = daysAgo(40);
        const delegatedAt = daysAgo(30);
        mount({
            stakes: [{ action_index: 1, amount: '25000', asset: 'XCHAIN', status: 'valid', block_index: '900', timestamp: String(stakedAt) }],
            delegations: [{ action_index: 2, signing_pubkey: '02'.padEnd(66, 'a'), status: 'valid', block_index: '910', timestamp: String(delegatedAt) }],
        });
        await screen.findByRole('img', { name: /^Staked\./ });
        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        const details = screen.getByRole('list', { name: 'Stake details' });
        const row = (label) => within(details).getByText(label).closest('li');
        await waitFor(() => expect(row('Staked on')).toHaveTextContent(dateText(stakedAt)));
        expect(row('Since')).toHaveTextContent(dateText(delegatedAt));
        expect(row('Active days')).toHaveTextContent('about 40');
    });

    it('keeps old stake changes out of the last week of the chart', async () => {
        // Give the ended stake a time only for its start, 10 blocks before its end.
        mount({
            stakes: [
                { action_index: 1, amount: '25000', asset: 'XCHAIN', status: 'valid', block_index: '400', timestamp: String(daysAgo(200)) },
                { action_index: 2, amount: '5000', asset: 'XCHAIN', status: 'valid', block_index: '500', deactivation_block: '510', timestamp: String(daysAgo(100)) },
            ],
        });
        await screen.findByRole('img', { name: /^Staked\./ });
        const change = await screen.findByLabelText(/^1W change/);
        expect(change).toHaveTextContent('+0 XCHAIN');
    });
});
