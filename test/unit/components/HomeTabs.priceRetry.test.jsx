// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Home's coin prices recover on the balance poll after a refused or stale read.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
    getNativePricesRequest: vi.fn(),
    heroProps: { current: null },
    chartLoading: [],
}));

vi.mock('../../../packages/core/src/shared/components/TotalBalanceHero.jsx', () => ({
    TotalBalanceHero: (props) => { mocks.heroProps.current = props; return null; },
}));
vi.mock('../../../packages/core/src/shared/components/PortfolioChart.jsx', () => ({
    PortfolioChart: (props) => { mocks.chartLoading.push(props.nativePricesLoading); return null; },
}));
vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: mocks, shell: 'web' }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings: {}, loading: false }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useCollectibleKeys.js', () => ({
    useCollectibleKeys: () => new Set(),
}));
vi.mock('../../../packages/core/src/shared/hooks/useFiatRate.js', () => ({
    useNativeFiatRates: () => ({}),
    useTokenFiatRates: () => ({}),
    priceNativeRows: (rows) => rows,
    priceTokenRows: (rows) => rows,
}));

import { HomeTabs } from '../../../packages/core/src/shared/components/HomeTabs.jsx';

const BTC = 'bitcoin-mainnet';
const LTC = 'litecoin-mainnet';
const descriptors = new Map([
    [BTC, { id: BTC, coin: 'bitcoin', displayName: 'Bitcoin', color: '#111111', networkKind: 'mainnet' }],
    [LTC, { id: LTC, coin: 'litecoin', displayName: 'Litecoin', color: '#222222', networkKind: 'mainnet' }],
]);
const chainRegistry = {
    get: (id) => descriptors.get(id) || null,
    byCoin: (coin) => [...descriptors.values()].filter((d) => d.coin === coin),
    all: () => [...descriptors.values()],
};
const native = (tick) => [{ address: `${tick}-address`, balances: { native: { tick, quantity: '1', divisibility: 0, fiatRate: 10 }, tokens: [] } }];
const balances = { [BTC]: native('BTC'), [LTC]: native('LTC') };
const home = (fetchedAt, held = balances) => (
    <HomeTabs chainRegistry={chainRegistry} balances={held} balancesFetchedAt={fetchedAt} walletId="wallet-a" networkFilter="all" />
);
const priced = (priceFiat, extra = {}) => ({ priceFiat, change24hPct: 1, sparkline: [1, 2], ...extra });
const shown = () => mocks.heroProps.current.nativePriceMap;

beforeEach(() => {
    localStorage.clear();
    mocks.getNativePricesRequest.mockReset();
    mocks.heroProps.current = null;
    mocks.chartLoading.length = 0;
});
afterEach(cleanup);

describe('Home coin price retry', () => {
    it('asks again on the next balance poll after a refused read', async () => {
        mocks.getNativePricesRequest
            .mockResolvedValueOnce({ prices: {}, error: 'refused' })
            .mockResolvedValue({ prices: { [BTC]: priced(70_000), [LTC]: priced(80) } });
        const view = render(home(1));
        await waitFor(() => expect(mocks.chartLoading.at(-1)).toBe(false));
        mocks.chartLoading.length = 0;

        view.rerender(home(2));
        await waitFor(() => expect(shown()[BTC]?.priceFiat).toBe(70_000));
        expect(mocks.chartLoading).not.toContain(true);

        view.rerender(home(3));
        await Promise.resolve();
        expect(mocks.getNativePricesRequest).toHaveBeenCalledTimes(2);
    });

    it('replaces a stale price and keeps it when the retry fails', async () => {
        mocks.getNativePricesRequest
            .mockResolvedValueOnce({ prices: { [BTC]: priced(60_000, { stale: true }), [LTC]: priced(80) } })
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce({ prices: { [LTC]: priced(81) }, error: 'refused' })
            .mockResolvedValue({ prices: { [BTC]: priced(70_000), [LTC]: priced(82) } });
        const view = render(home(1));
        await waitFor(() => expect(shown()[BTC]?.priceFiat).toBe(60_000));

        view.rerender(home(2));
        await waitFor(() => expect(mocks.getNativePricesRequest).toHaveBeenCalledTimes(2));
        await Promise.resolve();
        expect(shown()[BTC].priceFiat).toBe(60_000);

        view.rerender(home(3));
        await waitFor(() => expect(shown()[LTC].priceFiat).toBe(81));
        expect(shown()[BTC].priceFiat).toBe(60_000);

        view.rerender(home(4));
        await waitFor(() => expect(shown()[BTC].priceFiat).toBe(70_000));
    });

    it('drops a retry that lands after the requested coins changed', async () => {
        let landRetry;
        mocks.getNativePricesRequest
            .mockResolvedValueOnce({ prices: {}, error: 'refused' })
            .mockReturnValueOnce(new Promise((resolve) => { landRetry = resolve; }))
            .mockResolvedValue({ prices: { [LTC]: priced(82) } });
        const view = render(home(1));
        await waitFor(() => expect(mocks.chartLoading.at(-1)).toBe(false));
        view.rerender(home(2));
        await waitFor(() => expect(mocks.getNativePricesRequest).toHaveBeenCalledTimes(2));

        view.rerender(home(2, { [LTC]: native('LTC') }));
        await waitFor(() => expect(shown()[LTC]?.priceFiat).toBe(82));
        landRetry({ prices: { [LTC]: priced(1) } });
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        expect(shown()[LTC].priceFiat).toBe(82);
    });
});
