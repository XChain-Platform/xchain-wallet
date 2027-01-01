// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Campaign coverage map, "Coverage: SWEEP": the first spec on a lane that had
// no directory at all. SWEEP is the wallet's single most destructive action -
// it moves EVERY token balance and ownership an address holds to one
// destination in one signature, and by flag force-closes that address's open
// orders, swaps and dispensers so their escrow follows - and until this file
// nothing drove it against a chain.
//
// WHY THIS SLICE, and not the other four residuals on the row. Everything here
// is constructible on the Litecoin venue in one wallet, and each leg answers a
// question the others cannot:
//
//   THE WIZARD, END TO END. SweepForm is not a form with a submit button: it is
//   a preview (a host `sweep.preview` fan-out across five explorer endpoints), a
//   per-category selection, a typed-word gate on the confirm screen, and a
//   terminal screen. A rendering test can reach none of that, because the
//   preview counts come from the chain and the typed gate sits on the composed
//   PSBT's confirm surface.
//
//   THE "Sweep broadcast" SCREEN. The campaign row records ONE unreproduced
//   observation: a sweep that succeeded and never showed this screen. That is
//   the worst failure this action has - the user is left believing nothing
//   happened after signing away everything the address held - so the heading is
//   asserted as its own claim, with the txid read off it, and a chain read
//   afterwards that would catch the inverse (a screen with no sweep behind it).
//
//   THE FORCE-CLOSE AT THE SOURCE. A dispenser is the cheapest state-bearing
//   object to construct (see tests/dispensers/ for the same create flow), and
//   its close is the one whose consequence is DEFERRED, which makes it the one
//   most worth pinning: the wallet says "dispensers close after the standard
//   1-hour window", and the chain must actually have marked the dispenser
//   `cancelling` with the sweep's SOURCE as canceller. Whether the escrow then
//   reaches the destination is a separate, unreachable claim - see the fixme at
//   the bottom, which pins no defect.
//
// WHAT WOULD BE FALSE IF THIS PASSED VACUOUSLY. Every screen figure here has an
// independent reader:
//   - "Sweep broadcast" plus a txid is the WALLET reporting on itself. The
//     action detail is read back from the explorer and must be a valid SWEEP
//     whose source, destination and five category flags are exactly what the
//     form was driven with - so a sweep that silently dropped the dispenser
//     checkbox, or sent to a different address, fails here and not on screen.
//   - The money is read from `/api/balances/`, never from the wallet: the
//     source must be drained to ZERO and the destination credited. A sweep that
//     broadcast a well-formed action the handler rejected would show the same
//     success screen and fail on these two reads.
//   - The dispenser's own action detail must say `cancelling`, cancelled by the
//     swept address.
//
// THE DESTINATION IS DELIBERATELY NOT OURS. It is a throwaway address nothing
// holds the key to, which is both the honest shape for an e2e destination and
// the loud path through the form: SweepForm warns "Not your address" only when
// the destination is valid and NOT one of the wallet's own, and that warning is
// the last thing standing between a user and handing an address's entire
// contents to a stranger. It is asserted on the way past.
//
// RUN IT ON BITCOIN OR DOGECOIN (a Dogecoin run also tunnels the Bitcoin rail's
// encoder 3023 and miner 3025, since its XCHAIN arrives over the bridge):
//   cd test/e2e && XC_REGTEST_COIN=RBTC npx playwright test \
//       --config=playwright.regtest.config.js tests/sweep/force-close-and-broadcast.regtest.spec.js

import { createWallet, expect, openPaletteCommand, test } from '../../fixtures/wallet.js';
import {
    expectConfirmModal as sharedConfirmModal,
    EXPLORER_URL,
    fundAddress,
    nudgeChain,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    REGTEST_DESTINATION,
    seedPrices,
    selectVenueChain,
    switchToRegtest,
    tokenBalance,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    selectDispenserOnSource,
    selectPickerAsset,
    openFromAddress,
    approveConfirm,
    expectApproveRefused,
    FROM_ADDRESS_LABEL,
} from '../../fixtures/regtest.js';
import { fundXchain } from '../../fixtures/gasToken.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
/**
 * Fee-bearing broadcasts ride on this address: the mint (on Bitcoin only, since
 * off Bitcoin the tokens arrive over the bridge), the dispenser and the sweep.
 */
