// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Balances and token ownership show the active address only: never a total or
// a joined list of every address, not while the active address is being read,
// not when that read fails, and not from a list saved for another address.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resolveActiveAddresses, setActiveAddress } from '../../../packages/core/src/flows/activeAddress.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { HideSmallBalancesPage } from '../../../packages/core/src/shared/components/settings/HideSmallBalancesPage.jsx';
import { Home } from '../../../packages/core/src/shared/routes/Home.jsx';
import { MarketActivity } from '../../../packages/core/src/shared/routes/MarketActivity.jsx';
import { MyTokens } from '../../../packages/core/src/shared/routes/MyTokens.jsx';
import { TokenDetail } from '../../../packages/core/src/shared/routes/TokenDetail.jsx';
import { writeBalanceCache } from '../../../packages/core/src/shared/utils/balanceCache.js';
import { publishRecordChange } from '../../../packages/core/src/shared/utils/recordChanges.js';

const CHAIN = 'bitcoin-mainnet';
const WALLET = 'wallet-active-only';
const ACCOUNT = 'account-active-only';
const FIRST = 'bc1qfirstaddress';
const SECOND = 'bc1qsecondaddress';
const active = (address) => ({ [CHAIN]: { id: address, address } });
const holding = (address, coin, tick, amount) => ({
    address,
    balances: { native: { tick: 'BTC', quantity: coin, divisibility: 8 }, tokens: [{ tick, quantity: amount, divisibility: 0 }] },
});
// 0.5 and 0.2 BTC, so 0.7 is the total no screen may show.
const BALANCES = {
    [CHAIN]: [
        { ...holding(FIRST, '50000000', 'SHARED', '30') },
        { ...holding(SECOND, '20000000', 'SHARED', '4') },
    ],
};
const OWNED = { [FIRST]: ['FIRSTTOKEN'], [SECOND]: ['SECONDTOKEN'] };
const ownedRow = (tick) => ({ tick, totalSupply: '1', maxSupply: '1', description: null, locked: false, divisibility: 0, youOwn: true, hasOpenDispenser: false });

function wire(over = {}) {
    return {
        listWallets: vi.fn().mockResolvedValue([{ id: WALLET, name: 'Example' }]),
        listAccounts: vi.fn().mockResolvedValue([{ id: ACCOUNT, index: 0, walletId: WALLET }]),
        getSettings: vi.fn().mockResolvedValue({ activeNetwork: 'mainnet', language: 'en-US' }),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ id: FIRST, address: FIRST }, { id: SECOND, address: SECOND }] }),
        getActiveAddresses: vi.fn().mockResolvedValue(active(FIRST)),
        getWalletBalances: vi.fn().mockResolvedValue(BALANCES),
        getOwnedTokens: vi.fn(async ({ address }) => (OWNED[address] || []).map(ownedRow)),
        ...over,
    };
}
const show = (messaging, element) => render(<MessagingProvider shell="web" messaging={messaging}>{element}</MessagingProvider>);
const home = (accountId = ACCOUNT) => <Home activeWalletId={WALLET} activeAccountId={accountId} />;
const myTokens = (accountId = ACCOUNT) => (
    <MyTokens walletId={WALLET} accountId={accountId} onBack={() => {}} onIssue={() => {}} onSelectTick={() => {}} />
);
const coinRow = () => document.querySelector(`[data-balance-key="${CHAIN}:BTC"]`)?.textContent || null;
const tokenNames = () => screen.queryAllByRole('button', { name: /^Open .* token details$/ })
    .map((row) => row.getAttribute('aria-label').replace(/^Open (.*) token details$/, '$1'));
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

/** Every distinct text a selector shows from now on, painted or not. */
function record(read) {
    const seen = new Set();
    const look = () => { const value = read(); if (value && value.length > 0) seen.add(String(value)); };
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    look();
    return () => { look(); return [...seen]; };
}

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); localStorage.clear(); });

