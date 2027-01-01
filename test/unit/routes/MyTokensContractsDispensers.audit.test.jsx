// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ContractsList } from '../../../packages/core/src/shared/routes/ContractsList.jsx';
import { DispensersList } from '../../../packages/core/src/shared/routes/DispensersList.jsx';
import { MyTokens } from '../../../packages/core/src/shared/routes/MyTokens.jsx';

const CHAIN = 'bitcoin-testnet';
const ADDRESS = 'tb1qaudit0000000000000000000000000000000';
const ADDRESSES = { [CHAIN]: [{ address: ADDRESS }] };

function mount(node, messaging) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            {node}
        </MessagingProvider>,
    );
}

function contractMessaging(overrides = {}) {
    return {
        getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
        getContractsForSource: vi.fn().mockResolvedValue({ data: [] }),
        getDepositsForAddress: vi.fn().mockResolvedValue({ data: [] }),
        getWithdrawalsForAddress: vi.fn().mockResolvedValue({ data: [] }),
        getContractsBrowseAll: vi.fn().mockResolvedValue({ data: [] }),
        ...overrides,
    };
}

afterEach(() => cleanup());

describe('MyTokens list states and actions', () => {
    it('offers token creation from the true empty state', async () => {
        const onIssue = vi.fn();
        mount(
            <MyTokens walletId="w" onBack={() => {}} onIssue={onIssue} onSelectTick={() => {}} />,
            {
                getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
                getOwnedTokens: vi.fn().mockResolvedValue([]),
            },
        );

        expect(await screen.findByText('Tokens owned by the active address appear here.')).toBeInTheDocument();
        const actions = screen.getAllByRole('button', { name: 'Create Token' });
        fireEvent.click(actions[actions.length - 1]);
        expect(onIssue).toHaveBeenCalledTimes(1);
    });

    it('announces loading and retries a failed ownership lookup', async () => {
        const getOwnedTokens = vi.fn()
            .mockRejectedValueOnce(new Error('private transport detail'))
            .mockResolvedValueOnce([]);
        mount(
            <MyTokens walletId="w" onBack={() => {}} onIssue={() => {}} onSelectTick={() => {}} />,
            {
                getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
                getOwnedTokens,
            },
        );

        expect(screen.getByRole('status', { name: 'Loading owned tokens' })).toBeInTheDocument();
        expect(await screen.findByText('Couldn\'t load your owned tokens. Try again.')).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('private transport detail');
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(getOwnedTokens).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('No owned tokens yet')).toBeInTheDocument();
    });
});

