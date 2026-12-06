// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// TokenDetail lets any wallet open Manage. The selected form owns the
// authoritative submit-time ownership refusal.

import { describe, it, expect, vi, afterEach, beforeAll, beforeEach, afterAll } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenDetail } from '../../../packages/core/src/shared/routes/TokenDetail.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';

// Both cases share a (chainId, tick) pair with different creators, and
// useTokenInfo caches by that pair across the whole module, so a stale
// hit from case 1 would otherwise leak into case 2's assertions.
afterEach(() => {
    cleanup();
    __clearTokenInfoCache();
    localStorage.removeItem('xc:activeAccount:w1');
});

beforeEach(() => localStorage.setItem('xc:assetBalanceUnit', 'asset'));

// jsdom has no ResizeObserver; TokenDetail's balance hero uses one to
// auto-shrink the amount text. Same stub as test/unit/routes-render.test.jsx.
let savedResizeObserver;
beforeAll(() => {
    class StubObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() { return []; }
    }
    savedResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = globalThis.ResizeObserver || StubObserver;
});
afterAll(() => { globalThis.ResizeObserver = savedResizeObserver; });

const CHAIN = 'bitcoin-regtest';
const MINE = 'bcrt1qmineminemineminemineminemineminemine0';
const OTHER = 'bcrt1qotherotherotherotherotherotherotherot';

function renderDetail({
    creator,
    kind = 'token',
    onManageToken = vi.fn(),
    withPrimaryActions = false,
    quantity = '100',
    balances,
} = {}) {
    const messaging = {
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        getTokenInfo: vi.fn().mockResolvedValue({ creator, divisibility: 8 }),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: MINE }] }),
        getHoldersForToken: vi.fn().mockResolvedValue({ data: [] }),
        listGatedContent: vi.fn().mockResolvedValue([]),
        getWalletBalances: vi.fn().mockResolvedValue(balances),
    };
    render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(TokenDetail, {
            walletId: 'w1',
            chainId: CHAIN,
            tick: 'S18PROBE',
            kind,
            quantity,
            onBack() {},
            onSend: withPrimaryActions ? vi.fn() : undefined,
            onReceive: withPrimaryActions ? vi.fn() : undefined,
            onBuy: withPrimaryActions ? vi.fn() : undefined,
            onManageToken,
        }),
    ));
    return { messaging, onManageToken };
}

describe('TokenDetail "Manage token" action', () => {
    it('keeps the balance label and amount ahead of the hero actions in DOM reading order', () => {
        renderDetail({ creator: OTHER });

        // The card's caption is the asset; the amount follows it, then the round buttons.
        const hero = screen.getByRole('region', { name: /S18PROBE$/ });
        const label = within(hero).getByText('S18PROBE', { selector: '[class*="cardCaptionText"]' });
        const amountUnit = within(hero).getByText('S18PROBE', { selector: 'span[class*="amountCode"]' });
        const action = within(hero).getByRole('button', { name: 'Hide balance' });

        expect(label.compareDocumentPosition(amountUnit) & Node.DOCUMENT_POSITION_FOLLOWING)
            .toBeTruthy();
        expect(amountUnit.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING)
            .toBeTruthy();
    });

    it('renders and navigates for the issuing wallet', async () => {
        const { onManageToken } = renderDetail({ creator: MINE, withPrimaryActions: true });

        // The Actions tab opens first: the basics lead the main list, and the
        // issuer's Manage token row sits in its own list below.
        const manage = await screen.findByRole('button', { name: /^Manage token\b/ });
        const actions = within(screen.getByRole('list', { name: 'Actions for S18PROBE' }))
            .getAllByRole('button');
        expect(actions.slice(0, 3).map((button) => button.getAttribute('data-action-id'))).toEqual([
            'send',
            'receive',
            'exchange',
        ]);
        expect(actions.some((button) => button.getAttribute('data-action-id') === 'manage')).toBe(false);
        expect(within(screen.getByRole('list', { name: 'You issued this token' })).getByRole('button', { name: /^Manage token\b/ }))
            .toBe(manage);
        fireEvent.click(manage);

        expect(onManageToken).toHaveBeenCalledTimes(1);
    });

    it('renders and navigates for a wallet that only holds the tick', async () => {
        const { messaging, onManageToken } = renderDetail({ creator: OTHER });

        expect(screen.getByRole('list', { name: 'Actions for S18PROBE' })).toBeInTheDocument();
        const manage = screen.getByRole('button', { name: /^Manage token\b/ });
        expect(manage).not.toHaveAttribute('aria-disabled');
        fireEvent.click(manage);
        expect(onManageToken).toHaveBeenCalledTimes(1);
        expect(messaging.getAddressesByChain).not.toHaveBeenCalled();
    });

    it('does not render Manage for a native coin', () => {
        renderDetail({ creator: MINE, kind: 'native' });

        expect(screen.getByRole('list', { name: 'Actions for S18PROBE' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Manage token\b/ })).toBeNull();
    });

    it('refetches a balance when restored route state omits quantity', async () => {
        localStorage.setItem('xc:activeAccount:w1', 'account-2');
        const { messaging } = renderDetail({
            creator: OTHER,
            quantity: null,
            balances: {
                [CHAIN]: [{
                    address: MINE,
                    balances: { tokens: [{ tick: 'S18PROBE', quantity: '250000000' }] },
                }],
            },
        });

        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalledWith(
            'w1',
            'account-2',
            CHAIN,
        ));
        await waitFor(() => expect(
            within(screen.getByRole('region', { name: /S18PROBE$/ })).getByText('2.50000000'),
        ).toBeInTheDocument());
    });
});