const FUNDING = REGTEST_COIN === 'RBTC' ? 0.01 : 2;
const TICK = 'XCHAIN';
const MINT = 1000;
/** Escrowed into the dispenser, so the sweep has an offer to force-close. */
const ESCROW = 100;
const GIVE_PER_FILL = 25;
/** What a buyer would pay for one fill. Never exercised here. */
const TRIGGER = '0.001';

/**
 * The throwaway destination that nothing holds the key to, on whichever chain
 * this run drives.
 *
 * A LOCAL PER-CHAIN MAP STOOD HERE AND HAD NO DOGECOIN ROW, which
 * is what stopped the first Dogecoin drive of this spec dead in its first step.
 * It predated the fixture going per-chain: `REGTEST_DESTINATION` is now the
 * same witness program re-encoded for each venue (Dogecoin gets the P2PKH form,
 * having no segwit), with an import-time self-check that a venue's destination
 * matches that venue's own address shape. The local map's own Bitcoin row was
 * already just forwarding to it.
 *
 * So the map was a copy of something the fixture already knew, and like every
 * other local copy this campaign has found, it was a copy that had stopped
 * being updated. A cross-HRP address is refused by the form's destination field
 * long before any of this spec's subject matter is reached, which is why an
 * unlisted chain failed loudly rather than mysteriously - the one good thing
 * about it, and the fixture's self-check does that job now.
 */
const DESTINATION = REGTEST_DESTINATION;

async function explorerJson(path) {
    const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/${path}`, {
        signal: AbortSignal.timeout(15_000),
    });
    return res.json();
}

/** Waits for the confirm surface itself, WITHOUT requiring Approve to be live. */
/**
 * The shared reader, plus this lane's own checks.
 *
 * A narrower wait races the modal against the stale-price alert and nothing
 * else, so every OTHER refusal the screen carried read as the modal simply
 * not being there - which is how the shared explorer's 429 was reported as a
 * locator timeout for four runs. `expectConfirmModal` reads every alert on
 * the screen instead. The price check stays because it names one venue state
 * early and by itself.
 */
async function expectConfirmModal(page) {
    const modal = await sharedConfirmModal(page, 'this action', 60_000);
    expect(await page.getByText(/fee price is temporarily unavailable/).count(),
        'the venue could not price this action: the price sentinel has gone stale mid-run. '
        + 'Venue state, not a wallet defect - re-seed (campaign §3.2) and re-run')
        .toBe(0);
    return modal;
}

async function approveAndGetTxid(page) {
    await approveConfirm(page);
    const main = page.getByRole('main');
    await expect(main, 'no transaction id ever appeared after Approve')
        .toContainText(/[0-9a-f]{64}/, { timeout: 180_000 });
    return (await main.innerText()).match(/[0-9a-f]{64}/)?.[0];
}

/**
 * Polls an address's balance of `tick` until `predicate` accepts it.
 *
 * `waitForTokenBalance` answers "did it reach at least N", which cannot express
 * the assertion that matters after a sweep: the source must reach ZERO. Mines
 * through `nudgeChain`, never a bare `generate_blocks`, so a decoder that is
 * already behind is not pushed further behind while this waits.
 */
async function waitForBalance(address, tick, predicate, what, timeoutMs = 1_200_000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        last = await tokenBalance(address, tick).catch(() => last);
        if (last != null && predicate(last)) return last;
        await nudgeChain();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`${what} (${address} holds ${last} ${tick} after `
        + `${Math.round(timeoutMs / 1000)}s)`);
}

/**
 * The dispenser's live status as the CHAIN reports it.
 *
 * Screen fact, from the explorer's action-detail layer: a DISPENSER's current
 * status is `state.status` (the newest `dispenser_statuses` row), NOT the
 * top-level `status`, which is the CREATE's own verdict and stays `valid`
 * forever. A spec reading the top-level field would never see a close.
 */
async function waitForDispenserStatus(index, expected, timeoutMs = 1_200_000) {
    const deadline = Date.now() + timeoutMs;
    let row = null;
    while (Date.now() < deadline) {
        row = await explorerJson(`action/${index}`).catch(() => row);
        if (String(row?.state?.status || '') === expected) return row;
        await nudgeChain();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`dispenser #${index} never reached status "${expected}" `
        + `(last="${row?.state?.status}")`);
}

