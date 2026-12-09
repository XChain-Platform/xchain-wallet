// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { selectOption } from '../../helpers/selectOption.js';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { BetFeedsList } from '../../../packages/core/src/shared/routes/BetFeedsList.jsx';
import { ContactsList } from '../../../packages/core/src/shared/routes/ContactsList.jsx';
import { ContractsList } from '../../../packages/core/src/shared/routes/ContractsList.jsx';
import { DispensersList } from '../../../packages/core/src/shared/routes/DispensersList.jsx';
import { History } from '../../../packages/core/src/shared/routes/History.jsx';
import { MarketsList } from '../../../packages/core/src/shared/routes/MarketsList.jsx';
import { MessagingInbox } from '../../../packages/core/src/shared/routes/MessagingInbox.jsx';
import { MyLists } from '../../../packages/core/src/shared/routes/MyLists.jsx';
import { MyOrdersView } from '../../../packages/core/src/shared/routes/MyOrdersView.jsx';
import { MySwapsView } from '../../../packages/core/src/shared/routes/MySwapsView.jsx';
import { MyTokens } from '../../../packages/core/src/shared/routes/MyTokens.jsx';
import { StakingList } from '../../../packages/core/src/shared/routes/StakingList.jsx';

const CHAIN = 'bitcoin-testnet';
const ADDRESS = 'tb1qloadingstate0000000000000000000000000';

function pending() {
    return new Promise(() => {});
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
    });
    return { promise, resolve, reject };
}

function mount(Component, messaging, props = {}) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Component walletId="w1" onBack={() => {}} {...props} />
        </MessagingProvider>,
    );
}

afterEach(() => cleanup());

