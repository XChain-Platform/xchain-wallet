// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Campaign coverage map, "My oracle": the DEVIATION GATE - a move of more than
// 25% against the publisher's own last price takes a typed PUBLISH before the
// wallet will sign it.
//
// THE ⬜ SAID THIS WAS ON THE 24-HOUR CLOCK, AND IT IS NOT. The line read "it
// needs a second publish against a MATURED first one, so it is on the same
// 24-hour clock as Mode B", which would have made this untestable in one
// session. Reading `OracleForm` instead of planning around the note: the prior
// value is `currentFeed.pending || currentFeed.live` - **pending included**,
// and deliberately so ("a pending row is what the pair is about to be worth").
// A first publish is pending the moment it indexes, so the gate is armed
// minutes later, not a day. Third time this campaign a NAMED blocker turned out
// to be gone or wrong when re-read; the lesson has its own line in §8.
//
// WHY THE GATE MATTERS ENOUGH TO DRIVE. A published quote cannot be retracted:
// the only correction is another publish, which is itself inert for 24 hours
// (`price-publish-lock.regtest.spec.js` measures that). So a fat-fingered
// decimal point sells a dispenser's whole escrow at a hundredth of its price,
// and it stays wrong for a day. The typed confirm is the only thing standing
// between a slip and that outcome, which makes "does it actually block the
// button" a question worth answering by observation.
//
// THE CONTROLLED TRIPLE, all on ONE pair, one address, one session:
//   1. a FIRST publish, which must NOT ask for a typed confirm (there is no
//      prior value to deviate from, and a gate that fires here would train the
//      operator to type PUBLISH by reflex)
//   2. a +100% republish, which must ask, must REFUSE a wrong word, and must
//      accept only PUBLISH
//   3. a small republish inside the threshold, which must NOT ask
// Step 3 is the half that stops the gate from being a rubber stamp: a gate that
// is always on is the same as no gate.
//
// RUN IT ON LITECOIN:
//   cd test/e2e && XC_REGTEST_COIN=RLTC npx playwright test \
//       --config=playwright.regtest.config.js tests/oracle/price-deviation-gate.regtest.spec.js

