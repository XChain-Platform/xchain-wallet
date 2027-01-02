// Copyright © 2025–2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Screens that draw a token's mark themselves, and the approval screen: the icon takes the
// place of the letter, and every word, number and accessible name stays as it was.

import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({}),
    getAddressesByChain: async () => ({ 'bitcoin-mainnet': [{ address: 'bc1qowner' }] }),
    getAddressBalances: async () => { throw new Error('no balances in this test'); },
    getTokenInfo: async () => null,
    parsePsbt: async () => { throw new Error('not used here'); },
    resolveApproval: async () => ({ approved: true }),
    requoteNativeFee: async () => ({ feeDestination: 'bc1qfee' }),
    preflight: async () => ({ verdict: 'pass', findings: [], unverified: [] }),
    describeAction: async () => ({
        summary: 'Send 1 ARVIK to bc1qrecipient.', warnings: [],
        details: [{ label: 'Amount', value: '1' }, { label: 'Token', value: 'ARVIK' }, { label: 'To', value: 'bc1qrecipient' }],
    }),
    parseCoSign: async () => { throw new Error('not used here'); },
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import { CollectiblesView } from '../../../packages/core/src/shared/components/CollectiblesView.jsx';
import { DispensersList } from '../../../packages/core/src/shared/routes/DispensersList.jsx';
import { SelectedTokenHero } from '../../../packages/core/src/shared/routes/Send.jsx';
import { StakingList } from '../../../packages/core/src/shared/routes/StakingList.jsx';
import { TokenDetail } from '../../../packages/core/src/shared/routes/TokenDetail.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { startTokenIcons } from '../../../packages/core/src/shared/tokenIcons.js';

const BTC = 'bitcoin-mainnet';
const DOGE = 'dogecoin-mainnet';
const SOURCE = 'https://explorer.xchain.io';
const picture = (large) => `data:image/png;base64,${large ? 'TEFSR0U=' : 'U01BTEw='}`;

const shell = (messaging, children) => <MessagingProvider shell="web" messaging={messaging}>{children}</MessagingProvider>;
const none = () => vi.fn().mockResolvedValue([]);

const tokenPage = (info) => shell({
    getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
    getTokenInfo: vi.fn().mockResolvedValue({ creator: 'bc1qcreator', ...info }),
    getAddressesByChain: vi.fn().mockResolvedValue({ [BTC]: [] }),
    getHoldersForToken: vi.fn().mockResolvedValue({ data: [] }),
    getSupplyHistory: none(), listGatedContent: none(),
}, <TokenDetail walletId="w" chainId={BTC} tick="ARVIK" kind="token" quantity="0" onBack={() => {}} />);

const PLACES = {
    'a dispenser row': { large: false, view: () => shell({
        getAddressesByChain: vi.fn().mockResolvedValue({ [BTC]: [{ id: 'a1', address: 'bc1qowner', source: 'hd' }] }),
        getDispensersForSource: vi.fn().mockResolvedValue({ data: [{
            action_index: '40', block_index: 200, source: 'bc1qowner', give_tick: 'ARVIK', give_amount: '250',
            get_coin: 'BTC', get_amount: '1', status: 'valid', current_status: 'open', escrow_remaining: '4750',
        }] }),
    }, <DispensersList walletId="w" onOpenDispenser={() => {}} onBack={() => {}} />), ready: /250 ARVIK/ },
    'a staking row': { large: false, view: () => shell({
        getAddressesByChain: vi.fn().mockResolvedValue({ [BTC]: [{ id: 'a1', address: 'bc1qowner' }] }),
        getStakesForAddress: none(), getDelegationsForAddress: none(), getRewardsForAddress: none(),
        getRewardClaimsForAddress: none(), getContractUnstakesForAddress: none(),
        getContractStakesForAddress: vi.fn().mockResolvedValue([{
            action_index: '7', contract_id: '5', tick: 'ARVIK', amount: '10', status: 'valid', block_index: 9,
        }]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 100 }),
    }, <StakingList walletId="w" onOpenStake={() => {}} onBack={() => {}} />), ready: /ARVIK/ },
    'an NFT card': { large: true, view: () => shell({}, <CollectiblesView onSelectToken={() => {}} rows={[{
        chainId: BTC, tick: 'ARVIK', kind: 'token', displayName: 'ARVIK', divisibility: 0, fiatRate: null, quantity: '1', imageUrl: null,
    }]} />), ready: /ARVIK/ },
    'the send screen': { large: true, view: () => <SelectedTokenHero chainId={BTC} tick="ARVIK" descriptor={{ coin: 'bitcoin' }} />, ready: /^A?$/ },
    'the token page': { large: false, view: () => tokenPage(), ready: /ARVIK/ },
    'a website approval': { large: true, view: () => <SignApproval id="r1" kind="signAction" onReject={() => {}} payload={{
        chainId: BTC, action: 'SEND', payload: { TICK: 'ARVIK', QUANTITY: '1', DESTINATION: 'bc1qrecipient' },
    }} />, ready: /ARVIK[\s\S]*Approve/ },
};

