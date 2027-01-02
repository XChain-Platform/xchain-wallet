// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenAdminForm } from '../../../packages/core/src/shared/routes/TokenAdminForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';

const CHAIN = 'bitcoin-mainnet';
const SOURCE = {
    id: 'addr-1',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};

const TOKEN_INFO = {
    chainId: CHAIN,
    tick: 'MINTABLE',
    divisibility: 0,
    locks: {},
    creator: SOURCE.address,
};

// tokenInfo, when given, is the promise getTokenInfo returns, so a case can
// hold the token record back until after the owner has typed. A function is
// called per read, so a case can answer the re-read at Review differently.
function mountMintSettings(tokenInfo = Promise.resolve(TOKEN_INFO)) {
    const composeForConfirm = vi.fn();
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: SOURCE }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getTokenInfo: vi.fn(() => (typeof tokenInfo === 'function' ? tokenInfo() : tokenInfo)),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 900000 }),
        composeForConfirm,
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            if (property in object) return object[property];
            return vi.fn().mockResolvedValue([]);
        },
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <TokenAdminForm
                walletId="w"
                mode="mint-settings"
                initialChainId={CHAIN}
                initialTick="MINTABLE"
                initialFromAddress={SOURCE.address}
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
    return composeForConfirm;
}

// Submit only once the button is live: it stays disabled until the source
// address list resolves and a mint field holds text, and a click on a
// disabled button is silently dropped.
async function submitWhenEnabled() {
    const button = screen.getByRole('button', { name: /update mint settings/i });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
}

// The token-info cache is module-level; clearing it keeps every case on the
// same cold fetch path instead of only the first one.
afterEach(() => {
    cleanup();
    __clearTokenInfoCache();
});

