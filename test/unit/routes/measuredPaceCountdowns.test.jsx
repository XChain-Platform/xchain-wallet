// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PollDetail } from '../../../packages/core/src/shared/routes/PollDetail.jsx';
import { StakeDetail } from '../../../packages/core/src/shared/routes/StakeDetail.jsx';
import { StakingList } from '../../../packages/core/src/shared/routes/StakingList.jsx';
import { ContractStakeRoute } from '../../helpers/stakingFormRoutes.jsx';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qpacepacepacepacepacepacepacepacepace';
const NOW_SECONDS = 1797995803;
const HEIGHT = 10_000;

// Place a row 1,000 blocks back at 1,200 seconds a block, twice the bitcoin target.
const STAMP = Object.freeze({ block_index: String(HEIGHT - 1000), timestamp: String(NOW_SECONDS - 1000 * 1200) });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_SECONDS * 1000);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const watermark = () => vi.fn().mockResolvedValue({ watermark: HEIGHT });
const dateText = (blocksAhead, secondsPerBlock) => new Date((NOW_SECONDS + blocksAhead * secondsPerBlock) * 1000)
    .toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

describe('open poll countdown', () => {
    async function closesIn(poll) {
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    governancePoll: vi.fn().mockResolvedValue({
                        action_index: 7, tick: 'VOTE', question: 'Which channel', options: ['A', 'B'],
                        tally_mode: 'approval', weight_mode: 'balance', max_selections: 1, poll_status: 'open', ...poll,
                    }),
                    getIndexerWatermark: watermark(),
                    getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [] }),
                    getActiveAddresses: vi.fn().mockResolvedValue({}),
                    governanceVotes: vi.fn().mockResolvedValue({ data: [] }),
                    getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
                    signerReady: vi.fn().mockResolvedValue({ ready: true }),
                }}
            >
                <PollDetail walletId="wallet-1" chainId={CHAIN} pollIndex={7} onBack={vi.fn()} />
            </MessagingProvider>,
        );
        await screen.findByRole('heading', { level: 2, name: 'Which channel' });
        const chips = [...document.querySelectorAll('[data-outcome-hero] [data-outcome-chip]')];
        return chips.map((chip) => chip.textContent).find((text) => text.startsWith('Closes in'));
    }

    it('counts blocks left at the pace since the poll opened', async () => {
        expect(await closesIn({ ...STAMP, end_block: HEIGHT + 720 })).toBe('Closes in 10 days');
    });

    it('keeps the target interval when the poll has no time', async () => {
        expect(await closesIn({ block_index: STAMP.block_index, end_block: HEIGHT + 720 })).toBe('Closes in 5 days');
    });

    it('keeps the target interval while the poll is only a few blocks old', async () => {
        expect(await closesIn({
            block_index: HEIGHT - 1, timestamp: NOW_SECONDS - 7200, end_block: HEIGHT + 720,
        })).toBe('Closes in 5 days');
    });
});

