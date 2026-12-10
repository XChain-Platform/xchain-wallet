// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { AirdropForm } from '../../../packages/core/src/shared/routes/AirdropForm.jsx';
import { selectOption } from '../../helpers/selectOption.js';
import { existingListRowText } from '../../../packages/core/src/shared/utils/existingListRowText.js';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { registry as registryLib } from '@xchain-wallet/core';

const CHAIN = 'bitcoin-mainnet';
const SOURCE = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const LITECOIN = 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9';
const LITECOIN_TWO = 'ltc1qqtte56w7s7gst5evtgc64p0vczch7g574fawyk';
const TOKEN = 'DROP';
const ADDRESS = {
    id: 'addr-btc', address: SOURCE, publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd', signerId: 'signer-1',
};

function mount(row) {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getTokenInfo: vi.fn().mockResolvedValue({ chainId: CHAIN, tick: TOKEN, divisibility: 0, locks: {} }),
        getWalletBalances: vi.fn().mockResolvedValue({
            [CHAIN]: [{
                address: SOURCE,
                balances: {
                    native: { tick: 'BTC', quantity: '100000000', divisibility: 8 },
                    tokens: [{ tick: TOKEN, quantity: '100', divisibility: 0 }],
                },
            }],
        }),
        searchTokens: vi.fn().mockResolvedValue([]),
        getListsForSource: vi.fn().mockResolvedValue([row]),
        getListByActionIndex: vi.fn().mockResolvedValue(row),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <AirdropForm walletId="wallet-1" initialChainId={CHAIN} initialTick={TOKEN} onBack={() => {}} />
        </MessagingProvider>,
    );
}

async function pickExisting(list) {
    const row = { action_index: '2700', block_index: 10, status: 'valid', type: '2', source: SOURCE, list };
    mount(row);
    selectOption(await screen.findByLabelText(/^Airdrop to/), 'existing');
    fireEvent.click(await screen.findByRole('button', { name: /^List:/ }));
    fireEvent.click(await screen.findByRole('button', { name: existingListRowText(row) }));
}

async function reviewAirdrop(list) {
    await pickExisting(list);
    fireEvent.change(await screen.findByLabelText(/^Per-recipient amount/), { target: { value: '1' } });
    fireEvent.click(await readyReviewButton());
    return screen.findByTestId('confirm-modal');
}

async function readyReviewButton() {
    const button = await screen.findByRole('button', { name: 'Review Airdrop' });
    await waitFor(() => {
        expect(button).toBeEnabled();
        expect(button).toHaveAttribute('aria-busy', 'false');
    });
    return button;
}

afterEach(() => {
    cleanup();
    __clearTokenInfoCache();
    vi.restoreAllMocks();
});

describe('AirdropForm existing address list with another coin\'s members', () => {
    it('holds Review while the recipient chain descriptor resolves late', async () => {
        const registry = registryLib.defaultRegistry();
        const getDescriptor = registry.get.bind(registry);
        const descriptor = getDescriptor(CHAIN);
        let descriptorReady = false;
        const getSpy = vi.spyOn(registry, 'get').mockImplementation((chainId) => (
            chainId === CHAIN && !descriptorReady
                ? { ...descriptor, coin: null, networkKind: null }
                : getDescriptor(chainId)
        ));

        await pickExisting([SOURCE, LITECOIN]);
        await screen.findByText(/2 addresses on this list/);
        const amount = screen.getByLabelText(/^Per-recipient amount/);
        fireEvent.change(amount, { target: { value: '1' } });
        const review = await screen.findByRole('button', { name: 'Review Airdrop' });

        expect(review).toBeDisabled();
        expect(review).toHaveAttribute('aria-busy', 'true');
        fireEvent.click(review);
        expect(screen.queryByTestId('confirm-modal')).toBeNull();

        descriptorReady = true;
        fireEvent.change(amount, { target: { value: '2' } });
        fireEvent.click(await readyReviewButton());

        const confirm = await screen.findByTestId('confirm-modal');
        expect(within(confirm).getByTestId('confirm-summary-notice')).toHaveTextContent(
            '1 address on this list belongs to another coin network',
        );
        getSpy.mockRestore();
    });

    it('shows one calm singular line on Confirm, not on the form', async () => {
        await pickExisting([SOURCE, LITECOIN]);
        await screen.findByText(/2 addresses on this list/);
        expect(screen.queryByText(/another coin(?: or)? network/)).toBeNull();

        fireEvent.change(screen.getByLabelText(/^Per-recipient amount/), { target: { value: '1' } });
        fireEvent.click(await readyReviewButton());

        const confirm = await screen.findByTestId('confirm-modal');
        const notice = within(confirm).getByTestId('confirm-summary-notice');
        expect(notice).toHaveTextContent('Before you approve: 1 address on this list belongs to another coin network. The network still credits this airdrop to it and charges you for it.');
        expect(notice).toHaveAttribute('role', 'note');
        expect(notice).toHaveAttribute('data-tone', 'info');
        expect(notice.closest('[data-testid="confirm-facts"]')).toBeNull();
        expect(notice.closest('[role="alert"], [data-variant="warning"], [data-variant="error"]')).toBeNull();
        expect(screen.queryByTestId('confirm-action-warning')).toBeNull();
        expect(document.body.textContent).toMatch(/still credits this airdrop to it and charges you for it/i);
    });

    it('uses plural grammar and the right count on Confirm', async () => {
        await reviewAirdrop([SOURCE, LITECOIN, LITECOIN_TWO]);
        expect(screen.getByTestId('confirm-summary-notice')).toHaveTextContent(
            'Before you approve: 2 addresses on this list belong to another coin network. The network still credits this airdrop to them and charges you for them.',
        );
    });

    it('stays silent when every member is for the active chain', async () => {
        await pickExisting([SOURCE]);
        await screen.findByText(/1 address on this list/);
        await readyReviewButton();
        expect(screen.queryByText(/another coin(?: or)? network/)).toBeNull();
    });
});
