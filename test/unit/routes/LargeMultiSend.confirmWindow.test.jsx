// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';

const price = vi.hoisted(() => ({ rate: null }));
vi.mock('../../../packages/core/src/shared/hooks/useFiatRate.js', async (importOriginal) => ({
    ...(await importOriginal()),
    useFiatRate: ({ enabled }) => (enabled ? price.rate : null),
    useTickFiatRate: () => null,
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { setLocale } from '../../../packages/core/src/i18n/index.js';
import { LargeMultiSend } from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';
import { hydrateEnvelopeError, serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { coinReadRefusal, LAGGING, NOT_READY } from '../../helpers/trackerRefusals.js';

const CHAIN = 'bitcoin-mainnet';
const FROM = '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr';
const ALICE = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const BOB = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const FIVE = Object.freeze({ transactions: 5, fee: 412_600, coinNeeded: 500_000 });

function host(estimate = FIVE) {
    return {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs: [] }),
        largeMultiSendEstimate: vi.fn().mockResolvedValue(estimate),
        largeMultiSendStart: vi.fn().mockReturnValue(new Promise(() => {})),
        largeMultiSendStatus: vi.fn().mockResolvedValue(null),
        estimateFee: vi.fn().mockResolvedValue({
            low: { rate: 1 }, normal: { rate: 6 }, fast: { rate: 12 },
        }),
        getSettings: vi.fn().mockResolvedValue({}),
    };
}

async function openWindow(rows, messaging = host(), ticks = ['XCHAIN', 'RAREPEPE', 'PEPECASH']) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <LargeMultiSend
                walletId="wallet-a"
                chainId={CHAIN}
                from={FROM}
                balances={{ BTC: '10', ...Object.fromEntries(ticks.map((tick) => [tick, '99999999999999999999'])) }}
                divisibilityByTick={{ BTC: 8, ...Object.fromEntries(ticks.map((tick) => [tick, 8])) }}
                nativeTick="BTC"
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([rows.join('\n')], 'list.csv', { type: 'text/csv' })] },
    });
    const sentence = (await screen.findByTestId('confirm-sentence')).textContent;
    await screen.findByText(/^Transactions?$/);
    const fees = screen.getByRole('button', { name: /^Speed and Fees/ });
    await waitFor(() => expect(messaging.largeMultiSendEstimate)
        .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 6 })));
    const reviewFee = fees.textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm Large Send' });
    const paragraphs = () => [...dialog.querySelectorAll('p')].slice(1).map((p) => p.textContent);
    return { dialog, fees, messaging, paragraphs, reviewFee, sentence };
}

beforeEach(() => { price.rate = { rate: 65_000, fiatCurrency: 'USD' }; });
afterEach(cleanup);

