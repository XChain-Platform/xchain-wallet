// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A cross-chain swap names two chains in one action: it is composed, signed and
// broadcast on the GIVE chain, and the other chain appears only as a coin name
// and a receiving address.
//
// THE PAIR IS CHOSEN BY ASKING THE VENUE. The give chain is the one this run
// drives (XC_REGTEST_COIN). The get chain is the first other regtest chain whose
// explorer knows the get token (`pickCounterparty`); without one the tests skip
// with the venue's own answer. Nothing here mines or drives the get chain.
//
// THREE TESTS, because they need different things:
//   1. The form and the review. Needs only a second chain that knows the get
//      token. The review is closed again, so no swap is sent.
//   2. The review names the network of the bought token. Marked `fixme`: the
//      wallet does not show it yet.
//   3. Signing, the chain's record and the escrow. The chain accepts a
//      cross-chain swap only when it holds a record of the get token signed by
//      validators. A venue without that record answers
//      "invalid: GET_TICK (no pinned remote token)". The test asks for a dry run
//      before it signs and skips on exactly that answer; any other refusal
//      fails it. A refused swap is never sent, because it would only leave an
//      invalid action on the chain.
//
// WHAT WOULD BE FALSE IF THESE PASSED WITHOUT CHECKING. The screen is never its
// own witness:
//   - "Cross-chain swap broadcast" plus a txid is the wallet reporting on
//     itself. The action is read back from the give chain's explorer and must
//     be a valid SWAP.
//   - The recorded get coin must be the other chain's. That field is what tells
//     this swap from a same-chain one.
//   - The receiving address must have the get chain's shape and must not be the
//     give chain's own address. A form that filled in the wrong one would tell
//     the counterparty to pay on the wrong network.
//
// RUN IT ON ANOTHER GIVE CHAIN (Bitcoin is the default):
//   cd test/e2e && XC_REGTEST_COIN=RLTC npx playwright test \
//       --config=playwright.regtest.config.js tests/dex/cross-chain-swap.regtest.spec.js