describe('Home shows the active address only', () => {
    it('draws no balance until the active address is known', async () => {
        let answer;
        const messaging = wire({ getActiveAddresses: vi.fn(() => new Promise((resolve) => { answer = resolve; })) });
        show(messaging, home());
        await waitFor(() => expect(messaging.getWalletBalances).toHaveBeenCalled());
        await waitFor(() => expect(answer).toBeTypeOf('function'));
        await settle();
        expect(coinRow()).toBeNull();
        expect(document.body.textContent).not.toContain('0.7');
        await act(async () => { answer(active(SECOND)); });
        await waitFor(() => expect(coinRow()).toContain('0.2'));
        expect(document.body.textContent).not.toContain('0.7');
    });

    it('shows the load error, never the total, when the active address cannot be read', async () => {
        const getActiveAddresses = vi.fn().mockRejectedValue(new Error('unavailable'));
        const messaging = wire({ getActiveAddresses });
        show(messaging, home());
        const retry = await screen.findByRole('button', { name: /retry/i });
        await settle();
        expect(coinRow()).toBeNull();
        expect(document.body.textContent).toContain("Couldn't load balances. Try again.");
        expect(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('xc:balanceCache')) || '')).toBeNull();
        getActiveAddresses.mockResolvedValue(active(SECOND));
        fireEvent.click(retry);
        await waitFor(() => expect(coinRow()).toContain('0.2'));
    });

    it.each([
        ['names the address that was active before', active(FIRST)],
        ['names no address, as an earlier release could save it', {}],
    ])('a saved copy that %s shows neither that address nor the total', async (_what, saved) => {
        writeBalanceCache(WALLET, ACCOUNT, { balances: BALANCES, activeByChain: saved, fetchedAt: Date.now() }, 'mainnet');
        const messaging = wire({ getActiveAddresses: vi.fn().mockResolvedValue(active(SECOND)) });
        const rows = record(coinRow);
        show(messaging, home());
        await waitFor(() => expect(coinRow()).toContain('0.2'));
        const seen = rows();
        expect(seen.length).toBeGreaterThan(0);
        for (const text of seen) {
            expect(text).not.toContain('0.5');
            expect(text).not.toContain('0.7');
        }
        expect(messaging.getWalletBalances).not.toHaveBeenCalled();
    });

    it('a fresh saved copy waits for the active address without calling the wallet empty', async () => {
        writeBalanceCache(WALLET, ACCOUNT, { balances: BALANCES, activeByChain: active(FIRST), fetchedAt: Date.now() }, 'mainnet');
        let answer;
        show(wire({ getActiveAddresses: vi.fn(() => new Promise((resolve) => { answer = resolve; })) }), home());
        await waitFor(() => expect(answer).toBeTypeOf('function'));
        await settle();
        expect(coinRow()).toBeNull();
        expect(document.body.textContent).not.toMatch(/Fund your wallet|\$0\.00/);
        await act(async () => { answer(active(SECOND)); });
        await waitFor(() => expect(coinRow()).toContain('0.2'));
    });

    it('a fresh saved copy with an unreadable active address gives the error, not the total', async () => {
        writeBalanceCache(WALLET, ACCOUNT, { balances: BALANCES, activeByChain: {}, fetchedAt: Date.now() }, 'mainnet');
        show(wire({ getActiveAddresses: vi.fn().mockRejectedValue(new Error('unavailable')) }), home());
        await screen.findByRole('button', { name: /retry/i });
        await settle();
        expect(coinRow()).toBeNull();
    });

    it('a chain with no active address shows one address, not the total', async () => {
        show(wire({ getActiveAddresses: vi.fn().mockResolvedValue({}) }), home());
        await waitFor(() => expect(coinRow()).toContain('0.5'));
        expect(document.body.textContent).not.toContain('0.7');
    });
});