describe('stake countdowns', () => {
    it('counts the validator cooldown at the measured pace', async () => {
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    getStakesForAddress: vi.fn().mockResolvedValue([{
                        ...STAMP, action_index: 1, amount: '10', asset: 'XCHAIN', status: 'valid', deactivation_block: HEIGHT + 144,
                    }]),
                    getDelegationsForAddress: vi.fn().mockResolvedValue([]),
                    getRewardsForAddress: vi.fn().mockResolvedValue([]),
                    getRewardClaimsForAddress: vi.fn().mockResolvedValue([]),
                    getIndexerWatermark: watermark(),
                }}
            >
                <StakeDetail walletId="w" kind="validator" chainId={CHAIN} address={ADDRESS} onBack={vi.fn()} onStakeMore={vi.fn()} onUnstake={vi.fn()} />
            </MessagingProvider>,
        );
        await waitFor(() => expect(screen.getAllByText(/cooldown runs, about 2 days left/).length).toBeGreaterThan(0));
        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        const details = screen.getByRole('list', { name: 'Stake details' });
        expect(within(details).getByText('Cooldown left').closest('li')).toHaveTextContent('144 blocks (about 2 days)');
    });

    it('counts the contract cooldown and lock terms at the measured pace', async () => {
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    getContractByActionIndex: vi.fn().mockResolvedValue({ action_index: 55, tick: 'EXAMPLE', cooldown_blocks: 288 }),
                    getContractStakesForAddress: vi.fn().mockResolvedValue([{
                        ...STAMP, action_index: 1, target_contract_index: '55', tick: 'EXAMPLE', amount: '10', status: 'valid',
                    }]),
                    getContractUnstakesForAddress: vi.fn().mockResolvedValue([{
                        action_index: 2, target_contract_index: '55', tick: 'EXAMPLE', amount: '4', status: 'valid',
                        cooldown_end_block: HEIGHT + 144,
                    }]),
                    getSlashEventsForAddress: vi.fn().mockResolvedValue([]),
                    getIndexerWatermark: watermark(),
                }}
            >
                <StakeDetail walletId="w" kind="contract" chainId={CHAIN} address={ADDRESS} contractActionIndex="55" onBack={vi.fn()} />
            </MessagingProvider>,
        );
        fireEvent.click(await screen.findByRole('tab', { name: 'Details' }));
        const details = screen.getByRole('list', { name: 'Stake details' });
        const row = (label) => within(details).getByText(label).closest('li');
        await waitFor(() => expect(row('Cooldown left')).toHaveTextContent('144 blocks (about 2 days)'));
        expect(row('Lock terms')).toHaveTextContent('288 block cooldown to unstake, about 4 days');
    });

    it('dates every list row from one measured pace and one tip read', async () => {
        const read = (rows) => vi.fn().mockResolvedValue(rows);
        const getIndexerWatermark = watermark();
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ id: 'a1', address: ADDRESS }] }),
                    getStakesForAddress: read([
                        { ...STAMP, stake_id: 's1', amount: '10', status: 'valid' },
                        { stake_id: 's2', amount: '20', status: 'valid', block_index: HEIGHT - 1, activation_block: HEIGHT + 1440 },
                    ]),
                    getDelegationsForAddress: read([]),
                    getRewardsForAddress: read([]),
                    getRewardClaimsForAddress: read([]),
                    getContractStakesForAddress: read([
                        { stake_id: 's3', target_contract_index: '55', tick: 'EXAMPLE', amount: '9', status: 'valid', block_index: HEIGHT - 5 },
                    ]),
                    getContractUnstakesForAddress: read([
                        { target_contract_index: '55', tick: 'EXAMPLE', amount: '9', status: 'valid', cooldown_end_block: HEIGHT + 2880 },
                    ]),
                    getIndexerWatermark,
                }}
            >
                <StakingList walletId="w" onOpenStake={vi.fn()} onBack={vi.fn()} />
            </MessagingProvider>,
        );
        await waitFor(() => expect(document.body.textContent)
            .toContain(`Locked: 1440 blocks to go (~${dateText(1440, 1200)})`));
        expect(document.body.textContent).toContain(`Releasing: 2880 blocks to go (~${dateText(2880, 1200)})`);
        expect(getIndexerWatermark).toHaveBeenCalledTimes(1);
    });

    it('gives the contract cooldown hint at the pace since the contract was deployed', async () => {
        const getIndexerWatermark = watermark();
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    getAddressesByChain: vi.fn().mockResolvedValue({
                        [CHAIN]: [{ id: 'a1', address: ADDRESS, publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }],
                    }),
                    getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: 'a1', address: ADDRESS } }),
                    getContractByActionIndex: vi.fn().mockResolvedValue({ ...STAMP, action_index: 55, cooldown_blocks: 288 }),
                    getContractStakesForAddress: vi.fn().mockResolvedValue([]),
                    getTokenInfo: vi.fn().mockResolvedValue(null),
                    getBalances: vi.fn().mockResolvedValue([]),
                    getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
                    signerReady: vi.fn().mockResolvedValue({ ready: true }),
                    getIndexerWatermark,
                }}
            >
                <ContractStakeRoute walletId="w" chainId={CHAIN} contractActionIndex="55" initialMode="stake" onBack={vi.fn()} onDone={vi.fn()} />
            </MessagingProvider>,
        );
        const stakeOn = await screen.findByRole('group', { name: 'Stake On' });
        await waitFor(() => expect(stakeOn).toHaveAccessibleDescription('Unstaking takes about 4 days (288 blocks)'));
        expect(getIndexerWatermark).toHaveBeenCalledTimes(1);
    });
});