import { createWallet, expect, openFromSection, openPaletteCommand, test } from '../../fixtures/wallet.js';
import { selectNamedToken } from '../../fixtures/crossChain.js';
import {
    approveConfirm,
    expectConfirmModal,
    explorerJson,
    fundAddress,
    mintXchain,
    readReceiveAddress,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_ID,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    selectVenueChain,
    switchToRegtest,
    tokenBalance,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    warmPreflight,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
const GIVE_TICK = 'XCHAIN';
const GET_TICK = 'XCHAIN';
/** Pays the network fees of the mint and of the swap. */
const FUNDING = 1;
const MINT = 500;
const GIVE_AMOUNT = '10';
const GET_AMOUNT = '5';

/** The dry run's answer when the venue holds no signed record of the get token. */
const NO_PINNED_TOKEN = 'invalid: GET_TICK (no pinned remote token)';

/**
 * The regtest chains, with the coin ticker the protocol uses for each.
 *
 * `COUNTERPARTIES` lists, for each give chain, the other chains in order of
 * preference; `pickCounterparty` takes the first one the venue can use.
 *
 * `addressRe` is the chain's address shape and must not also match the give
 * chain's, which is why Litecoin is bech32-only here: its legacy `[mn2]`
 * prefixes are the same as Bitcoin's and Dogecoin's.
 */
const CHAINS = {
    RBTC: { explorerCoin: 'RBTC', chainId: 'bitcoin-regtest', chainLabel: 'Bitcoin', coin: 'BTC', addressRe: /^bcrt1/ },
    RLTC: { explorerCoin: 'RLTC', chainId: 'litecoin-regtest', chainLabel: 'Litecoin', coin: 'LTC', addressRe: /^rltc1/ },
    RDOGE: { explorerCoin: 'RDOGE', chainId: 'dogecoin-regtest', chainLabel: 'Dogecoin', coin: 'DOGE', addressRe: /^[mn2]/ },
};
const COUNTERPARTIES = {
    RBTC: [CHAINS.RLTC, CHAINS.RDOGE],
    RLTC: [CHAINS.RDOGE, CHAINS.RBTC],
    RDOGE: [CHAINS.RLTC, CHAINS.RBTC],
};

/**
 * Asks the venue which other chain can carry the GET half, before any UI.
 *
 * The get token is found by a search on the get chain's own explorer, so a
 * chain without that token would fail several screens in and read like a wallet
 * defect. Returns the first usable chain, or the venue's answer for every
 * candidate so the skip says why.
 */
async function pickCounterparty() {
    const refusals = [];
    for (const chain of COUNTERPARTIES[REGTEST_COIN] || []) {
        try {
            const body = await explorerJson(`token/${GET_TICK}`, { coin: chain.explorerCoin });
            if (String(body?.info?.tick || '').toUpperCase() === GET_TICK) return { chain, gap: null };
            refusals.push(`${chain.explorerCoin} answered with no ${GET_TICK} token record`);
        } catch (err) {
            refusals.push(`${chain.explorerCoin}: ${String(err?.message || err).split('\n')[0]}`);
        }
    }
    if (refusals.length === 0) refusals.push(`no counterparty chain is listed for ${REGTEST_COIN}`);
    return { chain: null, gap: refusals.join('; ') };
}

/** The get chain, or a skip that carries the venue's own answer. */
async function requireCounterparty() {
    const { chain, gap } = await pickCounterparty();
    test.skip(!chain, `this venue has no second chain that can carry the get half of a ${GET_TICK} `
        + `swap from ${REGTEST_COIN}: ${gap}`);
    return chain;
}

/**
 * Funds a new wallet, mints the give token and fills in the offer. Returns the
 * offerer's address and the receiving address the form shows.
 */
async function composeOffer(page, GET) {
    let source;
    let receiveAt;

    await test.step('give the wallet a token balance on the give chain', async () => {
        await createWallet(page, { password: PASSWORD, name: 'Swap Offerer' });
        await switchToRegtest(page, PASSWORD);

        source = await readReceiveAddress(page);
        expect(source, `Receive handed back an address that is not shaped for ${REGTEST_CHAIN_LABEL}`)
            .toMatch(REGTEST_ADDRESS_RE);

        // The wallet re-reads its balances when it loads, so it is reloaded
        // after each funding step. A mint from a wallet that has not seen the
        // funding fails at the review with nothing on screen to say why.
        await fundAddress(source, FUNDING);
        await page.reload();
        await unlockAfterReload(page, PASSWORD);

        await mintXchain(page, MINT);
        await waitForTokenBalance(source, GIVE_TICK, MINT);
        await page.reload();
        await unlockAfterReload(page, PASSWORD);
    });

    await test.step('compose the offer: give on this chain, get on the counterparty chain', async () => {
        await openPaletteCommand(page, 'Cross-chain swap');
        const main = page.getByRole('main');
        await openFromSection(main);
        await expect(main.getByRole('button', { name: /^Network:/ }),
            'the palette did not land on the cross-chain swap form')
            .toBeVisible({ timeout: 30_000 });

        // The From section's Network is the give chain. The form has no get
        // network field: the get chain follows the get token, so that token is
        // picked on its named chain.
        await selectVenueChain(main, 'Network');
        await selectNamedToken(page, 'Give token', {
            chainId: REGTEST_CHAIN_ID, chainLabel: REGTEST_CHAIN_LABEL, tick: GIVE_TICK,
        });
        await selectNamedToken(page, 'Get token', {
            chainId: GET.chainId, chainLabel: GET.chainLabel, tick: GET_TICK,
        });

        await fieldByLabel(main, 'Give amount').fill(GIVE_AMOUNT);
        await fieldByLabel(main, 'Get amount').fill(GET_AMOUNT);
    });

    await test.step('the receiving address is on the GET chain, not this one', async () => {
        const main = page.getByRole('main');
        await expect(main.getByRole('radio', { name: 'Quick', exact: true }),
            'the form did not open in its default Quick style')
            .toBeChecked();
        // Quick shows the address as text beside its address-book button;
        // only the Full style has an input. The row carries the whole
        // address as its title, and no title while it holds none.
        const row = main.getByRole('region', { name: 'You get', exact: true })
            .getByRole('button', { name: 'Choose receiving address', exact: true })
            .locator('xpath=..');
        await expect(row, 'the address on the "You get" card is not labelled as the receiving one')
            .toContainText('Receive at');
        const shown = row.locator('[title]');
        await expect(shown, 'the form never auto-filled a receiving address on the get chain; '
            + 'a wallet derives an address on every chain of the network it switches to, so an '
            + 'empty row here means that derivation did not happen')
            .toHaveAttribute('title', /\S/, { timeout: 30_000 });
        receiveAt = await shown.getAttribute('title');
        await expect(shown, 'the address on screen is not the whole receiving address')
            .toHaveText(receiveAt);

        // A form that filled in the give chain's address would compose a swap
        // that looks right on every screen and pays on the wrong network, so
        // both directions are asserted.
        expect(receiveAt, `"Receive at" is not shaped for ${GET.chainLabel}`)
            .toMatch(GET.addressRe);
        expect(receiveAt, `"Receive at" holds the GIVE chain's own address (${receiveAt}), so the `
            + 'counterparty would be told to pay on the wrong chain')
            .not.toBe(source);
    });

    return { source, receiveAt };
}

/** Opens the review of the composed offer and returns it. */
async function openReview(page) {
    await page.getByRole('main').getByRole('button', { name: 'Create Cross-Chain Swap', exact: true }).click();
    return expectConfirmModal(page, 'the cross-chain SWAP');
}

/** The review states the trade, the give network and the whole receiving address. */
async function expectReviewedOffer(page, receiveAt) {
    // The review reads a swap as the order it is, from the side it buys
    // (confirmStandard.sentence.buy: "Buy {get} for {give}").
    await expect(page.getByTestId('confirm-sentence'))
        .toHaveText(`Buy ${GET_AMOUNT} ${GET_TICK} for ${GIVE_AMOUNT} ${GIVE_TICK}`);
    await expect(page.getByTestId('confirm-network'), 'the review does not name the give network')
        .toHaveText(REGTEST_CHAIN_LABEL);
    await expect(page.getByTestId('confirm-facts').getByRole('definition').filter({ hasText: receiveAt }),
        'the review does not show the receiving address the form showed')
        .toHaveText(receiveAt);
}

/** The venue's dry run of the composed offer, asked again while it is busy. */
async function dryRunOffer({ source, receiveAt }, GET) {
    const params = ['0', CHAINS[REGTEST_COIN].coin, GIVE_TICK, GIVE_AMOUNT, '',
        GET.coin, GET_TICK, GET_AMOUNT, '', receiveAt].join('|');
    for (let tries = 1; ; tries += 1) {
        const answer = await warmPreflight({ action: 'SWAP', params, source });
        if (!answer?.retryable || tries >= 10) return answer;
        await new Promise((r) => setTimeout(r, 3_000));
    }
}

/** What the review's own check says once it has finished. */
async function readReviewCheck(page) {
    await expect(page.getByTestId('confirm-checking'), 'the review never finished its check')
        .toHaveCount(0, { timeout: 60_000 });
    const status = page.getByTestId('confirm-status');
    if (await status.count() === 0) return { state: 'none', text: '', overrides: 0 };
    return {
        state: await status.getAttribute('data-state'),
        text: await status.innerText(),
        // One "Sign anyway" box for each error the user may override.
        overrides: await status.getByTestId(/^ack-/).count(),
    };
}

/**
 * Decides whether the offer may be signed: 'sign' when the dry run accepts it,
 * 'skip' when the venue holds no signed record of the get token. Everything
 * else throws, and so does a review that contradicts the dry run.
 */
function offerVerdict(answer, review) {
    const said = `dry run: ${JSON.stringify(answer)}; review: ${JSON.stringify(review)}`;
    if (answer?.valid === true) {
        if (review.state === 'fail') {
            throw new Error(`the review shows an error on an offer the chain accepts; ${said}`);
        }
        return 'sign';
    }
    if (answer?.valid !== false || answer.status !== NO_PINNED_TOKEN) {
        throw new Error(`the chain did not accept the offer, and not for want of a signed token record; ${said}`);
    }
    if (review.state === 'fail') {
        if (review.overrides !== 1 || !review.text.includes(NO_PINNED_TOKEN.replace('invalid: ', ''))) {
            throw new Error(`the review shows another error than the dry run; ${said}`);
        }
    } else if (review.state !== 'notChecked' && review.state !== 'warn') {
        throw new Error(`the review shows no error on an offer the chain refuses; ${said}`);
    }
    return 'skip';
}

/**
 * Reads one swap field from an action detail, across both nestings.
 *
 * The explorer puts per-action fields under `details` on some routes and at the
 * top level on others. A field missing from both throws and names the keys that
 * are there, so a wrong read is not taken for the chain's verdict.
 */
function swapField(detail, field) {
    const flat = detail?.[field];
    const nested = detail?.details?.[field];
    const value = flat != null ? flat : nested;
    if (value == null) {
        throw new Error(
            `the action detail carries no "${field}" at either nesting. Top-level keys: `
            + `[${Object.keys(detail || {}).join(', ')}]; details keys: `
            + `[${Object.keys(detail?.details || {}).join(', ')}]. This is a reader problem, `
            + 'not a verdict about what the chain recorded');
    }
    return value;
}

test.describe(`cross-chain SWAP from ${REGTEST_CHAIN_LABEL}`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(1_800_000);

    test('the review of an offer states the trade, the give network and the whole receiving address', async ({ page }) => {
        const GET = await requireCounterparty();
        const { receiveAt } = await composeOffer(page, GET);

        await test.step('review the offer', async () => {
            await openReview(page);
            await expectReviewedOffer(page, receiveAt);
        });

        // The review's own check is left alone here: a venue may refuse the
        // offer, and what the review states about it must hold either way.
        await test.step('close the review without approving', async () => {
            await page.getByTestId('confirm-reject').click();
            await expect(page.getByTestId('confirm-modal'), 'the review stayed open').toHaveCount(0);
            const main = page.getByRole('main');
            await expect(main.getByRole('button', { name: 'Create Cross-Chain Swap', exact: true }),
                'closing the review did not lead back to the form')
                .toBeVisible();
            await expect(main).not.toContainText('Cross-chain swap broadcast');
        });
    });

    // Missing in the wallet: the review has one network row, the give chain's,
    // and draws the bought token's icon with the give chain as well (`mark` in
    // packages/core/src/shared/components/ConfirmActionModal.jsx). Nothing on it
    // names the get network. Make this a plain `test` once the review does.
    test.fixme('the review of an offer names the network of the bought token', async ({ page }) => {
        const GET = await requireCounterparty();
        await composeOffer(page, GET);
        const review = await openReview(page);
        await expect(review.getByText(GET.chainLabel)
            .or(review.getByRole('img', { name: new RegExp(GET.chainLabel) })).first(),
        'the review does not name the get network')
            .toBeVisible();
    });

    test('an offer composed on the give chain records the counterparty chain and settles nothing yet', async ({ page }) => {
        const GET = await requireCounterparty();
        const { source, receiveAt } = await composeOffer(page, GET);

        // Asked before the review opens, so the wallet's own dry run finds the
        // answer ready.
        const answer = await dryRunOffer({ source, receiveAt }, GET);
        let review;

        await test.step('review the offer', async () => {
            await openReview(page);
            await expectReviewedOffer(page, receiveAt);
            review = await readReviewCheck(page);
        });

        test.skip(offerVerdict(answer, review) === 'skip', `${answer?.status}: this venue holds no signed `
            + `record of ${GET_TICK} on ${GET.chainLabel}, so the swap was not sent`);

        await test.step('sign the offer', async () => {
            // The password field is absent when the wallet can already sign, so
            // it is filled only when it is there.
            const password = fieldByLabel(page.getByRole('main'), 'Password');
            if (await password.count() > 0 && await password.isVisible()) {
                await password.fill(PASSWORD);
            }
            await approveConfirm(page);
        });

        let txid;

        await test.step('the wallet reports a give-network broadcast', async () => {
            const main = page.getByRole('main');
            await expect(main, 'no broadcast screen ever appeared after signing')
                .toContainText('Cross-chain swap broadcast', { timeout: 180_000 });
            await expect(main).toContainText(/[0-9a-f]{64}/, { timeout: 60_000 });
            txid = (await main.innerText()).match(/[0-9a-f]{64}/)?.[0];
            expect(txid, 'the broadcast screen showed no transaction id').toBeTruthy();

            // The offer is open, not settled: the wallet must not claim that
            // the counterparty leg has happened.
            await expect(main).toContainText(new RegExp(`settles atomically when a counterparty fills it on\\s+the get network`));
        });

        await test.step('the GIVE chain records a valid SWAP carrying the counterparty coin', async () => {
            // `waitForValidAction` asserts the status itself, so a swap the
            // chain refused fails here with the chain's own verdict.
            const detail = await waitForValidAction(txid);

            expect(String(detail.action),
                'the give chain recorded something other than a SWAP for this transaction')
                .toBe('SWAP');

            expect(String(swapField(detail, 'give_coin')),
                'the recorded give coin is not this venue\'s').toBe(
                REGTEST_COIN.replace(/^R/, ''));
            expect(String(swapField(detail, 'get_coin')),
                'the recorded get coin is not the counterparty chain\'s, so this swap is not '
                + 'cross-chain on the record no matter what the form showed')
                .toBe(GET.coin);
            expect(String(swapField(detail, 'give_tick')).toUpperCase()).toBe(GIVE_TICK);
            expect(String(swapField(detail, 'get_tick')).toUpperCase()).toBe(GET_TICK);

            // Independent of the screen: the address the counterparty is told
            // to pay must be the one the form auto-filled, on the get chain.
            const recorded = String(swapField(detail, 'get_address'));
            expect(recorded, 'the chain recorded a different receiving address than the one on screen')
                .toBe(receiveAt);
        });

        await test.step('the give side is escrowed, and only the give side', async () => {
            // A cross-chain swap escrows the give side when it is recorded and
            // settles from that escrow once it is matched. An offer that left
            // the balance spendable could be spent twice.
            //
            // Polled, not read once: the debit can become visible a moment
            // after the action. `waitForTokenBalance` does not fit, because it
            // waits for a minimum and this balance goes down.
            const escrowed = MINT - Number(GIVE_AMOUNT);
            const deadline = Date.now() + 120_000;
            let held = null;
            while (Date.now() < deadline) {
                held = await tokenBalance(source, GIVE_TICK);
                if (Number(held) === escrowed) break;
                await new Promise((r) => setTimeout(r, 3_000));
            }
            expect(Number(held),
                `composing the offer should have escrowed exactly ${GIVE_AMOUNT} ${GIVE_TICK} of the `
                + `offerer's ${MINT}; a different number means the swap escrowed the wrong side, `
                + 'the wrong amount, or nothing at all')
                .toBe(escrowed);
        });
    });
});