describe('TokenAdminForm mint setting validation', () => {
    it.each([
        ['Max mint per transaction', '1,000', 'Max mint per transaction must be a positive number.'],
        ['Max mint per address', 'Infinity', 'Max mint per address must be a positive number.'],
        ['Mint supply now', 'many', 'Mint supply must be a positive number.'],
        ['Minting opens at block', '10.5', 'Minting start must be a whole block number.'],
        ['Minting closes at block', 'later', 'Minting close must be a whole block number.'],
    ])('refuses malformed text in %s before composing', async (label, value, message) => {
        const composeForConfirm = mountMintSettings();
        fireEvent.change(await screen.findByLabelText(label), { target: { value } });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(message);
        // The failing field alone is outlined.
        expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('keeps a mint setting typed before the token record arrives', async () => {
        let resolveTokenInfo;
        const composeForConfirm = mountMintSettings(new Promise((resolve) => { resolveTokenInfo = resolve; }));
        const field = await screen.findByLabelText('Max mint per transaction');
        fireEvent.change(field, { target: { value: '1,000' } });

        await act(async () => { resolveTokenInfo({ ...TOKEN_INFO, mintMax: '500' }); });

        expect(field).toHaveValue('1,000');
        await submitWhenEnabled();
        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('Max mint per transaction must be a positive number.');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('requires an amount before accepting a new-supply destination', async () => {
        const composeForConfirm = mountMintSettings();
        fireEvent.change(await screen.findByLabelText('Send that new supply to'), {
            target: { value: SOURCE.address },
        });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('Sending new supply needs a mint supply amount.');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('rejects fractional mint settings for an indivisible token', async () => {
        const composeForConfirm = mountMintSettings();
        fireEvent.change(await screen.findByLabelText('Mint supply now'), {
            target: { value: '1.5' },
        });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(
            'Mint supply must be a whole number because MINTABLE is indivisible.',
        );
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('refuses a mint-now amount above the supply left under the cap', async () => {
        const composeForConfirm = mountMintSettings(Promise.resolve({
            ...TOKEN_INFO, maxSupply: '1000', totalSupply: '400',
        }));
        fireEvent.change(await screen.findByLabelText('Mint supply now'), {
            target: { value: '700' },
        });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('Only 600 MINTABLE can still be minted.');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('checks the new-supply destination against the selected chain', async () => {
        const composeForConfirm = mountMintSettings();
        fireEvent.change(await screen.findByLabelText('Mint supply now'), {
            target: { value: '10' },
        });
        fireEvent.change(screen.getByLabelText('Send that new supply to'), {
            target: { value: 'not-an-address' },
        });
        await submitWhenEnabled();

        await waitFor(() => expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent(/isn't valid for Bitcoin/i));
        expect(composeForConfirm).not.toHaveBeenCalled();
    });
});

describe('TokenAdminForm mint supply against the supply cap', () => {
    const CAPPED = { ...TOKEN_INFO, totalSupply: '400', maxSupply: '1000' };

    it('refuses a mint supply that takes supply past the cap before composing', async () => {
        const composeForConfirm = mountMintSettings(Promise.resolve(CAPPED));
        fireEvent.change(await screen.findByLabelText('Mint supply now'), { target: { value: '601' } });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(
            'Only 600 MINTABLE can still be minted.',
        );
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('composes a mint supply that lands exactly on the cap', async () => {
        const composeForConfirm = mountMintSettings(Promise.resolve(CAPPED));
        fireEvent.change(await screen.findByLabelText('Mint supply now'), { target: { value: '600' } });
        await submitWhenEnabled();

        await waitFor(() => expect(composeForConfirm).toHaveBeenCalled());
    });

    // The first read is the form's; every later one is the re-read at Review.
    function mountMoving(first, later) {
        let reads = 0;
        return mountMintSettings(() => { reads += 1; return Promise.resolve(reads === 1 ? first : later); });
    }

    it.each([
        ['leaves plenty', { totalSupply: '450' }],
        ['leaves exactly the amount', { totalSupply: '500' }],
        ['shrank', { totalSupply: '100' }],
    ])('composes when the supply %s while the form was open', async (_name, next) => {
        const composeForConfirm = mountMoving(CAPPED, { ...CAPPED, ...next });
        fireEvent.change(await screen.findByLabelText('Mint supply now'), { target: { value: '500' } });
        await submitWhenEnabled();

        await waitFor(() => expect(composeForConfirm).toHaveBeenCalled());
    });

    it.each([
        ['one unit too little is left', { totalSupply: '501' }, 'Only 499 MINTABLE can still be minted.'],
        ['a lock landed beside a harmless mint', { totalSupply: '450', locks: { mint_supply: true } }, /changed since this form opened/],
        ['the fresh supply is unreadable', { totalSupply: null }, /changed since this form opened/],
    ])('refuses when %s', async (_name, next, text) => {
        const composeForConfirm = mountMoving(CAPPED, { ...CAPPED, ...next });
        fireEvent.change(await screen.findByLabelText('Mint supply now'), { target: { value: '500' } });
        await submitWhenEnabled();

        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(text);
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('composes any mint supply for an uncapped token', async () => {
        const composeForConfirm = mountMintSettings(Promise.resolve({ ...TOKEN_INFO, totalSupply: '400', maxSupply: null }));
        fireEvent.change(await screen.findByLabelText('Mint supply now'), { target: { value: '99999' } });
        await submitWhenEnabled();

        await waitFor(() => expect(composeForConfirm).toHaveBeenCalled());
    });
});

describe('TokenAdminForm callback payout token', () => {
    function mountCallbackSettings(payoutInfo, callbackTick) {
        const composeForConfirm = vi.fn();
        const target = {
            getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
            getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: SOURCE }),
            getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
            signerReady: vi.fn().mockResolvedValue({ ready: true }),
            getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
            getTokenInfo: vi.fn().mockImplementation(({ tick }) => Promise.resolve(
                tick === 'MINTABLE'
                    ? { ...TOKEN_INFO, creator: SOURCE.address, totalSupply: '0', callbackTick }
                    : payoutInfo(tick),
            )),
            getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 900000 }),
            getHoldersForToken: vi.fn().mockResolvedValue([]),
            // Review reads the holders again before a callback edit composes.
            tokenHolderSummary: vi.fn().mockResolvedValue({ isDistributed: false, holderCount: 0 }),
            composeForConfirm,
        };
        const messaging = new Proxy(target, {
            get(object, property) {
                if (property in object) return object[property];
                return vi.fn().mockResolvedValue([]);
            },
        });
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <TokenAdminForm
                    walletId="w"
                    mode="callback-settings"
                    initialChainId={CHAIN}
                    initialTick="MINTABLE"
                    initialFromAddress={SOURCE.address}
                    onBack={() => {}}
                />
            </MessagingProvider>,
        );
        return composeForConfirm;
    }

    async function fillCallback() {
        await screen.findByRole('button', { name: /^Callback token:/ });
        fireEvent.change(screen.getByLabelText('Payout per unit'), { target: { value: '1' } });
        fireEvent.change(screen.getByLabelText('Callback allowed from block'), { target: { value: '950000' } });
        await waitFor(() => expect(screen.getByRole('button', { name: /update callback settings/i })).toBeEnabled());
        // Let the payout token lookup settle before submitting.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        fireEvent.click(screen.getByRole('button', { name: /update callback settings/i }));
    }

    it('refuses the chain coin as the payout token', async () => {
        const composeForConfirm = mountCallbackSettings((tick) => ({ chainId: CHAIN, tick, divisibility: 0, locks: {}, creator: 'x', totalSupply: '1' }), 'BTC');
        await fillCallback();

        expect(await screen.findByRole('alert')).toHaveTextContent('BTC is Bitcoin itself, not an XChain token.');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('refuses a payout token that doesn\'t exist', async () => {
        const composeForConfirm = mountCallbackSettings((tick) => ({ chainId: CHAIN, tick, divisibility: null, locks: {}, creator: null, totalSupply: null, canonicalTick: null }), 'NOPE');
        await fillCallback();

        expect(await screen.findByRole('alert')).toHaveTextContent('No token named NOPE exists on');
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('composes a callback that pays in an existing token', async () => {
        const composeForConfirm = mountCallbackSettings((tick) => ({ chainId: CHAIN, tick, divisibility: 0, locks: {}, creator: 'bc1qpayoutissuer', totalSupply: '1000' }), 'PAYTOK');
        await fillCallback();

        await waitFor(() => expect(composeForConfirm).toHaveBeenCalled());
    });
});