test.describe(`sweep force-close and broadcast on ${REGTEST_CHAIN_LABEL}`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(4_800_000);

    // FIXME'd 2026-08-27 ON A PRODUCT DEFECT, NOT ON ANYTHING ABOUT SWEEPING,
    // and it is a tracked defect rather than an anonymous red.
    //
    // Driven centrally on Litecoin, this reached further than any SWEEP spec
    // has: the form composed with a real source and destination on the venue
    // chain, the preview counted the token balance and named the dispenser and
    // its escrow, and the third-party-destination warning fired. Then the
    // wallet refused to submit, correctly:
    //
    //   "This action's protocol fee (0.00000600 LTC) is too small to send as a
    //    LTC payment, and LTC is the only way to pay a protocol fee on this
    //    chain, so it cannot be submitted here."
    //
    // THE FIRST READING OF THIS WAS WRONG, AND CORRECTING IT HERE MATTERS,
    // because it sent the next session to retune a fixture constant. It blamed
    // the venue's LTC/USD 30.00 seed and concluded "every cheaper action prices
    // under dust". Measured at the source, both halves are false.
    //
    // SWEEP and CALLBACK are the only two actions still on the LEGACY per-DB-hit
    // fee (`getTransactionFee`, a flat 1000 sats of XCHAIN per hit, with no
    // UNIFIED_FEES branch); DIVIDEND and AIRDROP take the gas schedule and price
    // far above dust, as does every gas-scheduled action the suite drives. The
    // quoted 600 sats back-solves to exactly 9 DB hits. A chain's payable
    // minimum is its dust floor times the coin price, so on Litecoin a SWEEP
    // needs roughly 273 DB hits at a realistic $100 LTC before it can be
    // submitted AT ALL, and Litecoin has no XCHAIN lane to fall back to.
    //
    // So this reproduces on MAINNET Litecoin, and no venue price fixes it: the
    // band that lifts a 9-hit sweep over dust also costs ISSUE its headroom
    // against `fundAddress`'s one-coin default. Un-fixme when the sweep lands a
    // fee that stays above the target chain's dust floor; nothing here needs
    // rewriting first.
    //
    // THE FEE WALL IS PER-CHAIN, NOT UNIVERSAL, AND THE ARITHMETIC SAYS
    // WHICH CHAINS IT BITES. Measured 2026-08-28: the legacy fee is a flat 1000
    // XCHAIN-sats per DB hit regardless of chain, while a chain's payable
    // minimum is its own dust floor. So the SAME nine-hit sweep prices
    //
    //   LTC   600 sats against a  5,460 floor   (9x short, blocked)
    //   DOGE  180,000 sats against a 100,000 floor   (1.8x over, DRIVABLE)
    //
    // from `dustThreshold` in xchain-indexer/src/coins/{LTC,DOGE}.js and the
    // seeded prices in priceSeed.js (LTC/USD 30.00, DOGE/USD 0.10). Bitcoin is
    // the only chain with an XCHAIN fee lane, so it never meets this wall and
    // can run the flow without a native fee output.
    //
    // The gate is therefore only Litecoin, where the mandatory native fee is
    // below the chain's dust floor and cannot be represented as an output.
    // Bitcoin pays this legacy fee from XCHAIN instead, and Dogecoin's native
    // quote clears its dust floor, so both can drive the same sweep flow.
    const feeClearsDust = REGTEST_COIN !== 'RLTC';
    const sweepTest = feeClearsDust ? test : test.fixme;
    sweepTest('a sweep drains the address, credits the destination, and force-closes its dispenser', async ({ page }) => {
        expect(DESTINATION,
            `no throwaway destination is pinned for ${REGTEST_COIN}; add one derived on this `
            + 'chain\'s regtest params rather than reusing another chain\'s (the form refuses it)')
            .toBeTruthy();
        expect(DESTINATION, 'the pinned destination is not an address this chain can pay')
            .toMatch(REGTEST_ADDRESS_RE);

        let source;
        let dispenserIndex;
        // How much of the dispenser's ESCROW this venue has already taken OUT
        // of the source's reported balance: 0 or ESCROW, measured below.
        let escrowNetted;

        await test.step('fund an address, give it a token balance and an open dispenser', async () => {
            await createWallet(page, { password: PASSWORD, name: 'Sweep Owner' });
            await switchToRegtest(page, PASSWORD);

            // The dispenser form READS the wallet's own venue-chain
            // address, the same way the dispenser specs do: addresses derive
            // from a random seed, so the spec cannot know it in advance.
            await openPaletteCommand(page, 'Create dispenser');
            let main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Give amount per fill')).toBeVisible({ timeout: 30_000 });
            await selectVenueChain(main);
            source = await main.getByRole('textbox', { name: FROM_ADDRESS_LABEL }).inputValue();
            expect(source, `the form has no ${REGTEST_CHAIN_LABEL} address to sign with`)
                .toMatch(REGTEST_ADDRESS_RE);
            expect(source, 'the throwaway destination collides with the wallet\'s own address')
                .not.toBe(DESTINATION);

            await fundAddress(source, FUNDING);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);
            // Off Bitcoin the bridged XCHAIN is mint-locked, so the balance is
            // minted on Bitcoin regtest and locked across to this source.
            await fundXchain(page, { address: source, amount: MINT, password: PASSWORD });
            await waitForTokenBalance(source, TICK, MINT, 1_200_000);
            await seedPrices();

            await openPaletteCommand(page, 'Create dispenser');
            main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Give amount per fill')).toBeVisible({ timeout: 30_000 });
            await selectVenueChain(main);
            // The dispenser opens on the Source, so the sweep of that address has a
            // dispenser to force-close.
            await selectDispenserOnSource(page);

            await main.getByRole('button', { name: /^Token/ }).click();
            await selectPickerAsset(page, TICK);
            await fieldByLabel(main, 'Give amount per fill').fill(String(GIVE_PER_FILL));
            await fieldByLabel(main, 'Amount for sale').fill(String(ESCROW));
            await fieldByLabel(main, /^Trigger price/).fill(TRIGGER);

            await main.getByRole('button', { name: 'Create Dispenser', exact: true }).click();
            await expectConfirmModal(page);
            const created = await waitForValidAction(await approveAndGetTxid(page));
            dispenserIndex = String(created.action_index);
            // Polled, not read once: the create's own `dispenser_statuses` row
            // ('open', indexer actions/dispenser.js) is what the sweep's
            // force-close later supersedes, and the whole force-close leg of
            // this spec is meaningless if the dispenser was never open.
            await waitForDispenserStatus(dispenserIndex, 'open');
            // Does `balances` report what the address HOLDS (escrow included)
            // or what it can SPEND (escrow already out)? Measured, because the
            // two venues this spec has run on answered differently: on
            // 2026-08-28 the source still read the whole MINT with the
            // dispenser open, and on 2026-09-01 (indexer image of 08-31) it
            // read MINT - ESCROW, with the holders list carrying 900 against a
            // supply of 1000 and the 100 sitting in the dispenser. Either is a
            // consistent ledger; assuming one of them is how this step failed
            // on the other. Anything but those two means money moved that this
            // spec did not move.
            const held = await tokenBalance(source, TICK);
            escrowNetted = MINT - held;
            expect([0, ESCROW],
                `the source holds ${held} ${TICK} with its dispenser open, which is neither the `
                + `whole MINT (${MINT}) nor MINT less the ESCROW (${MINT - ESCROW}); something other `
                + 'than the dispenser escrow moved tokens before the sweep')
                .toContain(escrowNetted);
        });

        let before;
        let destBefore;
        /** The XCHAIN protocol fee the sweep's confirm screen quoted, 0 when it quoted none. */
        let sweepFeeXchain = 0;

        await test.step('drive the sweep wizard, with the dispenser force-close selected', async () => {
            await openPaletteCommand(page, 'Sweep address');
            const main = page.getByRole('main');
            // Screen facts (SweepForm.jsx + ui/PageHeader.jsx + ui/Screen.jsx):
            //   - The page title ("Sweep address" free-entry, "Sweep to new
            //     wallet" in the MigrateToBip39 lane) is a PageHeader <span>
            //     inside <header>, NOT a heading and NOT inside <main>. Landing
            //     is therefore asserted on the form itself, named "Sweep
            //     address", which is unique to this screen. Asking for a heading here costs the
            //     whole action timeout and reports nothing useful.
            //   - The chain picker is a NetworkField, visible label "Network".
            //   - The source is a READ-ONLY AddressField labelled "From address" (in the From section) whose
            //     trailing icon ("Choose source address") opens the own-address
            //     picker; that picker's rows are labelled "View address <addr>".
            await expect(main.getByRole('form', { name: 'Sweep address' }),
                'the palette did not land on the sweep form').toBeVisible({ timeout: 30_000 });
            await selectVenueChain(main);

            const fromField = await openFromAddress(main);
            await expect(fromField, 'the sweep form defaulted to an address that is not the one '
                + 'this run funded, so it would sweep the wrong address')
                .toHaveValue(source, { timeout: 30_000 });

            await main.getByRole('textbox', { name: 'Destination address', exact: true }).fill(DESTINATION);

            // The loud third-party path. This alert is the only thing between a
            // user and handing an address's entire contents to a stranger, and
            // it is shown ONLY when the destination parses for this chain and is
            // not one of the wallet's own.
            await expect(main.getByText(/This wallet doesn't own the destination/).first(),
                'a valid destination the wallet does not own raised no warning')
                .toBeVisible({ timeout: 15_000 });

            // The preview is an API fan-out over five explorer endpoints
            // (flows/sweepPreview.js), rendered as a count appended to each
            // category label: "Open dispensers (force-close) (1)". A count of
            // "…" means it never resolved and "preview unavailable" means the
            // category's endpoint failed, so asserting the NUMBER proves the
            // host route reached this venue and saw the objects just created.
            await expect(main.getByRole('switch', { name: /^Token balances \(1\)/ }),
                'the sweep preview does not see the token balance this address holds')
                .toBeVisible({ timeout: 60_000 });
            const dispensers = main.getByRole('switch', {
                name: /^Open dispensers \(force-close\) \(1\)/,
            });
            await expect(dispensers,
                'the sweep preview does not see the open dispenser at the source')
                .toBeVisible({ timeout: 60_000 });

            // Balances and ownerships default ON; the three force-close
            // categories default OFF, because each cancels something. Only
            // dispensers is armed here, and the chain is asked afterwards
            // whether exactly that reached the wire.
            await expect(dispensers, 'a force-close category defaulted to ON').not.toBeChecked();
            await dispensers.check();

            before = await tokenBalance(source, TICK);
            expect(before, 'the source holds no token balance to sweep').toBeGreaterThan(0);
            // The destination is a PINNED address on a SHARED venue, so every
            // previous run of this spec left its credit there. Measure the
            // DELTA, never the total: `> 0` would pass on the second run without
            // this sweep having moved anything at all.
            destBefore = await tokenBalance(DESTINATION, TICK);

            await main.getByRole('button', { name: 'Sweep', exact: true }).click();
        });

        let txid;

        await test.step('the typed gate holds, and the sweep reaches its broadcast screen', async () => {
            const modal = await expectConfirmModal(page);

            // Screen fact: SWEEP rides the typed-word rail DESTROY uses, and the
            // confirm screen's copy carries the word in quotes ('Type "SWEEP" to
            // confirm') while the legacy review stage's does not. Approve is
            // never disabled (G130): until the word is typed a tap is refused
            // with a notice at the top and sends nothing - which is asserted
            // BEFORE typing, or the gate would be untested.
            await expectApproveRefused(page, 'credentials',
                'a SWEEP with no confirmation word typed (the typed gate on the most destructive '
                + 'action in the wallet does nothing)');

            const typed = modal.getByRole('textbox', { name: /^Type .?SWEEP.? to confirm$/ });
            await expect(typed, 'the confirm screen carries no typed-confirmation field')
                .toBeVisible({ timeout: 30_000 });
            await typed.fill('SWEEP');

            // On Bitcoin the sweep pays its protocol fee in XCHAIN out of the
            // balance it moves, so the destination receives the free balance
            // less this fee. It is read off the screen the user approved: the
            // fee is a hub setting, and on a coin-fee lane there is no line.
            await expect(page.getByTestId('confirm-checking'),
                'the confirm screen\'s network check never finished')
                .toHaveCount(0, { timeout: 120_000 });
            await expect(page.getByTestId('confirm-blocked'),
                'the typed SWEEP did not clear the confirm screen\'s refusal')
                .toHaveCount(0, { timeout: 30_000 });
            const feeLine = page.getByTestId('confirm-fee-protocol');
            if (await feeLine.count() > 0) {
                const said = await feeLine.innerText();
                sweepFeeXchain = Number(said.match(new RegExp(`([\\d.]+)\\s*${TICK}\\b`))?.[1]);
                expect(Number.isFinite(sweepFeeXchain), `unparseable protocol-fee line: ${said}`).toBe(true);
            }

            txid = await approveAndGetTxid(page);

            // The campaign's one unreproduced observation, asserted as its own
            // claim: a sweep that broadcast and showed no terminal screen leaves
            // the user believing nothing happened after signing away everything
            // the address held.
            const main = page.getByRole('main');
            await expect(main.getByRole('heading', { name: 'Sweep broadcast' }),
                'the sweep broadcast but never showed its "Sweep broadcast" screen (campaign '
                + 'row 31\'s unreproduced observation, reproduced)')
                .toBeVisible({ timeout: 60_000 });
            await expect(main, 'the broadcast screen does not tell a user that the dispensers they '
                + 'force-closed settle later, so a missing escrow reads as a lost one')
                .toContainText(/close after the standard 1-hour window/);
        });

        await test.step('the chain recorded the sweep the form was driven with', async () => {
            const detail = await waitForValidAction(txid);
            expect(String(detail.action), 'the broadcast was not a SWEEP').toBe('SWEEP');
            expect(String(detail.source), 'the chain swept an address this run never funded')
                .toBe(source);
            expect(String(detail.destination),
                'the chain routed the sweep somewhere other than the typed destination')
                .toBe(DESTINATION);
            // The five category flags, exactly as the checkboxes were left. A
            // form that dropped the dispenser box, or armed ORDERS/SWAPS nobody
            // asked for, is invisible on screen and fails here.
            expect(Number(detail.balances), 'BALANCES did not reach the wire').toBe(1);
            expect(Number(detail.ownerships), 'OWNERSHIPS did not reach the wire').toBe(1);
            expect(Number(detail.dispensers),
                'the dispenser force-close was checked on screen and did NOT reach the wire')
                .toBe(1);
            expect(Number(detail.orders), 'ORDERS was armed without being asked for').toBe(0);
            expect(Number(detail.swaps), 'SWAPS was armed without being asked for').toBe(0);
        });

        await test.step('the money moved: source emptied, destination credited', async () => {
            await waitForBalance(source, TICK, (v) => v === 0,
                'the swept address still holds tokens, so the sweep did not sweep');

            const after = await waitForBalance(DESTINATION, TICK, (v) => v > destBefore,
                'the sweep destination was never credited');
            const credited = after - destBefore;

            // The protocol fee is debited from the swept balance before it is
            // credited (indexer actions/sweep.js), and its size is a function of
            // the db-hits fee schedule and the LEGACY_FEE_NUMERIC_DBHITS
            // flag-day, so the spec takes the figure the confirm screen quoted
            // rather than re-deriving it. The credit must equal the free balance
            // less that quoted fee: nothing else may go missing, and the user
            // must have been told the true cost before signing.
            // THE ESCROW DOES NOT TRAVEL WITH THE SWEEP, AND IT IS EASY TO
            // FORGET THAT. A sweep can only move the FREE balance - the
            // dispenser's ESCROW is still committed to the dispenser at the
            // moment it is swept - and whether `before` still counts that
            // escrow is `escrowNetted`, measured at setup rather than assumed
            // (2026-09-01: assuming it double-subtracted the escrow and failed
            // a correct sweep with "credited MORE than the free balance"). That
            // escrow reaches this same destination when the force-closed
            // dispenser actually closes, which is the parked test below and
            // exactly what the broadcast screen promises two steps up ("close
            // after the standard 1-hour window").
            //
            // FOUND 2026-08-28 BY THE FIRST DRIVE THAT EVER GOT THIS FAR.
            // The sweep fee wall stopped every previous run before any money
            // moved, so an assertion demanding 100% arrive immediately had
            // never once been contradicted. Measured on the chain rather than
            // reasoned about: the destination holds 900 where MINT is 1000 and
            // ESCROW is 100, and the source drained to 0, so the arithmetic
            // closes exactly and nothing was lost.
            const escrowStillCounted = ESCROW - escrowNetted;
            const movable = before - escrowStillCounted;
            const expected = movable - sweepFeeXchain;
            expect(credited, 'the destination was credited MORE than the free balance a sweep '
                + 'could move, so something other than the sweep paid it')
                .toBeLessThanOrEqual(movable);
            expect(Math.abs(expected - credited),
                `only ${credited} of the ${movable} FREE ${TICK} reached the destination, where the `
                + `confirm screen's ${sweepFeeXchain} ${TICK} protocol fee leaves ${expected} (the address `
                + `read ${before}, of which ${escrowStillCounted} is dispenser escrow that settles at close `
                + 'time), so the sweep lost tokens on the way')
                .toBeLessThan(1e-6);
        });

        await test.step('the force-close reached the dispenser at the source', async () => {
            const row = await waitForDispenserStatus(dispenserIndex, 'cancelling');
            // `cancelling`, not `cancelled`: a dispenser closes after
            // DISPENSER_CLOSE_DELAY, and the sweep only marks it. The canceller
            // recorded on that mark is what routes the escrow at close time
            // (indexer actions/dispenser_close.js prefers the sweep destination,
            // then this canceller), so it is asserted rather than assumed.
            expect(String(row.cancelled_by),
                'the dispenser is closing, but not on account of the swept address')
                .toBe(source);
        });
    });

    // NOT A DEFECT, AND NOT DONE. The other half of the force-close: when the
    // close window elapses, DISPENSER_CLOSE must credit the dispenser's
    // remaining escrow to the SWEEP's destination rather than back to its owner
    // (indexer actions/dispenser_close.js: `getSweepDestination` wins over the
    // recorded canceller). Nothing above proves that, and the test above says so
    // where it stops.
    //
    // It is parked because the window is DISPENSER_CLOSE_DELAY = 3600 SECONDS OF
    // BLOCK TIME (indexer config.js), and regtest block timestamps track the
    // wall clock: mining does not shorten it. Reaching it needs the node's clock
    // moved, which on this shared venue is the `setmocktime` hazard that wedges
    // the miner for every other session - so it wants a venue of its own, or a
    // harness that owns the clock, not a longer timeout.
    test.fixme('the swept dispenser\'s escrow reaches the sweep destination at close time', async () => {});
});