describe('list first-load states', () => {
    it('keeps the contacts empty state hidden while contacts load', () => {
        mount(ContactsList, { listContacts: vi.fn(() => pending()) });

        expect(screen.getByRole('status', { name: 'Loading contacts' })).toBeInTheDocument();
        expect(screen.queryByText(/No contacts yet/)).toBeNull();
    });

    it('keeps the history empty state hidden while history loads', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getAddressHistory: vi.fn(() => pending()),
            getLinksForAddress: vi.fn(() => pending()),
            getAddressMempool: vi.fn(() => pending()),
            getPendingTxsForAddress: vi.fn(() => pending()),
            getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
            getMultisigReceiveAddress: vi.fn().mockRejectedValue(new Error('none')),
            getSettings: vi.fn().mockResolvedValue({}),
        };
        mount(History, messaging);

        await waitFor(() => expect(messaging.getAddressHistory).toHaveBeenCalled());
        expect(screen.getByRole('status', { name: 'Loading history' })).toBeInTheDocument();
        expect(screen.queryByText('No activity yet')).toBeNull();
    });

    it('keeps the dispensers empty state hidden while dispensers load', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getDispensersForSource: vi.fn(() => pending()),
        };
        mount(DispensersList, messaging, { onOpenDispenser: () => {} });

        await waitFor(() => expect(messaging.getDispensersForSource).toHaveBeenCalled());
        expect(screen.getByRole('status', { name: 'Loading dispensers' })).toBeInTheDocument();
        expect(screen.queryByText('No dispensers yet')).toBeNull();
    });

    it('keeps the markets empty state hidden while markets load', () => {
        const messaging = {
            getMarkets: vi.fn(() => pending()),
            listWatchlistForWallet: vi.fn().mockResolvedValue([]),
        };
        mount(MarketsList, messaging, {
            selectedAsset: { chainId: CHAIN, tick: 'BTC' },
            onChangeAsset: () => {},
            onOpenMarket: () => {},
        });

        expect(screen.getByRole('status', { name: 'Loading markets' })).toBeInTheDocument();
        expect(screen.queryByText('No markets for BTC')).toBeNull();
    });

    it('keeps contract empty states hidden while contract lists load', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getContractsForSource: vi.fn(() => pending()),
            getDepositsForAddress: vi.fn(() => pending()),
            getWithdrawalsForAddress: vi.fn(() => pending()),
            getContractsBrowseAll: vi.fn(() => pending()),
        };
        mount(ContractsList, messaging, { onOpenContract: () => {} });

        await waitFor(() => expect(messaging.getContractsForSource).toHaveBeenCalled());
        expect(screen.getAllByRole('status', { name: /Loading contracts/ }).length).toBeGreaterThan(0);
        expect(screen.queryByText(/No contracts published/)).toBeNull();
        expect(screen.queryByText(/No contracts indexed/)).toBeNull();
    });

    it('keeps the lists empty state hidden while lists load', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getListsForSource: vi.fn(() => pending()),
        };
        mount(MyLists, messaging, { onOpenList: () => {} });

        await waitFor(() => expect(messaging.getListsForSource).toHaveBeenCalled());
        expect(screen.getByRole('status', { name: 'Loading lists' })).toBeInTheDocument();
        expect(screen.queryByText('No lists yet')).toBeNull();
    });

    it('keeps the messaging empty state hidden while messages load', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({
                [CHAIN]: [{ id: 'a1', address: ADDRESS, source: 'hd', role: 'receive' }],
            }),
            listContacts: vi.fn().mockResolvedValue([]),
            signerReady: vi.fn().mockResolvedValue({ ready: true }),
            getMessagingInboxSweep: vi.fn(() => pending()),
        };
        mount(MessagingInbox, messaging);

        await waitFor(() => expect(messaging.getMessagingInboxSweep).toHaveBeenCalled());
        expect(screen.getByRole('status', { name: 'Loading messages' })).toBeInTheDocument();
        expect(screen.queryByText('No messages yet')).toBeNull();
    });

    it('keeps the staking empty state hidden while positions load', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getStakesForAddress: vi.fn(() => pending()),
            getDelegationsForAddress: vi.fn(() => pending()),
            getRewardsForAddress: vi.fn(() => pending()),
            getRewardClaimsForAddress: vi.fn(() => pending()),
            getContractStakesForAddress: vi.fn(() => pending()),
            getContractUnstakesForAddress: vi.fn(() => pending()),
            getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
        };
        mount(StakingList, messaging, { onOpenStake: () => {} });

        await waitFor(() => expect(messaging.getStakesForAddress).toHaveBeenCalled());
        expect(screen.getByRole('status', { name: 'Loading staking positions' })).toBeInTheDocument();
        expect(screen.queryByText(/Nothing staked yet/)).toBeNull();
    });

    it('leaves a failed market load on its plain empty state (G91)', async () => {
        const messaging = {
            getMarkets: vi.fn().mockRejectedValueOnce(new Error('transport detail')),
            listWatchlistForWallet: vi.fn().mockResolvedValue([]),
        };
        mount(MarketsList, messaging, {
            selectedAsset: { chainId: CHAIN, tick: 'BTC' },
            onChangeAsset: () => {},
            onOpenMarket: () => {},
        });

        // The reachability banner reports network trouble once; the list adds
        // no error line or Try Again of its own.
        expect(await screen.findByText('No markets for BTC')).toBeInTheDocument();
        expect(screen.queryByText('Could not load markets. Try again.')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
        expect(document.body.textContent).not.toContain('transport detail');
    });

    // My bets is a tab of Prediction markets (view 'bets').
    it('shows a busy state and retries a plain My bets failure', async () => {
        const firstLoad = deferred();
        const bets = vi.fn()
            .mockImplementationOnce(() => firstLoad.promise)
            .mockResolvedValueOnce([]);
        mount(BetFeedsList, {
            getAddressesByChain: vi.fn().mockResolvedValue({ 'bitcoin-mainnet': [{ address: ADDRESS }] }),
            // A market the wallet has not bet in, so the empty My bets list
            // is the tab's own empty state, not the network's.
            betFeeds: vi.fn().mockResolvedValue({ data: [{ action_index: '1', label: 'Q', outcomes: 'Yes,No', source: 'bc1qother' }] }),
            bets,
        }, { view: 'bets', onOpenMarket: () => {} });

        // My bets waits on the wallet's bets under the list's own loading line.
        expect(await screen.findByRole('status', { name: 'Loading prediction markets' })).toBeInTheDocument();
        await waitFor(() => expect(bets).toHaveBeenCalledOnce());
        await act(async () => firstLoad.reject(new Error('private transport detail')));
        expect(await screen.findByText("Couldn't load positions for any of your addresses.")).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('private transport detail');

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(bets).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('No predictions yet')).toBeInTheDocument();
    });

    // G91: a failed read shows the plain empty state; the reachability
    // banner reports network trouble once, so the page adds no error or Try Again.
    it('shows a busy state, then the plain empty state on a My orders failure', async () => {
        const firstLoad = deferred();
        const getAddressesByChain = vi.fn()
            .mockImplementationOnce(() => firstLoad.promise)
            .mockResolvedValueOnce({});
        mount(MyOrdersView, {
            getAddressesByChain,
            getOrdersForAddress: vi.fn().mockResolvedValue([]),
        });

        expect(screen.getByRole('status', { name: 'Loading orders' })).toBeInTheDocument();
        await waitFor(() => expect(getAddressesByChain).toHaveBeenCalledOnce());
        await act(async () => firstLoad.reject(new Error('private transport detail')));
        expect(await screen.findByText('No orders yet')).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('private transport detail');
        expect(screen.queryByText('Could not load your orders. Try again.')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    });

    it('shows a busy state, then the plain empty state on a My swaps failure', async () => {
        const firstLoad = deferred();
        const getAddressesByChain = vi.fn()
            .mockImplementationOnce(() => firstLoad.promise)
            .mockResolvedValueOnce({});
        mount(MySwapsView, {
            getAddressesByChain,
            getSwapsForAddress: vi.fn().mockResolvedValue([]),
        });

        expect(screen.getByRole('status', { name: 'Loading swaps' })).toBeInTheDocument();
        await waitFor(() => expect(getAddressesByChain).toHaveBeenCalledOnce());
        await act(async () => firstLoad.reject(new Error('private transport detail')));
        expect(await screen.findByText('No swaps yet')).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('private transport detail');
        expect(screen.queryByText('Could not load your swaps. Try again.')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    });

});

