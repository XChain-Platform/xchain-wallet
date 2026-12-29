// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Campaign §10.2's two remaining legs: the unhappy paths and the immutability
// sweep. The fee check is already done (`tests/fees/bet-feed-create-fee`).
//
// WHY THE REFUSALS ARE WORTH A LIVE SPEC RATHER THAN A UNIT TEST. A market is
// IMMUTABLE once it is on the chain - the form says so itself: "Everything above
// is permanent once the market is on the chain: there is no edit." So a bad
// market is not an inconvenience, it is a market that can only be cancelled,
// and the refusals are the last point at which a mistake is free. The one that
// matters most on the wire is an outcome label containing a comma, a semicolon
// or a vertical bar: those are the separators the BET format is built from, so a
// label carrying one is not a validation nicety but a corrupt encoding.
//
// EVERY REFUSAL IS CHECKED FOR SILENCE AS WELL AS FOR WORDING. The expensive
// failure mode in this family is not a bad message, it is a refusal that has
// already signed something - so the leg reads the miner's mempool and the
// payer's confirmed satoshis afterwards and requires both to be untouched
// (§11.5's discipline). An unchanged balance alone would also be true while a
// transaction sat unconfirmed, and an empty mempool alone is true one block
// after a broadcast; together they say nothing was ever sent.
//
// THE ABSENCE ASSERTIONS HAVE A POSITIVE CONTROL, deliberately, because an
// assertion on the absence of a thing passes for the wrong reason (§11.3's
// lesson): the same `confirm-modal` locator that must NOT appear for a refused
// market DOES appear in the immutability leg below, from the same page object in
// the same run. So the locator is proven capable of matching before its absence
// is trusted.
//
// ONE CASE FROM THE PLAN CANNOT BE AUTHORED, and that is a property of the UI
// rather than a gap here: "a refund window that ends before the deadline". The
// form expresses the window as a DURATION after the deadline (a preset select,
// or custom days), so there is no way to place its end before the deadline. The
// composer's guard against it still exists host-side; nothing in the wallet can
// reach it.
//
// Runs on any regtest chain. Litecoin is the default choice for betting work
// (§3.5: Bitcoin is the busy chain), and nothing here depends on the fee lane.

import { createWallet, expect, openPaletteCommand, test } from '../../fixtures/wallet.js';
import {
    EXPLORER_URL,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    encoderRpc,
    fundAddress,
    minerRpc,
    mintXchain,
    nudgeChain,
    selectVenueChain,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
    approveConfirm,
    openFromAddress,
    watchBatchBudget,
} from '../../fixtures/regtest.js';
import { freshMempoolSize } from '../../fixtures/venueHealth.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
const FUNDING = 1;
const MINT_XCHAIN = 1000;
const RUN_TAG = `REF${Date.now().toString().slice(-6)}`;
// Count one balance read per regtest chain the wallet holds addresses on.
const PICKER_BATCH_READS = 3;

