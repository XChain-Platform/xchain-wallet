// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Donation changes on the real page, hook, flow and vault while an earlier save
// has not answered, in another window, or from a page read before the queue
// changed currency. Off stays off, queued money keeps its currency, and an
// amount is stored in the currency it was picked in.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { AdsSection } from '../../../packages/core/src/shared/components/settings/AdsSection.jsx';
import { commitAdsStep } from '../../../packages/core/src/flows/ads.js';
import { getSettings, updateSettings } from '../../../packages/core/src/flows/settings.js';
import { ADS_AMOUNTS, adsAmountsFor } from '../../../packages/core/src/schemas/adsAmounts.js';
import { SUPPORTED_DISPLAY_CURRENCIES } from '../../../packages/core/src/shared/utils/displayCurrency.js';
import { InMemoryBackend, Vault } from '../../../packages/core/src/storage/index.js';
import { selectOption } from '../../helpers/selectOption.js';

const CURRENCIES = Object.keys(ADS_AMOUNTS);
const NOT_SAVED = "This donation setting wasn't saved. Try again.";

async function vaultHolding(stored = {}) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    vault._doc.settings = { schemaVersion: 5, ...stored };
    return vault;
}
const adsIn = async (vault) => (await getSettings(vault)).ads;

/** A page whose saves reach the vault at once and answer only at `answer()`. */
async function openPage(vault) {
    const writes = [];
    let release = [];
    const messaging = {
        getSettings: vi.fn(() => getSettings(vault)),
        updateSettings: (patch) => {
            const write = updateSettings(vault, patch);
            const held = new Promise((resolve) => { release.push(resolve); });
            const answered = held.then(() => write);
            write.catch(() => {});
            writes.push(answered);
            return answered;
        },
    };
    const view = render(<MessagingProvider shell="web" messaging={messaging}><AdsSection /></MessagingProvider>);
    await view.findByTestId('ads-page');
    const row = (id) => view.container.querySelector(`[data-settings-row-id="${id}"]`);
    const pick = (id, choice) => selectOption(within(row(id)).getByRole('combobox'), choice);
    const type = (field, value) => {
        const input = view.getByTestId(`ads-custom-${field}`);
        fireEvent.change(input, { target: { value } });
        fireEvent.blur(input);
    };
    const answer = () => act(async () => {
        release.forEach((resolve) => resolve());
        release = [];
        await Promise.allSettled(writes);
    });
    return { answer, messaging, pick, row, type, view };
}

const EDITS = {
    off: (page) => page.pick('ads-per-transaction', '0'),
    recipient: (page) => page.pick('ads-donate-to', 'community'),
    'send-at': (page) => page.pick('ads-send-at', { index: 2 }),
    'custom send-at': (page, currency) => {
        page.pick('ads-send-at', 'custom');
        page.type('sendAt', adsAmountsFor(currency).sendAtMin);
    },
};

/** Off with every other edit, and with every pair of them, in every order. */
const ORDERS = ['send-at', 'custom send-at'].flatMap((sendAt) => [
    ['off', sendAt],
    [sendAt, 'off'],
    ['off', 'recipient', sendAt],
    ['off', sendAt, 'recipient'],
    ['recipient', 'off', sendAt],
    [sendAt, 'off', 'recipient'],
    ['recipient', sendAt, 'off'],
    [sendAt, 'recipient', 'off'],
]).concat([['off', 'recipient'], ['recipient', 'off']]);

// No screen offers the won, so a won queue is one the page shows in dollars
// until it holds money.
const shownFor = (code) => (SUPPORTED_DISPLAY_CURRENCIES.includes(code) ? code : 'USD');
const otherThan = (code) => (code === 'JPY' ? 'USD' : 'JPY');
const emptyQueueShownIn = (code) => vaultHolding({
    fiatCurrency: code,
    ads: { currency: shownFor(code) === code ? otherThan(code) : code },
});