describe('filtered list empty states', () => {
    it('resets a contact search without showing the address-book empty state', async () => {
        const contact = {
            id: 'alice',
            name: 'Alice',
            notes: '',
            entries: [{ chain: 'bitcoin', address: ADDRESS, label: '' }],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
        };
        mount(ContactsList, { listContacts: vi.fn().mockResolvedValue([contact]) });
        await screen.findByText('Alice');

        fireEvent.click(screen.getByRole('button', { name: 'Filter contacts' }));
        fireEvent.change(screen.getByLabelText('Search contacts'), { target: { value: 'missing' } });
        expect(await screen.findByText('No results for these filters')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
        expect(screen.getByLabelText('Search contacts')).toHaveValue('');
        expect(await screen.findByText('Alice')).toBeInTheDocument();
        expect(screen.queryByText('No contacts yet')).toBeNull();
    });

    it('resets a dispenser search without showing the dispenser empty state', async () => {
        const row = {
            action_index: '7',
            block_index: 100,
            source: ADDRESS,
            give_tick: 'FILTERTOKEN',
            give_amount: '2',
            get_coin: 'BTC',
            get_amount: '1',
            current_status: 'open',
            escrow_remaining: '10',
        };
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getDispensersForSource: vi.fn().mockResolvedValue({ data: [row] }),
        };
        mount(DispensersList, messaging, { onOpenDispenser: () => {} });
        await screen.findByText('Open');

        // Search sits in the title-line filter menu.
        fireEvent.click(screen.getByRole('button', { name: 'Filter dispensers' }));
        fireEvent.change(screen.getByLabelText('Search dispensers'), { target: { value: 'missing' } });
        expect(await screen.findByText('No matching dispensers')).toBeInTheDocument();
        expect(screen.getByText('Change or clear the filter to see more.')).toBeInTheDocument();

        // The empty state has no Reset button here; clearing the search shows the row again.
        fireEvent.change(screen.getByLabelText('Search dispensers'), { target: { value: '' } });
        expect(screen.getByLabelText('Search dispensers')).toHaveValue('');
        expect(screen.queryByText('No matching dispensers')).toBeNull();
        expect(screen.getByRole('list')).toHaveTextContent('Open');
        expect(screen.queryByText('No dispensers yet')).toBeNull();
    });

    it('resets market search and tab filters to reveal existing markets', async () => {
        const messaging = {
            getMarkets: vi.fn().mockResolvedValue([{ tick1: 'BTC', tick2: 'DOGE', depth: 10 }]),
            getDispensersForToken: vi.fn().mockResolvedValue([]),
            listWatchlistForWallet: vi.fn().mockResolvedValue([]),
        };
        mount(MarketsList, messaging, {
            selectedAsset: { chainId: 'bitcoin-mainnet', tick: 'BTC' },
            onChangeAsset: () => {},
            onOpenMarket: () => {},
        });
        await screen.findByText('DOGE');

        // Search and the Show choice (Popular, All, Watchlist) sit in the
        // title-line filter menu.
        fireEvent.click(screen.getByRole('button', { name: 'Filter markets' }));
        fireEvent.change(screen.getByLabelText('Search markets'), { target: { value: 'missing' } });
        selectOption(screen.getByRole('combobox', { name: 'Show markets' }), 'all');
        expect(await screen.findByText('No results for these filters')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
        expect(screen.getByLabelText('Search markets')).toHaveValue('');
        expect(screen.getByRole('combobox', { name: 'Show markets' })).toHaveValue('popular');
        expect(await screen.findByText('DOGE')).toBeInTheDocument();
    });

    it('resets token filters without showing the owned-token empty state', async () => {
        const messaging = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: ADDRESS }] }),
            getOwnedTokens: vi.fn().mockResolvedValue([{
                tick: 'FILTERME',
                description: 'owned but no balance held',
                locked: false,
                divisibility: 8,
                totalSupply: '1000',
                maxSupply: null,
                youOwn: false,
            }]),
        };
        mount(MyTokens, messaging, { onIssue: () => {}, onSelectTick: () => {} });
        await screen.findByText('FILTERME');

        // The type choice sits in the title-line filter menu, as a list of options.
        fireEvent.click(screen.getByRole('button', { name: 'Filter tokens' }));
        fireEvent.click(screen.getByRole('button', { name: 'Filter tokens by type: All tokens' }));
        fireEvent.click(screen.getByRole('option', { name: 'Holding' }));
        expect(await screen.findByText('No results for these filters')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Filter tokens by type: Holding' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
        expect(screen.getByRole('button', { name: 'Filter tokens by type: All tokens' })).toBeInTheDocument();
        expect(screen.getByLabelText('Search your tokens by ticker or description')).toHaveValue('');
        expect(await screen.findByText('FILTERME')).toBeInTheDocument();
        expect(screen.queryByText('No owned tokens yet')).toBeNull();
    });
});
