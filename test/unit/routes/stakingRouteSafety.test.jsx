// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { openSection } from '../../helpers/openFormSections.js';
import { KEY_PUB, KEY_SEED } from '../../helpers/signingKeyFixture.js';
import { slowTimeout } from '../../helpers/testEnvSpeed.js';
// The staking routes render the one Staking form on their target and action.
import {
    NetworkPositionRoute as StakingActionForm,
    NetworkStakeRoute as StakeForm,
} from '../../helpers/stakingFormRoutes.jsx';
import { StakingList } from '../../../packages/core/src/shared/routes/StakingList.jsx';

const MAINNET = 'bitcoin-mainnet';
const TESTNET = 'bitcoin-testnet';
const PUBKEY = 'a'.repeat(64);
// Limits for waits that follow a load or a click, scaled for instrumented runs.
const WAIT = { timeout: slowTimeout(10000) };
const TEST_TIMEOUT = slowTimeout(60000);
const MAIN_ADDRESS = {
    id: 'main-1',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02ab',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
};
const TEST_ADDRESS = {
    id: 'test-1',
    address: 'tb1qexampleexampleexampleexampleexampleex',
    publicKey: '02cd',
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'hd',
};

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

// Wallet `w` is watch-only unless a case passes `walletMode`; the mode is
// published the way the shell does from the wallet list, not read from settings.
function methods({ walletMode = 'watcher', ...overrides } = {}) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [MAINNET]: [MAIN_ADDRESS] }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({}),
        listWallets: vi.fn().mockResolvedValue([{ id: 'w', name: 'W', walletMode }]),
        getStakesForAddress: vi.fn().mockResolvedValue([]),
        getDelegationsForAddress: vi.fn().mockResolvedValue([]),
        getRewardsForAddress: vi.fn().mockResolvedValue([]),
        getRewardClaimsForAddress: vi.fn().mockResolvedValue([]),
        getContractStakesForAddress: vi.fn().mockResolvedValue([]),
        getContractUnstakesForAddress: vi.fn().mockResolvedValue([]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 100 }),
        // Covers every stake below: the form refuses an amount over the loaded balance.
        getWalletBalances: vi.fn().mockResolvedValue({
            [MAINNET]: [{ address: MAIN_ADDRESS.address, balances: { tokens: [{ tick: 'XCHAIN', quantity: '10000000000', divisibility: 8 }] } }],
        }),
        buildActionPsbtRequest: vi.fn(() => new Promise(() => {})),
        ...overrides,
    };
    return new Proxy(target, {
        get(object, property) {
            if (property in object) return object[property];
            return vi.fn().mockResolvedValue(null);
        },
    });
}

function app(child, messaging) {
    return <MessagingProvider shell="web" messaging={messaging}>{child}</MessagingProvider>;
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    vi.clearAllMocks();
});