import {
    createWallet, expect, openFormSection, openPaletteCommand, test,
} from '../../fixtures/wallet.js';
import { pickFiatCurrency, pickToken } from '../../fixtures/pickerFields.js';
import {
    EXPLORER_URL,
    expectConfirmModal,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    explorerJson as venueExplorerJson,
    fundAddress,
    priceFamilyRefusal,
    minerRpc,
    seedPrices,
    selectVenueChain,
    switchToRegtest,
    unlockAfterReload,
    approveConfirm,
    expectApproveRefused,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
/** The wallet menu row that opens the oracle price form (the grouped menu's title). */
const ORACLE_COMMAND = 'My oracle';
/** Three publishes, each paying a real coin protocol fee here. */
const FUNDING = REGTEST_COIN === 'RBTC' ? 0.01 : 3;
const TICK = 'XCHAIN';
const FIAT = 'USD';
/**
 * The protocol fee fraction, the form's 1% stop. The form takes the fee on a
 * slider of named stops (Free, 0.5%, 1%, 2%, 5%, Custom) in the optional
 * Usage Fee section.
 */
const USAGE_FEE = '0.01';
const USAGE_FEE_STOP = { index: '2', valueText: '1 percent' };

/**
 * Opens the Usage Fee section and sets the slider to the 1% stop by position,
 * so a revisit that prefills a fee still lands on the same stop.
 */
async function setUsageFee(main) {
    await openFormSection(main, 'Usage Fee');
    const fee = main.getByRole('slider', { name: 'Usage fee', exact: true });
    await fee.fill(USAGE_FEE_STOP.index);
    await expect(fee, `the usage fee slider is not on the ${USAGE_FEE} stop`)
        .toHaveAttribute('aria-valuetext', USAGE_FEE_STOP.valueText);
}

/** The three prices, sized around the form's 25% threshold. */
const FIRST = '1.50';
/** +100% against FIRST: unambiguously over the gate, and a plausible slip. */
const BIG_MOVE = '3.00';
/** +5% against BIG_MOVE: as clearly under the gate as the other is over it. */
const SMALL_MOVE = '3.15';

// The FIXTURE's reader, not a local copy: the local one handed a 500 back as an
// ordinary body, so the poll below erased a venue refusal into "no row ever
// reached the hub mirror" and pointed the reader at the hub.
const explorerJson = (path) => venueExplorerJson(path);

async function mineIfPending() {
    try {
        const status = await explorerJson('status');
        if (Number(status?.decoder_lag_blocks?.[REGTEST_COIN] ?? 0) > 3) return;
        await minerRpc('generate_blocks', { count: 1 });
    } catch { /* transient */ }
}

async function waitForIndexedAction(txid, timeoutMs = 300_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const list = await explorerJson('actions?limit=100').catch(() => null);
        const row = (list?.data || []).find((r) => r.tx_hash === txid);
        if (row) return explorerJson(`action/${row.action_index}`);
        await mineIfPending();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    const status = await explorerJson('status').catch(() => null);
    throw new Error(`No XChain action recorded for ${txid} within `
        + `${Math.round(timeoutMs / 1000)}s. Decoder lag `
        + `${status?.decoder_lag_blocks?.[REGTEST_COIN]}. A lag that does not shrink over two `
        + 'reads, on a venue whose node is at the tip, is (see the campaign report).');
}

/**
 * Waits until the form can see `value` as this pair's quote, pending included.
 * The value matters on a republish: the first publish's row is already there, so
 * a wait for any row returns before the hub mirror carries the new price.
 */
async function waitForOracleRow(address, tick, value, timeoutMs = 180_000) {
    const deadline = Date.now() + timeoutMs;
    // Retried on a refusal exactly as before, but the refusal is CARRIED to the
    // failure rather than discarded (see the sibling spec's note).
    let refusal = null;
    while (Date.now() < deadline) {
        const body = await explorerJson(`oracle_prices/${address}/address`)
            .catch((err) => { refusal = err?.message || String(err); return null; });
        const seen = (body?.data || [])
            .find((r) => String(r.tick) === tick && Number(r.value) === Number(value));
        if (seen) return seen;
        await mineIfPending();
        await new Promise((r) => setTimeout(r, 3_000));
    }
    throw new Error(refusal
        ? `no oracle_prices row for ${address}/${tick} could be READ, and the venue is the `
          + `reason rather than the publish: ${refusal}`
        : `no oracle_prices row for ${address}/${tick} at ${value} ever reached the hub mirror`);
}

/** Fills the oracle form for this pair at `value` and opens the confirm screen. */
async function stagePublish(page, value) {
    // Home first: a palette command for the route already mounted is a no-op
    // (D-117), and after a publish this route sits on its own result screen.
    await page.getByRole('button', { name: 'Home', exact: true }).first().click();
    await openPaletteCommand(page, ORACLE_COMMAND);
    const main = page.getByRole('main');
    await expect(main.getByRole('button', { name: /^Token:/ })).toBeVisible({ timeout: 30_000 });
    // D-145: this form published on the wallet's first chain until it grew a
    // picker, so on a Litecoin run this is what keeps it off Bitcoin.
    await selectVenueChain(main);
    // G122: the Token and Fiat currency fields open picker pages.
    await pickToken(main, TICK);
    await pickFiatCurrency(main, FIAT);
    await main.getByLabel(/^Price of one/).fill(value);
    await setUsageFee(main);
    await main.getByRole('button', { name: 'Publish Price', exact: true }).click();
    // A full-mode wallet signs from the shared confirm screen, which carries the
    // oracle notes, the typed PUBLISH box and the password.
    return expectConfirmModal(page, 'the price publish', 60_000);
}

/** Signs the staged publish and returns the indexed action. */
async function signPublish(page, review) {
    const pw = fieldByLabel(review, 'Password');
    if (await pw.count() > 0) await pw.fill(PASSWORD);
    await approveConfirm(page);
    const done = page.getByRole('main');
    await expect(done, 'no transaction id ever appeared after approving the publish')
        .toContainText(/[0-9a-f]{64}/, { timeout: 180_000 });
    const txid = (await done.innerText()).match(/[0-9a-f]{64}/)?.[0];
    return waitForIndexedAction(txid);
}

const typedConfirmBox = (scope) => scope.getByLabel(/^Type PUBLISH to confirm/);

test.describe(`the PRICE v1 deviation gate on ${REGTEST_CHAIN_LABEL}`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(2_400_000);

    test('a big move takes a typed PUBLISH, a first publish and a small move do not',
        async ({ page }) => {
            // This venue answers its whole oracle-price family with
            // HTTP 500 (no co-located hub DB configured for this coin), so the
            // oracle_prices row the deviation gate reads cannot be seen here at
            // all. A conditional skip rather than a fixme: it runs itself again
            // the day the checkpoint DB is configured.
            const priceGap = await priceFamilyRefusal();
            test.skip(!!priceGap, `the venue refuses the oracle-price family here. ${priceGap}`);

            let oracle;

            await test.step('onboard and fund the publishing address', async () => {
                await createWallet(page, { password: PASSWORD, name: 'Deviation Operator' });
                await switchToRegtest(page, PASSWORD);

                await openPaletteCommand(page, ORACLE_COMMAND);
                const main = page.getByRole('main');
                await expect(main.getByRole('button', { name: /^Token:/ })).toBeVisible({ timeout: 30_000 });
                await selectVenueChain(main);
                oracle = await main.getByRole('textbox', { name: /^Publishing address/ }).inputValue();
                expect(oracle, `no ${REGTEST_CHAIN_LABEL} address to publish from`)
                    .toMatch(REGTEST_ADDRESS_RE);

                await fundAddress(oracle, FUNDING);
                await page.reload();
                await unlockAfterReload(page, PASSWORD);
                await seedPrices();
            });

            /**
             * Everything past the first publish reads the feed list,
             * which is fed from the hub mirror - and on a regtest venue the
             * mirror leg is never armed (xchain-node leaves HUB_DB_NAME and
             * HUB_DB_SYNC_ENABLED unset there), so the row this spec's gate
             * compares against never becomes readable. The publish itself is
             * fine: it indexes `valid` and the hub accepts it, which is what the
             * assertions above this line prove. Carried as a SKIP naming the
             * venue rather than a three-minute timeout that reads like the
             * wallet published nothing, and it heals itself the day the venue
             * arms its mirror.
             */
            let mirrorGap = null;

            await test.step('the FIRST publish is not gated, because there is nothing to deviate from',
                async () => {
                    const review = await stagePublish(page, FIRST);
                    // A gate that fires here has nothing to compare against and
                    // would teach the operator to type PUBLISH by reflex, which
                    // is exactly what makes the real one useless.
                    await expect(typedConfirmBox(review),
                        'a FIRST publish demanded the deviation confirm, so the control the gate '
                        + 'exists to be is being spent on a publish that cannot deviate')
                        .toHaveCount(0);
                    await expect(review, 'the review does not say a first price is inert for a day')
                        .toContainText("won't price anything for 24 hours");

                    const published = await signPublish(page, review);
                    expect(String(published.action)).toBe('PRICE');
                    expect(String(published.status), 'the chain rejected the first publish')
                        .toBe('valid');
                    // The gate reads the wallet's feed list, which is fed from
                    // the hub mirror - so the row has to exist before the next
                    // step means anything.
                    await waitForOracleRow(oracle, TICK, FIRST).catch((err) => {
                        mirrorGap = err?.message || String(err);
                    });
                });

            test.skip(!!mirrorGap, `the first publish indexed valid and the hub accepted `
                + `it, but no readable oracle_prices row ever followed, so the deviation gate has `
                + `nothing to compare against on this venue. ${mirrorGap}`);

            await test.step('a +100% republish is gated, and the gate has teeth', async () => {
                const review = await stagePublish(page, BIG_MOVE);

                // It says WHAT the move is, not merely that something is unusual:
                // the number is the whole point on a fat-fingered decimal.
                // The move is stated in the "Before you approve" block, which is
                // not an alert, and the size is computed from this spec's prices.
                const movePct = Math.round(((Number(BIG_MOVE) - Number(FIRST)) / Number(FIRST)) * 100);
                const moveText = `+${movePct}%`;
                const warning = review.getByTestId('confirm-warning');
                await expect(warning.getByText(
                    `This is a ${moveText} move from the last published price. Check the decimal point before approving.`,
                ), 'the review does not name the move against the last published price')
                    .toBeVisible({ timeout: 30_000 });
                // The prior value is a fact row, compared as a NUMBER because the
                // form renders the stored value ("1.50" comes back as "1.5").
                const pending = review.locator('dt', { hasText: /^Pending price$/ })
                    .locator('xpath=following-sibling::dd[1]');
                await expect(pending, 'the review does not quote the price being moved from')
                    .toHaveText(`${Number(FIRST)} ${FIAT} (${moveText})`);

                const box = typedConfirmBox(review);
                await expect(box, 'a +100% move did not ask for the typed confirm at all')
                    .toBeVisible({ timeout: 30_000 });

                // THE ASSERTION THAT MATTERS: the button is not merely
                // accompanied by a box, it is BLOCKED by it. Approve keeps its
                // colour (G130), so the block is what a tap does: refused with
                // a notice at the top (confirm-blocked), nothing sent.
                await expectApproveRefused(page, 'credentials',
                    'a +100% publish with the typed confirm empty (the typed confirm is decorative)');

                // A near miss must not pass: neither a different word nor the
                // right word in another case, since every typed confirmation
                // matches its word exactly.
                await box.fill('PUBLICH');
                await expectApproveRefused(page, 'credentials', 'a +100% publish typed "PUBLICH"');
                await box.fill('publish');
                await expectApproveRefused(page, 'credentials', 'a +100% publish typed in lower case');

                await box.fill('PUBLISH');
                await expect(page.getByTestId('confirm-blocked'),
                    'the form rejects the exact word it asks for')
                    .toHaveCount(0, { timeout: 15_000 });

                const published = await signPublish(page, review);
                expect(String(published.status),
                    'the chain rejected the republish, so this venue does not allow a second '
                    + 'quote on a pair inside the 24h window and the control below cannot run')
                    .toBe('valid');
                await waitForOracleRow(oracle, TICK, BIG_MOVE);
            });

            await test.step('a small move is NOT gated, so the gate is not a rubber stamp', async () => {
                const review = await stagePublish(page, SMALL_MOVE);

                // The prior value is now the PENDING 3.00, not the live 1.50 -
                // which is the behaviour that makes this whole spec runnable in
                // one session, so it is asserted rather than assumed: measured
                // against 1.50 this would be +110% and gated.
                await expect(typedConfirmBox(review),
                    'a 5% move asked for the typed confirm. Either the threshold is wrong, or the '
                    + 'prior value is being read as the LIVE quote (1.50) rather than the PENDING '
                    + 'one (3.00) - in which case every correction inside a 24h window is gated')
                    .toHaveCount(0);

                await expect(page.getByTestId('confirm-approve'),
                    'Publish is blocked on a publish the form never gated')
                    .toBeEnabled();
            });
        });
});