describe('My Tokens lists the active address only', () => {
    it('asks one address of each chain and follows a switch', async () => {
        const messaging = wire();
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['FIRSTTOKEN']));
        expect(messaging.getOwnedTokens.mock.calls.map(([request]) => request.address)).toEqual([FIRST]);
        cleanup();

        messaging.getActiveAddresses.mockResolvedValue(active(SECOND));
        const lists = record(tokenNames);
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['SECONDTOKEN']));
        expect(lists()).toEqual(['SECONDTOKEN']);
    });

    it('drops the list at once when the active address changes under it', async () => {
        let answer;
        const messaging = wire();
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['FIRSTTOKEN']));
        messaging.getActiveAddresses.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
        act(() => publishRecordChange('addresses'));
        expect(tokenNames()).toEqual([]);
        await act(async () => { answer(active(SECOND)); });
        await waitFor(() => expect(tokenNames()).toEqual(['SECONDTOKEN']));
    });

    it('never shows a list of every address saved by an earlier release', async () => {
        localStorage.setItem(`xc:ownedTokens:v1:${WALLET}:list`, JSON.stringify({
            walletId: WALLET,
            addressKey: [`${CHAIN}|${FIRST}`, `${CHAIN}|${SECOND}`].sort().join(','),
            tokens: ['FIRSTTOKEN', 'SECONDTOKEN'].map((tick) => ({ ...ownedRow(tick), chainId: CHAIN, ownerAddress: FIRST })),
            readAt: Date.now(),
        }));
        const messaging = wire();
        const lists = record(tokenNames);
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['FIRSTTOKEN']));
        expect(lists()).toEqual(['FIRSTTOKEN']);
        expect(messaging.getOwnedTokens).toHaveBeenCalledTimes(1);
    });

    it('reuses the saved list of the same address without asking again', async () => {
        const messaging = wire();
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['FIRSTTOKEN']));
        cleanup();
        show(messaging, myTokens());
        await waitFor(() => expect(tokenNames()).toEqual(['FIRSTTOKEN']));
        expect(messaging.getOwnedTokens).toHaveBeenCalledTimes(1);
    });

    it('asks no address when the active one cannot be read, and offers Try Again', async () => {
        const getActiveAddresses = vi.fn().mockRejectedValue(new Error('unavailable'));
        const messaging = wire({ getActiveAddresses });
        show(messaging, myTokens());
        const again = await screen.findByRole('button', { name: 'Try Again' });
        expect(messaging.getOwnedTokens).not.toHaveBeenCalled();
        getActiveAddresses.mockResolvedValue(active(SECOND));
        fireEvent.click(again);
        await waitFor(() => expect(tokenNames()).toEqual(['SECONDTOKEN']));
    });

    it('says the empty list is about the active address', async () => {
        show(wire({ getOwnedTokens: vi.fn().mockResolvedValue([]) }), myTokens());
        expect(await screen.findByText('Tokens owned by the active address appear here.')).toBeTruthy();
    });
});

describe('a wallet with only imported keys', () => {
    function keyOnlyHost() {
        const clone = (value) => JSON.parse(JSON.stringify(value));
        let wallet = { id: WALLET, importedKeys: [{ addressId: FIRST }, { addressId: SECOND }] };
        const records = [SECOND, FIRST].map((address) => ({ id: address, address, accountId: null, chain: 'bitcoin', network: 'mainnet', source: 'imported-wif', derivationPath: null, role: 'receive' }));
        let settings = {};
        const vault = {
            wallets: {
                get: async (id) => (id === WALLET ? clone(wallet) : null),
                update: async (_id, decide) => { wallet = clone(decide(clone(wallet))); return true; },
            },
            accounts: { get: async () => null, findBy: async () => [] },
            addresses: { list: async () => clone(records), get: async (id) => clone(records.find((record) => record.id === id)) },
            settings: { get: async () => settings, put: async (next) => { settings = next; }, update: async (_id, decide) => { settings = decide(settings); return true; } },
        };
        const chainRegistry = defaultRegistry();
        return {
            activate: (addressId) => setActiveAddress({ vault, walletId: WALLET, chainId: CHAIN, addressId, chainRegistry }).catch((error) => {
                // The stand-in vault keeps no settings record; the switch itself is stored.
                if (wallet.activeAddressByChainId?.[CHAIN] !== addressId) throw error;
            }),
            messaging: wire({
                listAccounts: vi.fn().mockResolvedValue([]),
                getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: records }),
                getActiveAddresses: vi.fn((walletId, accountId) => resolveActiveAddresses({ vault, walletId, accountId, chainRegistry })),
            }),
        };
    }

    it('shows its active key on Home and in My Tokens, before and after Set active', async () => {
        const { activate, messaging } = keyOnlyHost();
        for (const [address, coin, tick] of [[FIRST, '0.5', 'FIRSTTOKEN'], [SECOND, '0.2', 'SECONDTOKEN']]) {
            // eslint-disable-next-line no-await-in-loop
            await activate(address);
            const rows = record(coinRow);
            show(messaging, home(null));
            // eslint-disable-next-line no-await-in-loop
            await waitFor(() => expect(coinRow()).toContain(coin));
            for (const text of rows()) expect(text).toContain(coin);
            cleanup();
            show(messaging, myTokens(null));
            // eslint-disable-next-line no-await-in-loop
            await waitFor(() => expect(tokenNames()).toEqual([tick]));
            cleanup();
        }
    });
});

