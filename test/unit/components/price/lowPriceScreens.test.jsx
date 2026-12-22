// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Home, its total and the coin page read a coin's price by two routes: the rate
// lookup and the price oracle. Both run for real here over one stubbed price
// feed, so a low price must leave every screen as a missing price does.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MessagingProvider } from '../../../../packages/core/src/shared/MessagingProvider.jsx';
import { HomeTabs } from '../../../../packages/core/src/shared/components/HomeTabs.jsx';
import { TokenMarketTab } from '../../../../packages/core/src/shared/components/TokenMarketTab.jsx';
import { TokenDetail } from '../../../../packages/core/src/shared/routes/TokenDetail.jsx';
import { createPriceOracle } from '../../../../packages/core/src/flows/priceOracle.js';
import { _resetPriceLookupForTests, configureFiatRateSource } from '../../../../packages/core/src/flows/priceLookup.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { clearWalletHistoryStore } from '../../../../packages/core/src/shared/hooks/useWalletHistory.js';

const BTC = 'bitcoin-mainnet';
const LTC = 'litecoin-mainnet';

// A feed that lists a coin too low draws its chart at that level too.
const LOW_CHART = Array.from({ length: 168 }, (_, i) => [Date.now() - (167 - i) * 3_600_000, 4_900 + i]);

function priceFeed(prices, chart) {
    return async (url) => {
        const href = String(url);
        const json = (body) => ({ ok: true, status: 200, json: async () => body });
        if (href.includes('/market_chart')) return json({ prices: chart });
        if (href.includes('/simple/price')) {
            return json(Object.fromEntries(Object.entries(prices)
                .map(([coin, usd]) => [coin, { usd, usd_market_cap: 1_000_000, usd_24h_change: 2 }])));
        }
        return { ok: false, status: 404, json: async () => ({}) };
    };
}

function messagingFor(prices, chart) {
    const fetch = priceFeed(prices, chart);
    configureFiatRateSource({ fetch });
    const oracle = createPriceOracle({ fetch });
    return {
        getSettings: vi.fn(async () => ({ fiatCurrency: 'USD' })),
        getNativePricesRequest: vi.fn((request) => oracle.getNativePrices(request)),
        getAddressesByChain: vi.fn(async () => ({})),
        getAddressHistory: vi.fn(async () => []),
    };
}

const holding = (tick, quantity) => [{
    address: `${tick}-address`,
    balances: { native: { tick, quantity, divisibility: 8 }, tokens: [] },
}];

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 60); }); });

// React numbers its generated ids across renders; nothing else may differ.
const markup = (container) => container.innerHTML.replace(/[:«_]r[0-9a-z]+[:»_]/g, 'id');

async function show(prices, element, chart = []) {
    cleanup();
    globalThis.localStorage.clear();
    _resetPriceLookupForTests();
    clearWalletHistoryStore();
    const view = render(<MessagingProvider shell="web" messaging={messagingFor(prices, chart)}>{element}</MessagingProvider>);
    await settle();
    return { html: markup(view.container), text: view.container.textContent };
}

const home = (balances) => (
    <HomeTabs chainRegistry={defaultRegistry()} balances={balances} walletId="real-wallet" networkFilter="all" />
);
const coinPage = (
    <TokenDetail
        walletId="real-wallet" chainId={BTC} tick="BTC" kind="native" quantity="5000000000" divisibility={8}
        fiatRate={null} onBack={() => {}}
    />
);

beforeEach(() => { globalThis.localStorage.clear(); });
afterEach(() => {
    cleanup();
    _resetPriceLookupForTests();
    clearWalletHistoryStore();
    globalThis.localStorage.clear();
});

describe('a coin price under the floor', () => {
    it('shows no value on the coin page, where a believable one does', async () => {
        expect((await show({ bitcoin: 65_000 }, coinPage)).text).toContain('$3,250,000.00');
        const low = await show({ bitcoin: 5_000 }, coinPage);
        expect(low.text).not.toContain('250,000');
        expect(low.text).not.toContain('5,000.00');
        expect(low.text).toContain('No market price for BTC yet');
    });

    it.each([['no chart', []], ['a low chart', LOW_CHART]])('renders the coin page as a missing price does, with %s', async (_, chart) => {
        const missing = await show({}, coinPage, chart);
        const low = await show({ bitcoin: 5_000 }, coinPage, chart);
        expect(low.html).toBe(missing.html);
        expect(low.text).not.toContain('$');
    });

    it('ends the market rows on no price instead of loading for ever', async () => {
        const rows = <TokenMarketTab isNative chainId={BTC} tick="BTC" walletId="real-wallet" chainRegistry={defaultRegistry()} fiatCurrency="USD" />;
        const missing = await show({}, rows);
        const low = await show({ bitcoin: 5_000 }, rows);
        expect(low.html).toBe(missing.html);
        expect(low.text).not.toContain('$');
        expect(screen.queryByLabelText(/loading/i)).toBeNull();
    });

    it('renders Home and its total as a missing price does', async () => {
        const balances = { [BTC]: holding('BTC', '5000000000') };
        const missing = await show({}, home(balances), LOW_CHART);
        const low = await show({ bitcoin: 5_000 }, home(balances), LOW_CHART);
        expect(low.html).toBe(missing.html);
    });

    it('leaves the coin out of the total and offers no total in that coin', async () => {
        const balances = { [BTC]: holding('BTC', '5000000000'), [LTC]: holding('LTC', '15000000000') };
        const swap = () => screen.getByRole('button', { name: 'Show wallet balance in BTC' });

        const good = await show({ bitcoin: 65_000, litecoin: 80 }, home(balances));
        expect(good.text).toContain('$3,262,000.00');
        expect(swap().disabled).toBe(false);

        const low = await show({ bitcoin: 5_000, litecoin: 80 }, home(balances));
        expect(low.text).toContain('$12,000.00');
        expect(low.text).not.toContain('262,000');
        expect(low.text).not.toContain('At least');
        expect(swap().disabled).toBe(true);
    });
});
