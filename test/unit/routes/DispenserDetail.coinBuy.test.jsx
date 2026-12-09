// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A coin-priced dispenser (the common shape on the public testnet) had no Buy
// control: the panel printed the pay-to address and told the buyer to use
// another wallet, though this wallet already sends the native coin through
// the same flow the token lane calls. These drive the real component through
// to the signed request and pin the base-unit amount that request becomes.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import React from 'react';
import { useFakeTimeouts } from '../../helpers/fakeTimeouts.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { DispenserDetail } from '../../../packages/core/src/shared/routes/DispenserDetail.jsx';
import { nativePaymentOutput } from '../../../packages/core/src/flows/nativePayment.js';

const CHAIN = 'dogecoin-testnet';
const BUYER = 'nBuyerBuyerBuyerBuyerBuyerBuyerBuyer1';
const OWNER = 'ndNNBSVgGUvHfh6k3xYmZVstV7nLRacsnH';

const buyerAddress = {
    id: 'addr-1', address: BUYER, publicKey: '02ab',
    derivationPath: "m/44'/1'/0'/0/0", source: 'hd',
};
const ownerAddress = {
    id: 'addr-2', address: OWNER, publicKey: '02cd',
    derivationPath: "m/44'/1'/0'/0/1", source: 'hd',
};

// 100 DOGESWAP per fill for 2 DOGE.
const COIN_PAID = {
    action_index: '816',
    source: OWNER,
    address: OWNER,
    give_tick: 'DOGESWAP',
    give_amount: '100',
    get_tick: null,
    get_coin: 'DOGE',
    get_amount: '2.00000000',
    fiat: null,
    fiat_amount: null,
    oracle_address: null,
    escrow_remaining: '1000',
    status: 'open',
    current_status: 'open',
};
const TOKEN_PAID = {
    ...COIN_PAID, action_index: '817', get_tick: 'MEMEVALID', get_coin: null, get_amount: '5',
};
// Priced in fiat: GET_AMOUNT is a placeholder and the coin owed is fixed only
// when the payment lands, so the wallet cannot size a send for it.
const FIAT_PRICED = {
    ...COIN_PAID, action_index: '818', get_amount: '0.00000000', fiat: 'USD', fiat_amount: '1.50',
};
const COMPOSED = {
    psbt: '70736274ff', encoding: 'P2SH', actionString: 'SEND|1|MEMEVALID', version: 1,
    decoded: { summary: 'Send payment', details: [], warnings: [] },
};
const PASS = { verdict: 'pass', findings: [] };
const REFUSED = {
    verdict: 'fail',
    findings: [{ severity: 'error', overridable: false, code: 'INVALID_FIELD_VALUE', message: 'The network would refuse this action.' }],
};

async function mount(dispenser, {
    addresses = [buyerAddress],
    dogeSats = '1000000000',
    destinationRows = [],
    settings = {},
    walletMode = 'full',
    preflight = PASS,
} = {}) {
    // The wallet's mode is read from the wallet list, not from settings.
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    useFakeTimeouts();
    const messaging = {
        getDispenserByActionIndex: vi.fn().mockResolvedValue(dispenser),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: addresses }),
        getDispenses: vi.fn().mockResolvedValue({ data: [] }),
        getWalletBalances: vi.fn().mockResolvedValue({
            [CHAIN]: addresses.map((a) => ({
                address: a.address,
                balances: {
                    native: { tick: 'DOGE', quantity: dogeSats, divisibility: 8 },
                    tokens: [{ tick: 'MEMEVALID', quantity: '250', divisibility: 0 }],
                },
            })),
        }),
        getSettings: vi.fn().mockResolvedValue(settings),
        getSignerStatus: vi.fn().mockResolvedValue({ unlocked: false }),
        getDispensersForAddress: vi.fn().mockResolvedValue({ data: destinationRows }),
        composeForConfirm: vi.fn().mockImplementation(({ tick }) => Promise.resolve({
            ...COMPOSED,
            actionString: `SEND|1|${tick}`,
            bareNativePayment: tick === 'DOGE',
        })),
        preflight: vi.fn().mockResolvedValue(preflight),
        reserve: vi.fn().mockResolvedValue(null),
        releaseReservation: vi.fn().mockResolvedValue(null),
        checkInputLiveness: vi.fn().mockResolvedValue({ verdict: 'live', spent: [] }),
        requoteNativeFee: vi.fn().mockResolvedValue(null),
        sendToken: vi.fn().mockResolvedValue({ txid: 'deadbeef' }),
        sendAssetHw: vi.fn(),
        buildSendPsbtRequest: vi.fn().mockResolvedValue({
            psbtHex: COMPOSED.psbt,
            encoding: COMPOSED.encoding,
            fromAddress: BUYER,
            chainId: CHAIN,
        }),
    };
    render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(DispenserDetail, {
                walletId: 'w', chainId: CHAIN, actionIndex: dispenser.action_index,
                onBack() {}, onCanceled() {},
            }),
        ),
    );
    for (let pass = 0; pass < 3; pass += 1) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(400);
        });
    }
    vi.useRealTimers();
    // Every viewer opens on Actions; a buyer's first row opens the Buy page.
    // A row this wallet cannot buy from is dimmed and the press does nothing;
    // the owner has no Buy row at all.
    await screen.findByRole('list', { name: 'Dispenser actions' });
    const buyRow = screen.queryByTestId('dispenser-buy-row');
    if (buyRow) fireEvent.click(buyRow);
    return messaging;
}