describe('the other screens that show a holding', () => {
    it('Token Detail shows the active address amount when it is opened without one', async () => {
        const messaging = wire({
            getActiveAddresses: vi.fn().mockResolvedValue(active(SECOND)),
            getTokenInfo: vi.fn().mockResolvedValue({ creator: 'bc1qissuer', divisibility: 0 }),
            getHoldersForToken: vi.fn().mockResolvedValue({ data: [] }),
            listGatedContent: vi.fn().mockResolvedValue([]),
            getSupplyHistory: vi.fn().mockResolvedValue([]),
        });
        show(messaging, <TokenDetail walletId={WALLET} chainId={CHAIN} tick="SHARED" kind="token" displayName="SHARED" divisibility={0} onBack={() => {}} />);
        fireEvent.click(await screen.findByRole('tab', { name: 'Details' }));
        await waitFor(() => expect(document.body.textContent).toMatch(/(^|\D)4 SHARED/));
        expect(document.body.textContent).not.toMatch(/(^|\D)34(\D|$)/);
    });

    it('Token Detail draws the balance line of the active address alone', async () => {
        const chainId = 'bitcoin-regtest';
        const daysAgo = (days) => Math.floor(Date.now() / 1000) - days * 86_400;
        const receipt = (destination, amount, days, index) => ({
            action_index: index, action: 'SEND', tick: 'SHARED', amount, source: 'bcrt1qpayer', destination, timestamp: daysAgo(days), block_index: 500,
        });
        const histories = { [FIRST]: [receipt(FIRST, '30', 2, '501.1')], [SECOND]: [receipt(SECOND, '4', 60, '400.1')] };
        const messaging = wire({
            getAddressesByChain: vi.fn().mockResolvedValue({ [chainId]: [{ address: FIRST }, { address: SECOND }] }),
            getActiveAddresses: vi.fn().mockResolvedValue({ [chainId]: { id: SECOND, address: SECOND } }),
            getTokenInfo: vi.fn().mockResolvedValue({ creator: 'bcrt1qissuer', divisibility: 0 }),
            getHoldersForToken: vi.fn().mockResolvedValue({ data: [] }),
            listGatedContent: vi.fn().mockResolvedValue([]),
            getSupplyHistory: vi.fn().mockResolvedValue([]),
            getAddressHistory: vi.fn(async (request) => histories[request?.address] || []),
            getWalletHistoryBatch: vi.fn().mockResolvedValue({ actions: [] }),
        });
        show(messaging, <TokenDetail walletId={WALLET} chainId={chainId} tick="SHARED" kind="token" quantity="4" displayName="SHARED" divisibility={0} onBack={() => {}} />);
        const line = await waitFor(() => {
            const found = document.querySelector('polyline');
            expect(found).toBeTruthy();
            return found;
        });
        // The first address received two days ago; the active one held 4 all week.
        const heights = new Set(line.getAttribute('points').trim().split(/\s+/).map((point) => point.split(',')[1]));
        expect([...heights]).toHaveLength(1);
        await waitFor(() => expect(messaging.getWalletHistoryBatch).toHaveBeenCalled());
        for (const [request] of messaging.getWalletHistoryBatch.mock.calls) expect(request.addresses).toEqual([SECOND]);
    });

    it('the market card counts the active address', async () => {
        const messaging = wire({
            getActiveAddresses: vi.fn().mockResolvedValue(active(SECOND)),
            getWalletBalances: vi.fn().mockResolvedValue({ [CHAIN]: [holding(FIRST, '50000000', 'XCHAIN', '30'), holding(SECOND, '20000000', 'XCHAIN', '4')] }),
            getDispensersForToken: vi.fn().mockResolvedValue({ data: [] }),
            getDispenses: vi.fn().mockResolvedValue({ data: [] }),
            getOrdersForToken: vi.fn().mockResolvedValue({ data: [] }),
            getSwapsForToken: vi.fn().mockResolvedValue({ data: [] }),
            oracleFeeds: vi.fn().mockResolvedValue([]),
        });
        show(messaging, <MarketActivity walletId={WALLET} accountId={ACCOUNT} onBack={() => {}} />);
        expect(await screen.findByText('You own 4 XCHAIN')).toBeTruthy();
    });

    it('the Hide Small Balances preview follows a switch made after Home saved its copy', async () => {
        writeBalanceCache(WALLET, ACCOUNT, { balances: BALANCES, activeByChain: active(FIRST), fetchedAt: Date.now() }, 'mainnet');
        const messaging = wire({ getActiveAddresses: vi.fn().mockResolvedValue(active(SECOND)) });
        show(messaging, <HideSmallBalancesPage walletId={WALLET} accountId={ACCOUNT} />);
        fireEvent.click(await screen.findByRole('tab', { name: 'Hidden balances' }));
        const coin = () => document.querySelector(`[data-small-balance-row="${CHAIN}:BTC"]`)?.textContent || '';
        await waitFor(() => expect(coin()).toContain('0.2'));
        expect(coin()).not.toContain('0.5');
    });
});
