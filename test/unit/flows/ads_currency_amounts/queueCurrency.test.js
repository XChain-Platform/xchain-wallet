// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The donation queue in each display currency through the live vault paths: the
// defaults a wallet pays, the bytes its record is stored as, and the amounts
// that must stay exactly as the user left them.

import { describe, expect, it } from 'vitest';
import { adsSettingsOf, commitAdsStep } from '../../../../packages/core/src/flows/ads.js';
import { updateSettings } from '../../../../packages/core/src/flows/settings.js';
import { migrateLegacyAds } from '../../../../packages/core/src/schemas/migrations.js';
import { createDefaultSettings, validateSettings } from '../../../../packages/core/src/schemas/settings.js';
import { InMemoryBackend, Vault } from '../../../../packages/core/src/storage/index.js';

async function vaultHolding(stored) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    vault._doc.settings = { schemaVersion: 5, ...stored };
    return vault;
}
const bytes = (vault) => JSON.stringify(vault._doc.settings);

async function sendOnce(stored) {
    const vault = await vaultHolding(stored);
    const settings = await commitAdsStep({ vault });
    return { vault, ads: settings.ads };
}

describe('a wallet on the default amounts', () => {
    it.each([
        ['EUR', '0.05', '5'],
        ['JPY', '5', '500'],
        ['KRW', '50', '5000'],
        ['INR', '4', '400'],
    ])('follows a %s display currency with its first send, and stores no amount', async (code, perTransaction, sendAt) => {
        const { vault, ads } = await sendOnce({ fiatCurrency: code });
        expect(ads).toMatchObject({ currency: code, perTransaction, sendAt, queued: perTransaction });
        expect(bytes(vault)).toBe(
            `{"schemaVersion":5,"fiatCurrency":"${code}","ads":{"currency":"${code}","queued":"${perTransaction}"}}`,
        );
        expect(adsSettingsOf(await vault.settings.get())).toMatchObject({ perTransaction, sendAt });
    });

    it.each([
        ['JPY', '3.45', '5', '500', '8.45'],
        ['KRW', '3.45', '50', '5000', '53.45'],
        ['INR', '3.45', '4', '400', '7.45'],
    ])('a %s queue that already holds money keeps it and adds the new default', async (code, held, perTransaction, sendAt, after) => {
        const { ads } = await sendOnce({ fiatCurrency: code, ads: { currency: code, queued: held } });
        expect(ads).toMatchObject({ currency: code, perTransaction, sendAt, queued: after });
    });

    it('a donations-off wallet follows the currency and still adds nothing', async () => {
        const { vault, ads } = await sendOnce({ fiatCurrency: 'JPY', ads: { perTransaction: '0' } });
        expect(ads).toMatchObject({ currency: 'JPY', perTransaction: '0', sendAt: '500', queued: '0' });
        expect(vault._doc.settings.ads).toEqual({ currency: 'JPY', perTransaction: '0' });
    });

    it('a per-chain record migrates to its own currency defaults', () => {
        expect(migrateLegacyAds({ schemaVersion: 3, fiatCurrency: 'JPY' }))
            .toMatchObject({ currency: 'JPY', perTransaction: '5', sendAt: '500' });
        expect(migrateLegacyAds({ schemaVersion: 3, fiatCurrency: 'JPY', ads: { enabled: false } }).perTransaction).toBe('0');
    });
});

describe('USD storage', () => {
    it('stores the same bytes, and a USD queue holding money stays USD under another display currency', async () => {
        const { vault } = await sendOnce({});
        expect(bytes(vault)).toBe('{"schemaVersion":5,"ads":{"queued":"0.05"}}');
        await updateSettings(vault, { ads: { perTransaction: '0.1', sendAt: '25', currency: 'USD' } });
        expect(bytes(vault)).toBe('{"schemaVersion":5,"ads":{"perTransaction":"0.1","sendAt":"25","queued":"0.05"}}');
        await updateSettings(vault, { ads: { perTransaction: '0.05', sendAt: '5', currency: 'USD' } });
        expect(bytes(vault)).toBe('{"schemaVersion":5,"ads":{"queued":"0.05"}}');
        await updateSettings(vault, { fiatCurrency: 'JPY' });
        await commitAdsStep({ vault });
        expect(bytes(vault)).toBe('{"schemaVersion":5,"fiatCurrency":"JPY","ads":{"queued":"0.10"}}');
    });
});

