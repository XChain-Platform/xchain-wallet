// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The payout in small-unit currencies: the default send-at pays out on every
// coin, and a due queue that cannot clear the dust floor asks for no price.

import { describe, expect, it, vi } from 'vitest';
import { isAdsDue, resolveAdsPayout, stepAdsQueue } from '../../../../packages/core/src/flows/ads.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createDefaultSettings } from '../../../../packages/core/src/schemas/settings.js';

const chainRegistry = defaultRegistry();
// Bitcoin prices of about $100,000 in each currency.
const BITCOIN_PRICE = { USD: 100000, EUR: 90000, JPY: 15000000, KRW: 140000000, INR: 8800000 };

function afterSends(fiatCurrency, count) {
    let settings = { ...createDefaultSettings(), fiatCurrency };
    for (let i = 0; i < count; i += 1) settings = stepAdsQueue(settings);
    return settings;
}

describe('the default amounts pay out', () => {
    it.each(Object.keys(BITCOIN_PRICE))('in %s after 100 sends, in Bitcoin', async (code) => {
        expect(isAdsDue(afterSends(code, 99))).toBe(false);
        const settings = afterSends(code, 100);
        expect(isAdsDue(settings)).toBe(true);
        const rateLoader = vi.fn(async () => ({ rate: BITCOIN_PRICE[code], stale: false }));
        const plan = await resolveAdsPayout({ settings, chainId: 'bitcoin-mainnet', chainRegistry, rateLoader });
        expect(plan).toMatchObject({ canSubmit: true, reason: 'ok', currency: code, donationFiat: settings.ads.queued });
        expect(plan.donationAmount).toBeGreaterThan(546);
        expect(plan.donationAmount).toBeLessThanOrEqual(6000);
    });
});

describe('a due queue under the dust floor', () => {
    const due = (currency, amount) => {
        const base = createDefaultSettings();
        return { ...base, ads: { ...base.ads, currency, perTransaction: '1', sendAt: '1', queued: amount } };
    };

    it.each([['JPY', '8.18', '8.19'], ['KRW', '70.9', '71'], ['INR', '4.36', '4.37']])(
        'asks no %s price until the floor rate could clear it',
        async (code, under, over) => {
            const rateLoader = vi.fn(async () => null);
            const resolve = (amount) => resolveAdsPayout({
                settings: due(code, amount), chainId: 'bitcoin-mainnet', chainRegistry, rateLoader,
            });
            expect(await resolve(under)).toMatchObject({ canSubmit: false, reason: 'dust' });
            expect(rateLoader).not.toHaveBeenCalled();
            expect(await resolve(over)).toMatchObject({ canSubmit: false, reason: 'no-price' });
            expect(rateLoader).toHaveBeenCalledTimes(1);
        },
    );
});