describe('Large Send confirm window', () => {
    it.each([['not ready', NOT_READY], ['behind', LAGGING]])(
        'says the balance service is catching up when it is %s', async (_name, text) => {
            const messaging = host();
            messaging.largeMultiSendStart.mockRejectedValue(
                hydrateEnvelopeError(serializeError(coinReadRefusal(text)).error),
            );
            const { dialog } = await openWindow([`${ALICE},XCHAIN,5`], messaging);
            fireEvent.click(within(dialog).getAllByRole('button').at(-1));
            await waitFor(() => expect(document.body).toHaveTextContent(/still catching up\. This delay is on our side/));
            expect(document.body).not.toHaveTextContent(/Couldn't complete this request|utxo-tracker/);
            expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        },
    );

    it('asks about one token with the review amount, people, transactions and price', async () => {
        const { dialog, paragraphs, reviewFee, sentence } = await openWindow([
            `${ALICE},XCHAIN,39999999`, `${BOB},XCHAIN,1`,
        ]);

        expect(sentence).toBe('Send 40,000,000 XCHAIN to 2\u00a0people');
        expect(reviewFee).toContain('~$268.19');
        expect(paragraphs()).toEqual([
            `${sentence}?`,
            'About 5 transactions. Network fee about $268.19.',
        ]);
        expect(dialog).toHaveAccessibleDescription(
            `${sentence}? About 5 transactions. Network fee about $268.19.`,
        );
    });

    it('counts the tokens when the list has several', async () => {
        const { paragraphs, sentence } = await openWindow([
            `${ALICE},XCHAIN,1`, `${BOB},RAREPEPE,2`, `${BOB},PEPECASH,3`,
        ]);

        expect(paragraphs()[0]).toBe('Send 3 tokens to 2\u00a0people?');
        expect(paragraphs()[0]).toBe(`${sentence}?`);
    });

    it('reads right for one person and one transaction', async () => {
        const { paragraphs } = await openWindow(
            [`${ALICE},XCHAIN,5`],
            host({ transactions: 1, fee: 412, coinNeeded: 900 }),
        );

        expect(paragraphs()).toEqual([
            'Send 5 XCHAIN to 1\u00a0person?',
            'About 1 transaction. Network fee about $0.27.',
        ]);
    });

    it.each(['es', 'ru'])('writes the transaction count as the review does in %s', async (locale) => {
        const { paragraphs } = await openWindow(
            [`${ALICE},XCHAIN,5`],
            host({ transactions: 1_234, fee: 412_600, coinNeeded: 500_000 }),
        );
        try {
            await act(() => setLocale(locale));
            const facts = screen.getByTestId('confirm-facts').textContent;
            const [shown] = paragraphs()[1].match(/1\D?234/);
            expect(facts).toContain(shown);
        } finally {
            await act(() => setLocale('en'));
        }
    });

    it('says only that nothing can be paid when the coin no longer covers the send', async () => {
        const messaging = host();
        messaging.largeMultiSendEstimate.mockImplementation(({ feeRate }) => Promise.resolve(
            feeRate === 12 ? { ...FIVE, coinNeeded: 9_000_000_000 } : FIVE,
        ));
        const { dialog, fees, paragraphs } = await openWindow([`${ALICE},XCHAIN,5`], messaging);

        fireEvent.click(fees);
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '2' },
        });

        await waitFor(() => expect(paragraphs()).toEqual([
            screen.getByTestId('confirm-sentence').textContent,
        ]));
        expect(paragraphs()[0]).not.toContain('Send 5');
        expect(within(dialog).getByRole('button', { name: 'Confirm Send' })).toBeDisabled();
    });

    it('gives the fee in coin when there is no price', async () => {
        price.rate = null;
        const { paragraphs, reviewFee } = await openWindow([`${ALICE},XCHAIN,5`]);

        expect(reviewFee).toContain('0.004126');
        expect(paragraphs()[1]).toBe('About 5 transactions. Network fee about 0.004126 BTC.');
    });

    it('leaves the fee out when the estimate has none', async () => {
        const { paragraphs } = await openWindow(
            [`${ALICE},XCHAIN,5`],
            host({ transactions: 5, fee: 0, coinNeeded: 900 }),
        );

        expect(paragraphs()[1]).toBe('About 5 transactions.');
    });

    it('drops the second sentence while a changed fee is still being estimated', async () => {
        const messaging = host();
        messaging.largeMultiSendEstimate.mockImplementation(({ feeRate }) => (
            feeRate === 12 ? new Promise(() => {}) : Promise.resolve(FIVE)
        ));
        const { dialog, fees, paragraphs } = await openWindow([`${ALICE},XCHAIN,5`], messaging);

        fireEvent.click(fees);
        fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
            target: { value: '2' },
        });
        await waitFor(() => expect(messaging.largeMultiSendEstimate)
            .toHaveBeenLastCalledWith(expect.objectContaining({ feeRate: 12 })));

        expect(paragraphs()).toEqual(['Send 5 XCHAIN to 1\u00a0person?']);
        expect(within(dialog).getByRole('button', { name: 'Confirm Send' })).toBeDisabled();
    });

    it('keeps a long token name and amount whole', async () => {
        const tick = `${'LONGTOKENNAME'.repeat(9)}.SUB`;
        const { paragraphs } = await openWindow([`${ALICE},${tick},12345678901234.12345678`], host(), [tick]);

        expect(paragraphs()[0]).toBe(`Send 12,345,678,901,234.12345678 ${tick} to 1\u00a0person?`);
    });

    it('closes on Cancel without sending and sends the reviewed list once on Confirm', async () => {
        const { dialog, messaging } = await openWindow([`${ALICE},XCHAIN,5`]);

        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(messaging.largeMultiSendStart).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm Send' });
        await act(async () => {
            fireEvent.click(confirm);
            fireEvent.click(confirm);
        });
        expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(messaging.largeMultiSendStart).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN,
            from: FROM,
            feeRate: 6,
            rows: [{ address: ALICE, tick: 'XCHAIN', amount: '5' }],
        }));
    });
});