function listing(chainId) {
    return vi.fn(async (type, request) => (type === 'tokenIcons.index'
        ? { ok: true, source: SOURCE, icons: request.chainId === chainId ? [['ARVIK', 'a'.repeat(12)]] : [] }
        : { ok: true, source: SOURCE, src: picture(request.large) }));
}

const own = (container) => [...container.querySelectorAll('img')].filter((img) => img.getAttribute('src').startsWith('data:'));
const names = (container) => [...container.querySelectorAll('[aria-label]')].map((node) => node.getAttribute('aria-label'));
/** What a person reads: the page's text without the letters a mark shows when it has no picture. */
function words(container) {
    const copy = container.cloneNode(true);
    for (const node of copy.querySelectorAll('[aria-hidden="true"]')) if (/^[A-Z?]{1,2}$/.test(node.textContent)) node.textContent = '';
    return copy.textContent;
}

async function show({ view, ready }) {
    const { container } = render(view());
    await waitFor(() => expect(container.textContent).toMatch(ready));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    return container;
}

beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
    cleanup();
    startTokenIcons();
    __clearTokenInfoCache();
    localStorage.clear();
});

describe.each(Object.entries(PLACES))('the icon in %s', (_name, place) => {
    it('stands where the letter stood, as decoration, and changes no word', async () => {
        const plain = await show(place);
        expect(own(plain)).toEqual([]);
        const before = { words: words(plain), names: names(plain) };
        cleanup();
        __clearTokenInfoCache();

        startTokenIcons(listing(BTC));
        const container = await show(place);
        await waitFor(() => expect(own(container).length).toBeGreaterThan(0));
        for (const img of own(container)) {
            expect(img).toHaveAttribute('src', picture(place.large));
            expect(img).toHaveAttribute('alt', '');
        }
        expect({ words: words(container), names: names(container) }).toEqual(before);
    });

    it('is not borrowed from the same name on another chain', async () => {
        const send = listing(DOGE);
        startTokenIcons(send);
        const container = await show(place);
        expect(send).toHaveBeenCalledWith('tokenIcons.index', { chainId: BTC });
        expect(own(container)).toEqual([]);
    });
});

it('an NFT card opens the token page with the picture it was given, not with the icon', async () => {
    startTokenIcons(listing(BTC));
    const onSelectToken = vi.fn();
    const { container } = render(shell({}, <CollectiblesView onSelectToken={onSelectToken} rows={[{
        chainId: BTC, tick: 'ARVIK', kind: 'token', displayName: 'ARVIK', divisibility: 0, fiatRate: null, quantity: '1', imageUrl: null,
    }]} />));
    await waitFor(() => expect(own(container)).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /ARVIK/ }));
    expect(onSelectToken.mock.calls[0][0].imageUrl).toBeNull();
});

describe('the title of the token page', () => {
    it.each([['has no picture today, so none is added', [], 1], ['shows the icon where it showed a picture', [{ type: 'icon', url: 'https://issuer.example/icon.png' }], 2]])('%s', async (_name, images, count) => {
        startTokenIcons(listing(BTC));
        const { container } = render(tokenPage({ tisAvailable: true, description: 'plain', images }));
        await waitFor(() => expect(own(container)).toHaveLength(count));
        expect(own(container).filter((img) => img.closest('[class*="headerTitleWithIcon"]'))).toHaveLength(count - 1);
        expect(container.innerHTML).not.toContain('issuer.example');
    });
});

describe('the information card of the token page', () => {
    const published = 'https://issuer.example/icon.png';

    it.each([
        ['the icon', BTC, picture(false)],
        ['the published picture while the explorer names no icon', DOGE, published],
    ])('shows %s', async (_name, listedOn, src) => {
        startTokenIcons(listing(listedOn));
        render(tokenPage({ tisAvailable: true, description: 'plain', images: [{ type: 'icon', url: published }] }));
        fireEvent.click(await screen.findByRole('tab', { name: 'Details' }));
        const card = await screen.findByLabelText('Token information profile');
        await waitFor(() => expect(card.querySelector('img')).toHaveAttribute('src', src));
        expect(card.querySelector('img')).toHaveAttribute('alt', '');
        expect(card).toHaveTextContent('ARVIK');
    });
});