describe('staking route request safety', () => {
    it('follows a replaced stake route and ignores the older address load', async () => {
        const oldLoad = deferred();
        const messaging = methods({
            getAddressesByChain: vi.fn()
                .mockReturnValueOnce(oldLoad.promise)
                .mockResolvedValue({
                    [MAINNET]: [MAIN_ADDRESS],
                    [TESTNET]: [TEST_ADDRESS],
                }),
        });
        const props = { walletId: 'w', onBack() {} };
        const view = render(app(<StakeForm {...props} chainId={MAINNET} />, messaging));

        view.rerender(app(<StakeForm {...props} chainId={TESTNET} />, messaging));

        await waitFor(() => expect(messaging.getAddressesByChain).toHaveBeenCalledTimes(2), WAIT);
        await openSection('From');
        expect(await screen.findByLabelText('From address', {}, WAIT)).toHaveValue(TEST_ADDRESS.address);

        await act(async () => { oldLoad.resolve({ [MAINNET]: [MAIN_ADDRESS] }); });
        expect(screen.getByLabelText('From address')).toHaveValue(TEST_ADDRESS.address);
    }, TEST_TIMEOUT);

    it('keeps the reviewed stake request stable and starts one watcher build', async () => {
        const detection = deferred();
        const messaging = methods({ getStakesForAddress: vi.fn(() => detection.promise) });
        render(app(<StakeForm walletId="w" chainId={MAINNET} onBack={() => {}} />, messaging));

        fireEvent.change(await screen.findByLabelText(/^Amount/, {}, WAIT), { target: { value: '1' } });
        await screen.findByText('100 XCHAIN available', {}, WAIT);
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: KEY_PUB } });
        fireEvent.change(screen.getByLabelText('Signing key secret'), { target: { value: KEY_SEED } });
        fireEvent.click(await screen.findByRole('button', { name: 'Review Stake' }, WAIT));
        expect(await screen.findByText(/Stake 1 XCHAIN for signing public key/, {}, WAIT)).toBeInTheDocument();

        await act(async () => {
            detection.resolve([{ signing_pubkey: KEY_PUB, status: 'valid', amount: '5' }]);
        });
        expect(screen.getByText('New stake')).toBeInTheDocument();

        const submit = screen.getByRole('button', { name: 'Create Unsigned Transaction' });
        act(() => {
            submit.click();
            submit.click();
        });

        await waitFor(() => expect(messaging.buildActionPsbtRequest).toHaveBeenCalledTimes(1), WAIT);
        expect(messaging.buildActionPsbtRequest.mock.calls[0][0].actionData.params).toEqual({
            VERSION: '1',
            AMOUNT: '1',
            SIGNING_PUBKEY: KEY_PUB,
            KEY_PROOF: expect.stringMatching(/^[0-9a-f]{128}$/),
        });
    }, TEST_TIMEOUT);

    it('sends VERSION 2 and shows Top up in the review when Top up is chosen in the Mode dropdown', async () => {
        const messaging = methods({ getStakesForAddress: vi.fn().mockResolvedValue([]) });
        render(app(<StakeForm walletId="w" chainId={MAINNET} onBack={() => {}} />, messaging));

        fireEvent.change(await screen.findByLabelText(/^Amount/, {}, WAIT), { target: { value: '2' } });
        await screen.findByText('100 XCHAIN available', {}, WAIT);
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
        await screen.findByText(/No existing stake for this public key/, {}, WAIT);
        fireEvent.click(screen.getByRole('button', { name: 'Mode: New stake' }));
        fireEvent.click(screen.getByRole('option', { name: 'Top up an existing stake' }));
        fireEvent.click(screen.getByRole('button', { name: 'Review Stake' }));
        expect(await screen.findByText('Top up an existing stake', {}, WAIT)).toBeInTheDocument();
        expect(screen.getByText(/Top up 2 XCHAIN for signing public key/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Create Unsigned Transaction' }));
        await waitFor(() => expect(messaging.buildActionPsbtRequest).toHaveBeenCalledTimes(1), WAIT);
        expect(messaging.buildActionPsbtRequest.mock.calls[0][0].actionData.params).toEqual({
            VERSION: '2',
            AMOUNT: '2',
            SIGNING_PUBKEY: PUBKEY,
        });
    }, TEST_TIMEOUT);

    it('keeps a full-claim amount stable across a refreshed messaging client', async () => {
        const first = methods({
            getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
        });
        const second = methods({
            getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '20' }]),
        });
        const child = <StakingActionForm mode="claim-rewards" walletId="w" chainId={MAINNET} onBack={() => {}} />;
        const view = render(app(child, first));

        await screen.findByText('10 XCHAIN available', {}, WAIT);
        fireEvent.click(screen.getByRole('button', { name: 'Review Claim Rewards' }));
        expect(await screen.findByText('10 XCHAIN (full pending rewards)', {}, WAIT)).toBeInTheDocument();

        view.rerender(app(child, second));
        await waitFor(() => expect(second.getRewardsForAddress).toHaveBeenCalledTimes(1), WAIT);
        expect(screen.getByText('10 XCHAIN (full pending rewards)')).toBeInTheDocument();

        const submit = screen.getByRole('button', { name: 'Create Unsigned Transaction' });
        act(() => {
            submit.click();
            submit.click();
        });

        await waitFor(() => expect(second.buildActionPsbtRequest).toHaveBeenCalledTimes(1), WAIT);
        expect(second.buildActionPsbtRequest.mock.calls[0][0].actionData.params)
            .toEqual({ VERSION: '0' });
    }, TEST_TIMEOUT);

    it('surfaces an unexpected fan-out rejection instead of leaving the list loading', async () => {
        const messaging = methods({
            walletMode: 'full',
            getContractStakesForAddress: vi.fn(() => { throw new TypeError('Cannot read properties of undefined'); }),
        });
        render(app(
            <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
            messaging,
        ));

        expect(await screen.findByText(/Couldn't load staking positions\./, {}, WAIT)).toBeInTheDocument();
        expect(screen.queryByText(/Cannot read properties/)).toBeNull();
        expect(screen.queryByLabelText('Loading staking positions')).toBeNull();
    }, TEST_TIMEOUT);
});