const buyButton = () => screen.findByRole('button', { name: /^Buy \d+ Dispenses?$/ });
const noBuyButton = () => screen.queryByRole('button', { name: /^Buy \d+ Dispenses?$/ });
const dispensesField = () => screen.findByLabelText(/^How Many Dispenses/i);

afterEach(() => {
    cleanup();
    resetWalletModes();
    vi.useRealTimers();
});

async function settleDestinationLookup() {
    for (let pass = 0; pass < 3; pass += 1) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(400);
        });
    }
}

describe('coin-paid dispenser: Buy from this wallet', () => {
    it('shows a Buy control with the native balance, beside the pay-to address and Copy', async () => {
        await mount(COIN_PAID);
        expect(await buyButton()).toBeInTheDocument();
        expect(await screen.findByText(/10 DOGE available/)).toBeInTheDocument();
        // The other-wallet path stays for buyers who prefer it.
        expect(screen.getByText(OWNER, { selector: 'code' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Copy Dispenser Payment Address$/ })).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/on the roadmap/);
    });

    it('signs 3 fills of 2 DOGE as one native send of 600000000 base units to the dispenser', async () => {
        const messaging = await mount(COIN_PAID);
        await screen.findByText(/10 DOGE available/);
        fireEvent.change(await dispensesField(), { target: { value: '3' } });
        const buy = await buyButton();
        await waitFor(() => expect(buy).toBeEnabled());
        fireEvent.click(buy);

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0]).toMatchObject({
            walletId: 'w', chainId: CHAIN, to: OWNER, tick: 'DOGE', amount: '6',
            from: { address: BUYER },
        });
        expect(screen.getByTestId('confirm-source')).toHaveTextContent(BUYER.slice(0, 6));
        // The confirm screen's own title is the only review heading.
        expect(screen.queryByText('Review purchase')).toBeNull();
        const review = screen.getByTestId('confirm-facts');
        expect(review).toHaveTextContent('Price per fill2.00000000 DOGE');
        expect(review).toHaveTextContent('Fills3');
        expect(review).toHaveTextContent('You receive300 DOGESWAP');
        // No Total block (G127 revised 2026-11-16): the 6 DOGE payment is
        // said by the sentence or the You send row, the fee by its own row.
        expect(screen.queryByTestId('confirm-total')).toBeNull();
        expect(screen.getByTestId('confirm-modal').textContent).toMatch(/(^|[^\d.])6 DOGE/);
        expect(screen.getByTestId('confirm-fee-network')).toHaveTextContent('DOGE');
        expect(screen.queryByTestId('preflight-chip')).toBeNull();
        fireEvent.change(await screen.findByLabelText(/Password/i, { selector: 'input' }), { target: { value: 'pw' } });
        const approve = screen.getByTestId('confirm-approve');
        await waitFor(() => expect(approve).toBeEnabled());
        fireEvent.click(approve);

        await waitFor(() => expect(messaging.sendToken).toHaveBeenCalledTimes(1));
        const req = messaging.sendToken.mock.calls[0][0];
        expect(req.to).toBe(OWNER);
        expect(req.tick).toBe('DOGE');
        expect(req.amount).toBe('6');
        expect(req.from.address).toBe(BUYER);
        expect(req.password).toBe('pw');
        expect(req.prebuiltPsbt).toMatchObject({ psbtHex: COMPOSED.psbt, encoding: COMPOSED.encoding });
        expect(req.actionSummary).toMatch(/^Buy 3 fills from dispenser #816: 6 DOGE for 300 DOGESWAP$/);
        // What the flow turns that request into on the wire: the destination
        // output, in base units, exact.
        const out = nativePaymentOutput({
            tick: req.tick, amount: req.amount, destination: req.to, descriptor: { coin: 'dogecoin' },
        });
        expect(out).toEqual({ address: OWNER, value: '600000000' });
        expect(messaging.sendAssetHw).not.toHaveBeenCalled();
        expect(await screen.findByText(/Buy submitted/)).toBeInTheDocument();
        expect(screen.getByText(/You paid 6 DOGE/)).toBeInTheDocument();
        // The shared result screen: notice first, the txid as a fact row when
        // there is one, the open-dispenser caveat in a WarningCard, then Done.
        expect(screen.getByTestId('result-screen-notice')).toHaveTextContent(/Buy submitted/);
        expect(screen.getByText(/If the dispenser is still open when this confirms/).closest('[data-warning-line]'))
            .not.toBeNull();
        expect(screen.getByRole('button', { name: 'Done' }).querySelector('svg')).toBeTruthy();
    });

    it('shows a failed buy in house copy, not the encoder wording', async () => {
        const messaging = await mount(COIN_PAID);
        messaging.sendToken.mockRejectedValueOnce(new Error('no spendable UTXOs found for the funding address'));
        await screen.findByText(/10 DOGE available/);
        const buy = await buyButton();
        await waitFor(() => expect(buy).toBeEnabled());
        fireEvent.click(buy);
        fireEvent.change(await screen.findByLabelText(/Password/i, { selector: 'input' }), { target: { value: 'pw' } });
        const approve = screen.getByTestId('confirm-approve');
        await waitFor(() => expect(approve).toBeEnabled());
        fireEvent.click(approve);

        expect(await screen.findByText(/This address needs DOGE for the protocol fee and the network fee/)).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/no spendable UTXOs/);
    });

    it('shows the dispenser destination notice on the shared Confirm screen', async () => {
        const messaging = await mount(COIN_PAID, { destinationRows: [COIN_PAID] });
        await screen.findByText(/10 DOGE available/);
        useFakeTimeouts();
        fireEvent.click(screen.getByRole('button', { name: /^Buy \d+ Dispenses?$/ }));
        await settleDestinationLookup();

        expect(screen.getByText(/This pays dispenser #816/))
            .toBeInTheDocument();
        expect(messaging.getDispensersForAddress).toHaveBeenCalled();
        expect(screen.getByText(/you would receive 100 DOGESWAP/)).toBeInTheDocument();
    });

    it('dry-runs a token-paid buy before signing the composed bytes', async () => {
        const messaging = await mount(TOKEN_PAID);
        await screen.findByText(/250 MEMEVALID available/);
        fireEvent.click(await buyButton());

        await waitFor(() => expect(messaging.preflight).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0]).toMatchObject({
            walletId: 'w', chainId: CHAIN, to: OWNER, tick: 'MEMEVALID', amount: '5',
            from: { address: BUYER },
        });
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(screen.getByTestId('confirm-source')).toHaveTextContent(BUYER.slice(0, 6));

        fireEvent.change(screen.getByLabelText(/Password/i, { selector: 'input' }), { target: { value: 'pw' } });
        const approve = screen.getByTestId('confirm-approve');
        await waitFor(() => expect(approve).toBeEnabled());
        fireEvent.click(approve);

        await waitFor(() => expect(messaging.sendToken).toHaveBeenCalledTimes(1));
        expect(messaging.sendToken.mock.calls[0][0].prebuiltPsbt)
            .toMatchObject({ psbtHex: COMPOSED.psbt, actionString: 'SEND|1|MEMEVALID' });
    });

    it.each([
        ['coin', COIN_PAID, 'DOGE', '2'],
        ['token', TOKEN_PAID, 'MEMEVALID', '5'],
    ])('builds an unsigned %s purchase in watcher mode', async (_kind, dispenser, tick, amount) => {
        const messaging = await mount(dispenser, { walletMode: 'watcher' });
        await screen.findByText(new RegExp(`${tick} available`));
        const build = await screen.findByRole('button', { name: 'Create Unsigned Transaction' });
        await waitFor(() => expect(build).toBeEnabled());
        fireEvent.click(build);

        await waitFor(() => expect(messaging.buildSendPsbtRequest).toHaveBeenCalledTimes(1));
        expect(messaging.buildSendPsbtRequest.mock.calls[0][0]).toMatchObject({
            walletId: 'w', chainId: CHAIN, from: { address: BUYER },
            to: OWNER, tick, amount,
        });
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(messaging.sendAssetHw).not.toHaveBeenCalled();
        expect(await screen.findByText('Unsigned transaction, ready for signing'))
            .toBeInTheDocument();
        // The submitted screen's lead is not a heading, so match its text.
        expect(screen.queryByText(/Buy submitted/)).toBeNull();
    });

    it('blocks a fill count the native balance can\'t cover', async () => {
        // 10 DOGE buys 5 fills, not 6.
        await mount(COIN_PAID);
        await screen.findByText(/10 DOGE available/);
        fireEvent.change(await dispensesField(), { target: { value: '6' } });
        await waitFor(async () => expect(await buyButton()).toBeEnabled());
        expect(await screen.findByRole('alert')).toHaveTextContent(/This buy pays 12 DOGE/);
        expect(screen.queryByTestId('preflight-chip')).toBeNull();
    });

    it('shows per-fill terms and validates whole, available fills before review', async () => {
        await mount({ ...COIN_PAID, escrow_remaining: '200' });
        await screen.findByText(/10 DOGE available/);
        // The per-dispense terms are the stepper's hint; the totals box shows what one buy costs.
        expect(screen.getByText(/Each dispense gives 100 DOGESWAP for 2/)).toBeInTheDocument();
        const totals = screen.getByTestId('buy-totals');
        expect(totals).toHaveTextContent('You pay2 DOGE');
        expect(totals).toHaveTextContent('You get100 DOGESWAP');

        fireEvent.change(await dispensesField(), { target: { value: '1.5' } });
        expect(screen.getByRole('alert')).toHaveTextContent(/whole number of fills/i);
        expect(screen.getByRole('button', { name: /^Buy Dispenses$/ })).toBeEnabled();

        fireEvent.change(await dispensesField(), { target: { value: '3' } });
        expect(screen.getByRole('alert')).toHaveTextContent(/Only 2 complete fills remain/);
        expect(await buyButton()).toBeEnabled();
    });

    it.each([
        ['closed', { current_status: 'cancelled', escrow_remaining: '1000' }, 'Closed', 'This dispenser isn\'t open, so it doesn\'t sell right now.'],
        ['empty', { current_status: 'open', escrow_remaining: '0' }, 'Open', 'Nothing is left to buy from this dispenser.'],
    ])('doesn\'t offer payment controls for a %s dispenser', async (_name, state, statusText, buyNote) => {
        await mount({ ...COIN_PAID, ...state });
        // The Buy tab says why there is nothing to buy; the status is on Details.
        expect(await screen.findByText(buyNote)).toBeInTheDocument();
        expect(noBuyButton()).toBeNull();
        expect(screen.queryByText('Pay to buy')).toBeNull();
        fireEvent.click(screen.getByRole('tab', { name: /^Details$/ }));
        await screen.findByText(statusText, { selector: 'dd' });
        if (state.escrow_remaining === '0') {
            expect(screen.getByText(/no complete fills left to buy/i)).toBeInTheDocument();
        }
    });

    it('keeps the list warning on a restricted dispenser next to the Buy control', async () => {
        await mount({ ...COIN_PAID, allow_list: '1690' });
        await buyButton();
        const alerts = screen.getAllByRole('alert').map((el) => el.textContent);
        expect(alerts.filter((t) => /list #1690/.test(t))).toHaveLength(1);
        expect(alerts.join(' ')).toMatch(/not returned/);
    });

    it('offers no Buy control when the row names a coin this chain doesn\'t pay in', async () => {
        // The send flow recognises a native payment by the CHAIN's ticker, so a
        // row asking for another coin is one this wallet must not try to pay.
        await mount({ ...COIN_PAID, get_coin: 'LTC' });
        await screen.findByText(/Pay to buy/);
        expect(noBuyButton()).toBeNull();
    });

    it('offers no Buy control for a fiat-priced dispenser, and keeps the pay-here panel', async () => {
        await mount(FIAT_PRICED);
        await screen.findByText(/Pay to buy/);
        expect(noBuyButton()).toBeNull();
        expect(document.body.textContent).toMatch(/fiat-priced/);
    });
});

describe('dispenser owned by the viewer', () => {
    // The owner's action list starts at Refill: there is no Buy row to open.
    it('shows no Buy control and no pay-here panel on a coin-paid dispenser', async () => {
        await mount(COIN_PAID, { addresses: [buyerAddress, ownerAddress] });
        await screen.findByRole('button', { name: /^Refill(?! Dispenser$)/ });
        expect(screen.queryByTestId('dispenser-buy-row')).toBeNull();
        expect(noBuyButton()).toBeNull();
        expect(screen.queryByText(/Pay to buy/)).toBeNull();
    });

    it('shows no Buy control on a token-paid dispenser', async () => {
        await mount(TOKEN_PAID, { addresses: [buyerAddress, ownerAddress] });
        await screen.findByRole('button', { name: /^Refill(?! Dispenser$)/ });
        expect(screen.queryByTestId('dispenser-buy-row')).toBeNull();
        expect(noBuyButton()).toBeNull();
    });
});

// The Buy lane's failure branches, pinned at the route: the shared Confirm
// hook is tested on its own, but only these prove beginBuy is wired through it.
describe('Buy through the shared Confirm screen: failure paths', () => {
    // Token-paid only: a coin-paid buy is a bare native payment, which carries
    // no XChain action and so skips the dry run (useConfirmAction.js).
    it('blocks a token-paid buy the dry run says the network would refuse', async () => {
        const messaging = await mount(TOKEN_PAID, { preflight: REFUSED });
        await screen.findByText(/250 MEMEVALID available/);
        const buy = await buyButton();
        await waitFor(() => expect(buy).toBeEnabled());
        fireEvent.click(buy);

        await waitFor(() => expect(messaging.preflight).toHaveBeenCalledTimes(1));
        fireEvent.change(await screen.findByLabelText(/Password/i, { selector: 'input' }), { target: { value: 'pw' } });
        const status = await screen.findByTestId('confirm-status');
        const bullets = [...status.querySelectorAll('[data-notice-list] > li')];
        expect(bullets.map((bullet) => bullet.textContent)).toEqual([
            'The checks found a problem with this action.',
        ]);
        expect(status).not.toHaveTextContent('The network would refuse this action.');
        expect(status).not.toHaveTextContent("Approve won't send this while it fails.");
        // G130: Approve stays enabled; the tap is answered with the failing check.
        const approve = screen.getByTestId('confirm-approve');
        expect(approve).toBeEnabled();
        fireEvent.click(approve);
        expect(await screen.findByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'fails');
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(messaging.sendAssetHw).not.toHaveBeenCalled();
        expect(screen.queryByText(/Buy submitted/)).toBeNull();
    });

    it('returns quietly to the form when the buyer rejects at Confirm', async () => {
        const messaging = await mount(TOKEN_PAID);
        await screen.findByText(/250 MEMEVALID available/);
        fireEvent.click(await buyButton());
        await waitFor(() => expect(messaging.preflight).toHaveBeenCalledTimes(1));
        fireEvent.click(await screen.findByTestId('confirm-reject'));

        const buy = await buyButton();
        await waitFor(() => expect(buy).toBeEnabled());
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        expect(document.body.textContent).not.toMatch(/Buy failed/);
        expect(messaging.sendToken).not.toHaveBeenCalled();
        expect(messaging.sendAssetHw).not.toHaveBeenCalled();
    });
});
