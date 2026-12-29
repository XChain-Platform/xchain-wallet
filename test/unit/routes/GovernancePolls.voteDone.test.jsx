// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Check that Done leaves the vote result: back to the poll in the wide
// Governance panel, back along the route when the poll page stands alone.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { GovernancePolls } from '../../../packages/core/src/shared/routes/GovernancePolls.jsx';
import { PollDetail } from '../../../packages/core/src/shared/routes/PollDetail.jsx';
import { resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = Object.freeze({
    id: 'address-1',
    address: 'bc1qvotervotervotervotervotervoterxx',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});
const POLL = Object.freeze({
    action_index: 11,
    block_index: 90,
    tick: 'VOTE',
    question: 'Ship the release?',
    options: ['Yes', 'No'],
    tally_mode: 'approval',
    weight_mode: 'balance',
    max_selections: 1,
    end_block: 500,
    source: 'bc1qcreatorcreatorcreatorcreatorcrea',
    poll_status: 'open',
});

let layoutWidth = 0;
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
        if (this.hasAttribute('data-list-detail')) {
            return { width: layoutWidth, height: 800, top: 0, left: 0, right: layoutWidth, bottom: 800, x: 0, y: 0, toJSON() {} };
        }
        return realRect.call(this);
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetWalletModes();
    layoutWidth = 0;
    globalThis.localStorage?.clear();
});

async function drain(rounds = 40) {
    for (let i = 0; i < rounds; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
    }
}

async function click(element, rounds = 60) {
    await act(async () => {
        fireEvent.click(element);
        await drain(rounds);
    });
}

// Serve one wallet and one open yes or no poll; the ballot signs and broadcasts.
function harness({ castResult = { txid: 'tx-vote' } } = {}) {
    const calls = { cast: 0 };
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({ [CHAIN]: { id: ADDRESS.id } }),
        governancePolls: () => Promise.resolve({ data: [POLL] }),
        governancePoll: () => Promise.resolve(POLL),
        governancePollResults: () => Promise.resolve({ data: [] }),
        governanceVotes: () => Promise.resolve({ data: [] }),
        getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
        getSettings: () => Promise.resolve({ walletMode: 'full', preflightPrivacy: 'off' }),
        listWallets: () => Promise.resolve([{ id: 'wallet-1', walletMode: 'full' }]),
        signerReady: () => Promise.resolve({ ready: true }),
        getSignerStatus: () => Promise.resolve({ status: 'unlocked' }),
        composeVoteForConfirm: () => Promise.resolve({ psbt: 'bb00', encoding: 'psbt', actionString: 'VOTE|0|11|0', version: 1 }),
        preflight: () => Promise.resolve({ verdict: 'pass', findings: [] }),
        castBallotAction: () => {
            calls.cast += 1;
            return Promise.resolve(castResult);
        },
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            return () => Promise.resolve({});
        },
    });
    return { messaging, calls };
}

// Find the split's detail panel, the outer of the two regions named for the poll.
async function detailPanel() {
    return (await screen.findAllByRole('region', { name: 'Ship the release?' }))[0];
}

// Tap Yes, sign, approve: the vote result is on screen.
async function voteYes(scope, calls) {
    await click(await scope.findByRole('button', { name: 'Vote for Yes' }));
    await click(screen.getByRole('button', { name: 'Sign Vote' }));
    await click(screen.getByTestId('confirm-approve'));
    expect(calls.cast).toBe(1);
}

describe('Vote result Done in the Governance wide split', () => {
    it('returns the detail panel to the poll page', async () => {
        layoutWidth = 1440;
        const { messaging, calls } = harness();
        const onBack = vi.fn();
        await act(async () => {
            render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <GovernancePolls
                        walletId="wallet-1"
                        onOpenPoll={vi.fn()}
                        onCreate={vi.fn()}
                        onDelegate={vi.fn()}
                        onBack={onBack}
                    />
                </MessagingProvider>,
            );
            await drain();
        });
        const detail = await detailPanel();
        await voteYes(within(detail), calls);
        expect(within(detail).getByText('tx-vote', { selector: 'dd' })).toBeTruthy();

        await click(within(detail).getByRole('button', { name: 'Done' }));

        expect(within(detail).queryByText('tx-vote', { selector: 'dd' })).toBeNull();
        expect(within(detail).queryByRole('button', { name: 'Done' })).toBeNull();
        expect(within(detail).getByRole('tab', { name: 'Vote' })).toHaveAttribute('aria-selected', 'true');
        expect(within(detail).getByRole('button', { name: 'Vote for Yes' })).toBeEnabled();
        // Keep the Governance page; only the panel leaves the result.
        expect(onBack).not.toHaveBeenCalled();
        expect(screen.getByRole('region', { name: 'Governance polls' })).toBeInTheDocument();
    });

    it('returns the panel to the poll from a signed vote waiting to broadcast', async () => {
        layoutWidth = 1440;
        const { messaging, calls } = harness({ castResult: { queued: true, broadcast: 'queued' } });
        await act(async () => {
            render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <GovernancePolls walletId="wallet-1" onOpenPoll={vi.fn()} onCreate={vi.fn()} onDelegate={vi.fn()} onBack={vi.fn()} />
                </MessagingProvider>,
            );
            await drain();
        });
        const detail = await detailPanel();
        await voteYes(within(detail), calls);
        expect(within(detail).getByTestId('result-screen-notice')).toBeTruthy();

        await click(within(detail).getByRole('button', { name: 'Done' }));

        expect(within(detail).queryByTestId('result-screen-notice')).toBeNull();
        expect(within(detail).getByRole('tab', { name: 'Vote' })).toHaveAttribute('aria-selected', 'true');
    });
});

describe('Vote result Done on the poll route', () => {
    it('goes back the way the poll page came', async () => {
        const { messaging, calls } = harness();
        const onBack = vi.fn();
        await act(async () => {
            render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <PollDetail walletId="wallet-1" chainId={CHAIN} pollIndex={11} onBack={onBack} />
                </MessagingProvider>,
            );
            await drain();
        });
        await voteYes(screen, calls);

        await click(screen.getByRole('button', { name: 'Done' }));

        expect(onBack).toHaveBeenCalledTimes(1);
    });
});
