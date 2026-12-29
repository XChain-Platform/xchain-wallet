// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pin the Mint headroom hint and over-mint error to the number alone, since
// a numeric ticker beside it read as two numbers ("234 1234 available to mint").

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { MintForm } from '../../../packages/core/src/shared/routes/MintForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { mintHeadroom } from '../../../packages/core/src/shared/utils/mintHeadroom.js';

const ADDRESS = 'tb1qexampleexampleexampleexampleexampleex';

function mountMint({
    tick = '1234',
    maxSupply = '1234.00000000',
    totalSupply = '1000.00000000',
    mintMax = null,
    mintAddressMax = null,
    mintedAmount = '0',
    mintedPending = false,
} = {}) {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            'bitcoin-testnet': [{
                id: 'addr-1',
                address: ADDRESS,
                publicKey: '02ab',
                derivationPath: "m/84'/1'/0'/0/0",
                source: 'hd',
            }],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        listContacts: vi.fn().mockResolvedValue([]),
        getTokenInfo: vi.fn().mockResolvedValue({
            chainId: 'bitcoin-testnet',
            tick,
            maxSupply,
            totalSupply,
            mintMax,
            mintAddressMax,
            divisibility: 8,
            locks: {},
        }),
        getMintedAmountForAddress: mintedPending
            ? vi.fn(() => new Promise(() => {}))
            : vi.fn().mockResolvedValue({ amount: mintedAmount }),
        composeForConfirm: vi.fn(() => new Promise(() => {})),
        preflight: vi.fn(),
    };
    render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(MintForm, {
                walletId: 'w',
                initialChainId: 'bitcoin-testnet',
                initialTick: tick,
                onBack() {},
            }),
        ),
    );
    return messaging;
}

afterEach(() => {
    cleanup();
    __clearTokenInfoCache();
});

describe('MintForm headroom wording for a numeric ticker', () => {
    it('pins that destroyed units are mintable again: headroom is cap less current supply', () => {
        // Issued 1234 of a 1234 cap, then destroyed 234: supply is back to 1000.
        expect(mintHeadroom({ maxSupply: '1234.00000000', totalSupply: '1000.00000000' })).toBe('234');
    });

    it('quotes the headroom without the ticker beside it', async () => {
        mountMint();
        expect(await screen.findByText('234 available to mint')).toBeInTheDocument();
        expect(screen.getByLabelText(/^Amount \(1234\)/)).toBeInTheDocument();
        expect(screen.queryByText(/234 1234/)).not.toBeInTheDocument();
    });

    it('keeps the per-address variants free of the ticker too', async () => {
        mountMint({ mintAddressMax: '100', mintedAmount: '60' });
        expect(await screen.findByText('40 available to mint, 40 left for this address'))
            .toBeInTheDocument();
    });

    it('labels the loading per-address variant without the ticker', async () => {
        mountMint({ mintAddressMax: '100', mintedPending: true });
        expect(await screen.findByText('234 available to mint, 100 per address in total (mint history loading)'))
            .toBeInTheDocument();
    });

    it('names the amount that still fits without the ticker beside it', async () => {
        const messaging = mountMint();
        await screen.findByText(/available to mint/);
        fireEvent.change(await screen.findByLabelText(/^Amount\b/), { target: { value: '300' } });
        fireEvent.click(screen.getByRole('button', { name: 'Mint' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Only 234 can still be minted.');
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });
});