async function explorerJson(path) {
    const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/${path}`, {
        signal: AbortSignal.timeout(15_000),
    });
    return res.json();
}

/** The chain's own clock: DEADLINE is compared against block time, not wall time. */
async function chainTime() {
    const status = await explorerJson('status');
    const tip = Number(status?.chain_tip?.[REGTEST_COIN]);
    if (!Number.isFinite(tip)) throw new Error(`explorer reports no ${REGTEST_COIN} tip`);
    for (let h = tip; h > tip - 10 && h > 0; h--) {
        const block = await explorerJson(`block/${h}`);
        const ts = Number(block?.timestamp);
        if (Number.isFinite(ts) && ts > 0) return ts;
    }
    throw new Error(`no parsed block with a timestamp within 10 blocks of tip ${tip}`);
}

async function coinBalanceSats(address) {
    const result = await encoderRpc('get_utxos', { address });
    return (result?.utxos || []).reduce((sum, u) => sum + Number(u.value || 0), 0);
}

async function mempoolSize() {
    const status = await minerRpc('status', {});
    return freshMempoolSize(status);
}

async function mineIfPending() {
    try {
        // `nudgeChain`, not a bare `generate_blocks`: this venue's mempool is
        // never reliably empty (see `mempoolBefore` below - stuck sub-minimum-fee
        // bodies sit in it indefinitely), so the size check alone would mine on
        // every pass of a five-minute poll and put a hundred blocks in front of a
        // decoder that is already behind. `nudgeChain` skips the mine while the
        // pipeline is catching up, which is the only case where mining hurts.
        if (await mempoolSize() > 0) await nudgeChain();
    } catch { /* transient while a block lands */ }
}

async function waitForFeed(oracle, labelPart, timeoutMs = 300_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const list = await explorerJson(`bet_feeds/${oracle}/source`);
        const feed = (list?.data || []).find((f) => String(f.label).includes(labelPart));
        if (feed) return feed;
        await mineIfPending();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`no market labelled *${labelPart}* landed for ${oracle}`);
}

function toLocalDateTimeInput(unixSec) {
    const d = new Date(unixSec * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        + `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Opens a FRESH create-market form, filled so that it would be accepted, and
 * hands it back for one field to be broken.
 *
 * Fresh every time on purpose: the form is remounted, so each case starts from
 * the same state and a refusal can only be attributable to the field this
 * caller changes. `pickToken: false` leaves the wager tick unchosen, which is
 * itself one of the cases.
 */
const batchBudgets = new WeakMap();

// Attach one batch-bucket watcher per page, before the page's first explorer read.
function batchBudget(page) {
    if (!batchBudgets.has(page)) batchBudgets.set(page, watchBatchBudget(page));
    return batchBudgets.get(page);
}

async function openValidForm(page, { label, pickToken = true, deadlineOffsetSec = 2 * 86_400 }) {
    await openPaletteCommand(page, 'Prediction markets');
    await page.getByRole('button', { name: 'Create market', exact: true }).click();
    const main = page.getByRole('main');
    await selectVenueChain(main);

    if (pickToken) {
        const tokenField = main.getByRole('button', { name: /^Token:/ });
        await expect(tokenField).toBeVisible({ timeout: 30_000 });
        await batchBudget(page).ready(PICKER_BATCH_READS);
        await tokenField.click();
        await page.locator('[data-balance-key$=":XCHAIN"]').first().click();
    }

    await fieldByLabel(main, 'Question').fill(label);
    await fieldByLabel(main, 'Outcome 1').fill('Yes');
    await fieldByLabel(main, 'Outcome 2').fill('No');
    const now = await chainTime();
    await fieldByLabel(main, /^(?:Closes|Purchases Close)$/).fill(toLocalDateTimeInput(now + deadlineOffsetSec));
    const password = fieldByLabel(main, 'Password');
    if (await password.count() > 0 && await password.isVisible()) await password.fill(PASSWORD);
    return main;
}

/** Submits and requires the named refusal, with no confirm screen behind it. */
async function expectRefusal(page, main, expected, why) {
    await main.getByRole('button', { name: 'Open Market', exact: true }).click();
    await expect(page.getByRole('alert'), why).toContainText(expected, { timeout: 30_000 });
    // A refused market must not have composed anything to approve. The same
    // locator is proven to match in the immutability leg, so its absence here
    // means what it says.
    await expect(page.getByTestId('confirm-modal'),
        `${why}: a confirm screen opened for a market the form had already refused`)
        .toHaveCount(0);
}

test.describe(`refusing a bad market, and the promise that it cannot be edited (${REGTEST_CHAIN_LABEL})`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(1_800_000);

    test('every bad market is refused for the stated reason and nothing is signed', async ({ page }) => {
        let oracle;
        let satsBefore;
        /**
         * The venue mempool's size before the refusals, not zero.
         *
         * This leg asked for an EMPTY mempool until 2026-09-02, which is a claim
         * about the whole shared chain rather than about this wallet. The RLTC
         * venue carries permanently stuck transactions - 11kB chunked-deploy
         * bodies paying 0.49 sat/vB, under the node's block-assembly minimum, so
         * no block will ever include them - and the spec failed on "a refused
         * market reached the mempool" with three of them sitting there from
         * another suite days earlier. The honest measurement is the DELTA: a
         * refusal that secretly signed something would raise this count.
         */
        let mempoolBefore;

        await test.step('onboard, fund, and hold the wager token', async () => {
            batchBudget(page);
            await createWallet(page, { password: PASSWORD, name: 'Market Refusal Wallet' });
            await switchToRegtest(page, PASSWORD);

            await openPaletteCommand(page, 'Prediction markets');
            await page.getByRole('button', { name: 'Create market', exact: true }).click();
            const main = page.getByRole('main');
            await selectVenueChain(main);
            oracle = await (await openFromAddress(main)).inputValue();
            expect(oracle, `the form has no ${REGTEST_CHAIN_LABEL} address to sign with`)
                .toMatch(REGTEST_ADDRESS_RE);

            await fundAddress(oracle, FUNDING);
            // Leave the form before minting: `mintXchain` opens the palette with
            // `getByRole('combobox').first()`, and this form carries its own
            // <select>, which would be the one it typed into.
            await openPaletteCommand(page, 'Home');
            await mintXchain(page, MINT_XCHAIN);
            await waitForTokenBalance(oracle, 'XCHAIN', MINT_XCHAIN);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            satsBefore = await coinBalanceSats(oracle);
            mempoolBefore = await mempoolSize();
        });

        await test.step('no title', async () => {
            const main = await openValidForm(page, { label: `${RUN_TAG} notitle` });
            await fieldByLabel(main, 'Question').fill('');
            await expectRefusal(page, main, 'Give the market a question or title.',
                'an untitled market was not refused');
        });

        await test.step('no wager token, which is not the same as the chain coin', async () => {
            // Betting is token-only, and this is the message that has to say so:
            // a user who reads the coin as bettable has misunderstood the whole
            // product, not mistyped a field.
            const main = await openValidForm(page, { label: `${RUN_TAG} notoken`, pickToken: false });
            await expectRefusal(page, main, 'Choose the token this market uses.',
                'a market with no wager token was not refused');
            await expect(page.getByRole('alert'),
                'the refusal does not explain that the network coin cannot be wagered')
                .toContainText("Every purchase and payout is in this token, and the network coin can't be used");
        });

        await test.step('a single outcome, which nobody could lose', async () => {
            // The form never offers fewer than two outcome rows (Remove appears
            // only above two), so the only one-outcome market a user can submit
            // is two rows with one left blank, and the empty-row rule is the
            // refusal that meets it.
            const main = await openValidForm(page, { label: `${RUN_TAG} oneway` });
            await expect(main.getByRole('button', { name: 'Remove', exact: true }),
                'the form offers to remove an outcome below two')
                .toHaveCount(0);
            await fieldByLabel(main, 'Outcome 2').fill('');
            await expectRefusal(page, main, 'Fill in every outcome, or remove the empty one.',
                'a one-outcome market was not refused');
        });

        await test.step('two outcomes with the same label', async () => {
            const main = await openValidForm(page, { label: `${RUN_TAG} dupes` });
            await fieldByLabel(main, 'Outcome 2').fill('Yes');
            await expectRefusal(page, main, 'Two outcomes have the same label.',
                'a market with duplicate outcomes was not refused');
        });

        await test.step('an outcome carrying a wire separator', async () => {
            // The one refusal here that is about the FORMAT rather than about
            // sense: comma, semicolon and vertical bar are the separators BET is
            // built from, so a label containing one is a corrupt encoding, and a
            // market is immutable once it is on the chain.
            const main = await openValidForm(page, { label: `${RUN_TAG} pipe` });
            await fieldByLabel(main, 'Outcome 2').fill('No|Maybe');
            await expectRefusal(page, main,
                "Outcome labels can't contain a comma, a semicolon or a vertical bar.",
                'an outcome label containing a vertical bar was not refused');
        });

        await test.step('a deadline in the past', async () => {
            // Measured against the CHAIN's clock, not the browser's: this venue's
            // clock can sit hours from wall time (§3.2), and a spec that used
            // `Date.now()` would be testing its own arithmetic.
            const main = await openValidForm(page, {
                label: `${RUN_TAG} past`, deadlineOffsetSec: -3 * 86_400,
            });
            await expectRefusal(page, main, 'Purchases must close in the future.',
                'a market that had already closed was not refused');
        });

        await test.step('none of that signed or sent anything', async () => {
            // The measurement, not the impression. Six refusals, one payer, and
            // the chain must show no trace of any of them.
            expect(await mempoolSize(),
                'the venue mempool GREW across six refusals, so the wallet signed and sent '
                + 'something it had refused')
                .toBeLessThanOrEqual(mempoolBefore);
            expect(await coinBalanceSats(oracle),
                'the payer coin balance moved across six refusals, so one of them paid a miner fee')
                .toBe(satsBefore);
        });

        await test.step('a created market offers no way to edit it', async () => {
            // The positive control for every absence assertion above: the same
            // confirm-modal locator, on the same page, DOES appear here.
            const label = `${RUN_TAG} live`;
            const main = await openValidForm(page, { label });
            await main.getByRole('button', { name: 'Open Market', exact: true }).click();
            await expect(page.getByTestId('confirm-modal'),
                'a valid market did not reach the confirm screen, which would make every absence '
                + 'assertion in this spec meaningless')
                .toBeVisible({ timeout: 60_000 });
            await approveConfirm(page);

            const feed = await waitForFeed(oracle, label);
            expect(feed.source, 'the market is owned by the funded oracle address').toBe(oracle);

            // The market page's owner Actions tab is where an edit affordance
            // would live if one existed: it is the surface that offers the two
            // things that DO exist for a market you created. Reached from the
            // hub's "My markets" card, then the market's Actions tab.
            await openPaletteCommand(page, 'Prediction markets');
            await page.getByRole('tab', { name: 'My markets' }).click();
            const console_ = page.getByRole('main');
            const card = console_.getByRole('button', { name: label, exact: false }).first();
            await expect(card, 'the market this run created is not listed in My markets')
                .toBeVisible({ timeout: 60_000 });
            await card.click();
            await console_.getByRole('tab', { name: 'Actions', exact: true }).click();

            // Non-vacuous first: the affordances that SHOULD be here are here,
            // which proves we are looking at the right screen before asserting
            // that something else is absent.
            await expect(console_.getByRole('button', { name: /^Copy to a new market/ }).first(),
                'the console offers no "Copy to a new market", so this is not the surface this '
                + 'assertion thinks it is')
                .toBeVisible({ timeout: 30_000 });

            // And then the promise the form makes in words: the TERMS cannot be
            // edited. BET v4 carries exactly one edit on the wire, the market's
            // allow-list and block-list references, so "Edit lists" is the only
            // edit-shaped control allowed here, and opening it must offer the two
            // list fields and nothing that touches the label, the outcomes or the
            // deadline. An action list row (G101) is named by its title, then
            // its one-line description.
            const editLike = console_.getByRole('button', { name: /\b(edit|modify|change the terms|update)\b/i });
            await expect(editLike,
                'a created market offers an edit control other than "Edit lists", but BET can only '
                + 'edit list references on the wire: anything else could only ever silently do something else')
                .toHaveCount(1);
            await expect(editLike).toHaveAccessibleName(/^Edit lists/);
            await expect(console_.getByRole('link', { name: /\bedit\b/i })).toHaveCount(0);

            await editLike.click();
            await expect(console_.getByRole('button', { name: /^Allow list:/ }),
                '"Edit lists" did not open the list editor, so this is not the control it claims to be')
                .toBeVisible({ timeout: 30_000 });
            await expect(console_.getByRole('button', { name: /^Block list:/ })).toBeVisible();
            for (const term of ['Question', /^Outcome \d+$/, /^(?:Closes|Purchases Close)$/]) {
                await expect(console_.getByLabel(term),
                    `the list editor offers a "${term}" field, so it can change a market term`)
                    .toHaveCount(0);
            }
        });
    });
});