describe('currency patches', () => {
    it.each([
        ['queued money', { queued: '500' }],
        ['donated money', { donated: '500' }],
        ['a reservation', {
            reserved: {
                id: 'ads-held',
                fiat: '500',
                currency: 'JPY',
                chainId: 'bitcoin-mainnet',
                pendingTxId: null,
                at: 1,
            },
        }],
    ])('reject a relabel when the queue has %s, including unrelated settings', async (_state, held) => {
        const vault = await vaultHolding({
            fiatCurrency: 'JPY',
            theme: 'system',
            ads: { currency: 'JPY', ...held },
        });

        await expect(updateSettings(vault, { theme: 'dark', ads: { currency: 'GBP' } }))
            .rejects.toThrow(/cannot change ads currency/i);
        expect(await vault.settings.get()).toMatchObject({
            theme: 'system',
            ads: { currency: 'JPY', ...held },
        });
    });

    it.each([
        ['defaults', {}, { perTransaction: '5', sendAt: '500' }],
        ['supplied amounts', { perTransaction: '7', sendAt: '700' }, { perTransaction: '7', sendAt: '700' }],
        ['one supplied amount', { perTransaction: '7' }, { perTransaction: '7', sendAt: '500' }],
    ])('changes an empty queue with %s for the new currency', async (_case, amounts, expected) => {
        const vault = await vaultHolding({ theme: 'system' });
        const updated = await updateSettings(vault, { theme: 'dark', ads: { currency: 'JPY', ...amounts } });

        expect(updated).toMatchObject({ theme: 'dark', ads: { currency: 'JPY', ...expected } });
    });

    it('keeps donations off while taking the new currency send-at default', async () => {
        const vault = await vaultHolding({ ads: { perTransaction: '0' } });
        const updated = await updateSettings(vault, { ads: { currency: 'JPY' } });

        expect(updated.ads).toMatchObject({ currency: 'JPY', perTransaction: '0', sendAt: '500' });
    });

    it('treats a null reservation as empty when changing currency', async () => {
        const vault = await vaultHolding({ ads: { reserved: null } });
        const updated = await updateSettings(vault, { ads: { currency: 'JPY' } });

        expect(updated.ads).toMatchObject({ currency: 'JPY', perTransaction: '5', sendAt: '500' });
    });

    it('rejects a currency with no donation amounts without applying other settings', async () => {
        const vault = await vaultHolding({ theme: 'system' });

        await expect(updateSettings(vault, { theme: 'dark', ads: { currency: 'XYZ' } }))
            .rejects.toThrow(/no automatic donation amounts/i);
        expect(await vault.settings.get()).toMatchObject({ theme: 'system', ads: { currency: 'USD' } });
    });

    it('detects a relabel from the merged settings even when the ads patch is not plain', async () => {
        class AdsPatch {
            constructor() {
                Object.assign(this, createDefaultSettings().ads, { currency: 'GBP', queued: '500' });
            }
        }
        const vault = await vaultHolding({ ads: { currency: 'JPY', queued: '500' } });

        await expect(updateSettings(vault, { ads: new AdsPatch() }))
            .rejects.toThrow(/cannot change ads currency/i);
        expect((await vault.settings.get()).ads).toMatchObject({ currency: 'JPY', queued: '500' });
    });

    it('rejects an amount outside the new currency bounds without applying other settings', async () => {
        const vault = await vaultHolding({ theme: 'system' });

        await expect(updateSettings(vault, {
            theme: 'dark',
            ads: { currency: 'JPY', perTransaction: '1501' },
        })).rejects.toThrow(/invalid settings/i);
        expect(await vault.settings.get()).toMatchObject({ theme: 'system', ads: { currency: 'USD' } });
    });
});

describe("a user's own amounts", () => {
    it.each(['EUR', 'JPY', 'KRW', 'INR'])('stay in USD when the display currency becomes %s', async (code) => {
        const { vault, ads } = await sendOnce({ fiatCurrency: code, ads: { perTransaction: '0.1' } });
        expect(ads).toMatchObject({ currency: 'USD', perTransaction: '0.1', sendAt: '5', queued: '0.1' });
        expect(vault._doc.settings.ads).toEqual({ perTransaction: '0.1', queued: '0.1' });
        const sendAt = await sendOnce({ fiatCurrency: code, ads: { sendAt: '25' } });
        expect(sendAt.ads).toMatchObject({ currency: 'USD', perTransaction: '0.05', sendAt: '25', queued: '0.05' });
    });

    it('in yen stay as stored, below the bounds a new amount must meet', async () => {
        const { vault, ads } = await sendOnce({
            fiatCurrency: 'JPY', ads: { currency: 'JPY', perTransaction: '0.1', sendAt: '10', queued: '9' },
        });
        expect(ads).toMatchObject({ currency: 'JPY', perTransaction: '0.1', sendAt: '10', queued: '9.1' });
        const themed = await updateSettings(vault, { theme: 'dark' });
        expect(themed.ads).toMatchObject({ perTransaction: '0.1', sendAt: '10', queued: '9.1' });
    });

    it('equal to the USD default number are kept in yen', async () => {
        const vault = await vaultHolding({ fiatCurrency: 'JPY', ads: { currency: 'JPY', queued: '20' } });
        await updateSettings(vault, { ads: { perTransaction: '0.05', sendAt: '5', currency: 'JPY' } });
        expect((await vault.settings.get()).ads).toMatchObject({ perTransaction: '0.05', sendAt: '5' });
    });

    it.each([['JPY', '1500', '1501'], ['KRW', '10000', '10001'], ['INR', '800', '801']])(
        'may reach the %s cap and not pass it',
        (currency, top, over) => {
            const base = createDefaultSettings();
            const withAmount = (perTransaction) => validateSettings({ ...base, ads: { ...base.ads, currency, perTransaction } });
            expect(withAmount(top).ok).toBe(true);
            expect(withAmount(over).ok).toBe(false);
        },
    );
});

describe('a payout booked while the display currency differs', () => {
    it('is counted in the currency it was paid in', async () => {
        const vault = await vaultHolding({ fiatCurrency: 'JPY' });
        const s = await commitAdsStep({ vault, donationIncluded: true, donatedFiat: '5', currency: 'USD' });
        expect(s.ads).toMatchObject({ currency: 'USD', donated: '5', donationCount: 1, queued: '0.05' });
    });
});