/** A page read in one currency, after which a send books money in `code`. */
async function pageBehindQueue(code) {
    const vault = await vaultHolding({ fiatCurrency: code === 'USD' ? 'JPY' : 'USD' });
    const page = await openPage(vault);
    await updateSettings(vault, { fiatCurrency: code });
    await commitAdsStep({ vault });
    const { perTransaction } = adsAmountsFor(code);
    expect(await adsIn(vault)).toMatchObject({ currency: code, queued: perTransaction });
    return { vault, page, queued: perTransaction };
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe.each(CURRENCIES)('donations turned off with a %s queue', (code) => {
    it('stay off through every other edit in every order before any save answers', async () => {
        const shown = shownFor(code);
        for (const order of ORDERS) {
            const vault = await emptyQueueShownIn(code);
            const page = await openPage(vault);
            for (const edit of order) EDITS[edit](page, shown);
            await page.answer();

            const label = order.join(', ');
            const ads = await adsIn(vault);
            expect(ads.perTransaction, label).toBe('0');
            if (order.includes('recipient')) expect(ads.recipient, label).toBe('community');
            if (order.includes('send-at')) {
                expect(ads, label).toMatchObject({ currency: shown, sendAt: adsAmountsFor(shown).sendAtOptions[2] });
            }
            if (order.includes('custom send-at')) {
                expect(ads, label).toMatchObject({ currency: shown, sendAt: adsAmountsFor(shown).sendAtMin });
            }
            expect(page.view.getByTestId('ads-hero'), label).toHaveTextContent('Automatic Donations off');
            cleanup();
        }
    });

    it.each([['before', false], ['after', true]])(
        'stay off through an edit in a second window, in either order, made %s the earlier one hears back',
        async (_when, answered) => {
            const deaf = (event) => event.stopImmediatePropagation();
            window.addEventListener('xc:settings-changed', deaf);
            try {
                const edits = ['recipient', 'send-at', 'custom send-at'];
                for (const order of edits.flatMap((edit) => [['off', edit], [edit, 'off']])) {
                    const vault = await emptyQueueShownIn(code);
                    const first = await openPage(vault);
                    const second = await openPage(vault);
                    EDITS[order[0]](first, shownFor(code));
                    if (answered) await first.answer();
                    EDITS[order[1]](second, shownFor(code));
                    await first.answer();
                    await second.answer();
                    expect((await adsIn(vault)).perTransaction, order.join(', ')).toBe('0');
                    cleanup();
                }
            } finally {
                window.removeEventListener('xc:settings-changed', deaf);
            }
        },
    );

    it('are saved off by a page behind the queue, and stay off through its other edits', async () => {
        for (const order of ORDERS) {
            const { vault, page, queued } = await pageBehindQueue(code);
            for (const edit of order) EDITS[edit](page, code === 'USD' ? 'JPY' : 'USD');
            await page.answer();
            expect(await adsIn(vault), order.join(', ')).toMatchObject({ currency: code, perTransaction: '0', queued });
            cleanup();
        }
    });
});

describe.each([
    ['a donated total', () => ({ donated: '5', donationCount: 1 })],
    ['a held reservation', (currency) => ({
        reserved: { id: 'ads-held', fiat: '5', currency, chainId: 'bitcoin-mainnet', pendingTxId: null, at: 1 },
    })],
])('a page behind a queue with %s', (_state, held) => {
    it.each(CURRENCIES)('saves Off in %s and leaves the queue alone', async (code) => {
        const vault = await vaultHolding({ fiatCurrency: otherThan(code) });
        const page = await openPage(vault);
        await updateSettings(vault, { fiatCurrency: code, ads: { currency: code, ...held(code) } });
        EDITS.off(page);
        await page.answer();
        expect(await adsIn(vault)).toMatchObject({ currency: code, perTransaction: '0', ...held(code) });
    });
});

describe.each(CURRENCIES)('an amount refused because the queue now holds %s', (code) => {
    const { perTransaction, perTransactionOptions } = adsAmountsFor(code);

    it('says so, shows the queue as it is, and saves the next pick in its currency', async () => {
        const { vault, page, queued } = await pageBehindQueue(code);
        page.pick('ads-per-transaction', { index: 1 });
        await page.answer();
        await waitFor(() => expect(within(page.row('ads-per-transaction')).getByRole('combobox').value).toBe(perTransaction));
        expect(page.row('ads-per-transaction')).toHaveTextContent(NOT_SAVED);
        expect(await adsIn(vault)).toMatchObject({ currency: code, perTransaction, queued });

        page.pick('ads-per-transaction', { index: 3 });
        await page.answer();
        expect(await adsIn(vault)).toMatchObject({ currency: code, perTransaction: perTransactionOptions[3], queued });
        expect(page.row('ads-per-transaction')).not.toHaveTextContent(NOT_SAVED);
    });

    it('is not left in the Custom field under the new currency', async () => {
        const { vault, page, queued } = await pageBehindQueue(code);
        page.pick('ads-per-transaction', 'custom');
        page.type('perTransaction', '2');
        await page.answer();
        const field = () => page.view.getByTestId('ads-custom-perTransaction');
        await waitFor(() => expect(field().value).toBe(perTransaction));
        expect(page.row('ads-per-transaction')).toHaveTextContent(NOT_SAVED);

        fireEvent.blur(field());
        await page.answer();
        expect(await adsIn(vault)).toMatchObject({ currency: code, perTransaction, queued });
        page.type('perTransaction', '3');
        await page.answer();
        expect(await adsIn(vault)).toMatchObject({ currency: code, perTransaction: '3', queued });
    });
});

it('a refused amount keeps the page when the settings cannot be read again', async () => {
    const { vault, page } = await pageBehindQueue('JPY');
    page.messaging.getSettings.mockRejectedValueOnce(new Error('storage went away'));
    page.pick('ads-per-transaction', { index: 1 });
    await page.answer();
    expect(page.row('ads-per-transaction')).toHaveTextContent(NOT_SAVED);

    page.pick('ads-per-transaction', '0');
    await page.answer();
    expect(await adsIn(vault)).toMatchObject({ currency: 'JPY', perTransaction: '0', queued: '5' });
});

it('a refused pick over a typed amount still shows that amount, so None can be picked', async () => {
    const vault = await vaultHolding({ ads: { perTransaction: '7' } });
    const page = await openPage(vault);
    const save = page.messaging.updateSettings;
    page.messaging.updateSettings = async () => { throw new Error('disk full'); };
    page.pick('ads-per-transaction', '0.1');
    await waitFor(() => expect(page.row('ads-per-transaction')).toHaveTextContent(NOT_SAVED));
    expect(within(page.row('ads-per-transaction')).getByRole('combobox')).toHaveTextContent('Custom');
    expect(page.view.getByTestId('ads-custom-perTransaction').value).toBe('7');

    page.messaging.updateSettings = save;
    page.pick('ads-per-transaction', '0');
    await page.answer();
    expect((await adsIn(vault)).perTransaction).toBe('0');
});

describe('None picked again before the pick that turned donations on answers', () => {
    it.each([
        ['a preset', (page) => page.pick('ads-per-transaction', '0.1'), (page) => page.pick('ads-per-transaction', '0')],
        ['a typed amount', (page) => {
            page.pick('ads-per-transaction', 'custom');
            page.type('perTransaction', '0.2');
        }, (page) => page.type('perTransaction', '0')],
    ])('turns them off after %s', async (_case, turnOn, turnOff) => {
        const vault = await vaultHolding({ ads: { perTransaction: '0' } });
        const page = await openPage(vault);
        turnOn(page);
        turnOff(page);
        await page.answer();
        expect((await adsIn(vault)).perTransaction).toBe('0');
    });
});

describe.each(SUPPORTED_DISPLAY_CURRENCIES)('amounts picked under a new %s display currency', (code) => {
    it.each([['per transaction first', false], ['send at first', true]])(
        'are both stored in it, %s, before either save answers',
        async (_case, reversed) => {
            const vault = await emptyQueueShownIn(code);
            const page = await openPage(vault);
            const picks = [['ads-per-transaction', { index: 3 }], ['ads-send-at', { index: 1 }]];
            for (const [id, choice] of reversed ? picks.reverse() : picks) page.pick(id, choice);
            await page.answer();
            const { perTransactionOptions, sendAtOptions } = adsAmountsFor(code);
            expect(await adsIn(vault)).toMatchObject({
                currency: code, perTransaction: perTransactionOptions[3], sendAt: sendAtOptions[1],
            });
        },
    );
});