describe('ContractsList ownership and empty actions', () => {
    it('offers publishing from the empty owned section', async () => {
        const onDeploy = vi.fn();
        mount(
            <ContractsList walletId="w" onBack={() => {}} onDeploy={onDeploy} onOpenContract={() => {}} />,
            contractMessaging(),
        );

        expect(await screen.findByText('No contracts yet')).toBeInTheDocument();
        const actions = screen.getAllByRole('button', { name: /Publish contract/ });
        fireEvent.click(actions[actions.length - 1]);
        expect(onDeploy).toHaveBeenCalledTimes(1);
    });

    it('calls the source a publisher and gives its row an explicit open action', async () => {
        const onOpenContract = vi.fn();
        mount(
            <ContractsList walletId="w" onBack={() => {}} onOpenContract={onOpenContract} />,
            contractMessaging({
                getContractsForSource: vi.fn().mockResolvedValue({
                    data: [{ action_index: '12', source: ADDRESS, status: 'valid', meta_name: 'Escrow' }],
                }),
            }),
        );

        // Contracts this wallet published are on the Mine tab; All is the default.
        fireEvent.click(await screen.findByRole('tab', { name: 'My Contracts' }));
        const row = await screen.findByRole('button', { name: 'Open Escrow (C:BTC:12)' });
        expect(row).toHaveTextContent('Published by');
        // Status is a sentence-case pill, not "status VALID" text.
        expect(row).toHaveTextContent('Valid');
        expect(row).not.toHaveTextContent('status valid');
        expect(row).not.toHaveTextContent('owner');
        fireEvent.click(row);
        expect(onOpenContract).toHaveBeenCalledWith(CHAIN, '12');
    });

    it('distinguishes a filtered miss from a truly empty section', async () => {
        mount(
            <ContractsList walletId="w" onBack={() => {}} onOpenContract={() => {}} />,
            contractMessaging({
                getContractsBrowseAll: vi.fn().mockResolvedValue({
                    data: [{ action_index: '12', status: 'valid', meta_name: 'Escrow' }],
                }),
            }),
        );

        expect(await screen.findByRole('button', { name: 'Open Escrow (C:BTC:12)' })).toBeInTheDocument();
        // Search sits behind the title-line filter.
        fireEvent.click(screen.getByRole('button', { name: 'Filter contracts' }));
        fireEvent.change(screen.getByRole('searchbox', { name: 'Search contracts' }), { target: { value: 'treasury' } });
        expect(await screen.findByText('No matching contracts')).toBeInTheDocument();
        // Mine holds nothing at all, so it says so rather than claiming a filtered miss.
        fireEvent.click(screen.getByRole('tab', { name: 'My Contracts' }));
        expect(await screen.findByText('No published contracts')).toBeInTheDocument();
    });

    it('hides transport details in a retryable chain error', async () => {
        const getContractsForSource = vi.fn()
            .mockRejectedValueOnce(new Error('private transport detail'))
            .mockResolvedValueOnce({ data: [] });
        mount(
            <ContractsList walletId="w" onBack={() => {}} onOpenContract={() => {}} />,
            contractMessaging({ getContractsForSource }),
        );

        expect(await screen.findByText("Couldn't load contracts. Try again.")).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('private transport detail');
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(getContractsForSource).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('No contracts yet')).toBeInTheDocument();
    });

    it('says an empty section once, not once per chain', async () => {
        const messaging = contractMessaging({
            getAddressesByChain: vi.fn().mockResolvedValue({
                [CHAIN]: [{ address: ADDRESS }],
                'litecoin-testnet': [{ address: 'tltc1qaudit000000000000000000000000000000' }],
            }),
        });
        mount(
            <ContractsList walletId="w" onBack={() => {}} onDeploy={() => {}} onOpenContract={() => {}} />,
            messaging,
        );

        expect(await screen.findByText('No contracts yet')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryAllByRole('status', { name: /Loading contracts/ })).toHaveLength(0));
        expect(screen.getAllByText('No contracts yet')).toHaveLength(1);
        expect(screen.queryByText('No published contracts')).toBeNull();
        expect(screen.queryByText('No contract interactions')).toBeNull();
        expect(screen.queryByText('No indexed contracts')).toBeNull();
        // Both chains were asked, so the single message stands for both.
        expect(messaging.getContractsBrowseAll).toHaveBeenCalledWith({ chainId: 'litecoin-testnet' });
        expect(messaging.getContractsBrowseAll).toHaveBeenCalledWith({ chainId: CHAIN });
    });

    it('drops empty chains beside a chain with rows', async () => {
        mount(
            <ContractsList walletId="w" onBack={() => {}} onOpenContract={() => {}} />,
            contractMessaging({
                getAddressesByChain: vi.fn().mockResolvedValue({
                    [CHAIN]: [{ address: ADDRESS }],
                    'litecoin-testnet': [{ address: 'tltc1qaudit000000000000000000000000000000' }],
                }),
                getContractsBrowseAll: vi.fn().mockImplementation(({ chainId } = {}) => Promise.resolve({
                    data: chainId === CHAIN ? [{ action_index: '12', status: 'valid', meta_name: 'Escrow' }] : [],
                })),
            }),
        );

        expect(await screen.findByRole('button', { name: 'Open Escrow (C:BTC:12)' })).toBeInTheDocument();
        expect(screen.queryByText('No indexed contracts')).not.toBeInTheDocument();
    });

    it('doesn\'t query contracts for malformed address entries', async () => {
        const messaging = contractMessaging({
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{}] }),
        });
        mount(
            <ContractsList walletId="w" onBack={() => {}} onOpenContract={() => {}} />,
            messaging,
        );

        expect(await screen.findByText('No supported address')).toBeInTheDocument();
        expect(messaging.getContractsForSource).not.toHaveBeenCalled();
        expect(messaging.getContractsBrowseAll).not.toHaveBeenCalled();
    });
});

describe('DispensersList supported-address empty state', () => {
    it('doesn\'t offer creation when chain buckets contain no usable address', async () => {
        const getDispensersForSource = vi.fn();
        mount(
            <DispensersList
                walletId="w"
                onBack={() => {}}
                onCreateDispenser={() => {}}
                onOpenDispenser={() => {}}
            />,
            {
                getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{}] }),
                getDispensersForSource,
            },
        );

        expect(await screen.findByText('No supported address')).toBeInTheDocument();
        expect(getDispensersForSource).not.toHaveBeenCalled();
    });

    it('hides transport details in a retryable list error', async () => {
        const getDispensersForSource = vi.fn()
            .mockRejectedValueOnce(new Error('private transport detail'))
            .mockResolvedValueOnce({ data: [] });
        mount(
            <DispensersList walletId="w" onBack={() => {}} onOpenDispenser={() => {}} />,
            {
                getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
                getDispensersForSource,
            },
        );

        expect(await screen.findByText(/Couldn't load some dispensers/)).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('private transport detail');
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(getDispensersForSource).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('No dispensers yet')).toBeInTheDocument();
    });
});
