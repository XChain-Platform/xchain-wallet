// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// M2 acceptance test 2 (the unconfirmed-transaction spec):
// "an incoming pending payment to a wallet address appears in history as
// pending-in UNDER THE DEFAULT DATE FILTER, and spendable balance does NOT
// include it."
//
// WHY THIS NEEDS A SECOND WALLET, and why nothing cheaper is honest. Every
// other pending drive on the platform sends FROM the wallet under test, so the
// pending row it asserts on comes from that wallet's OWN local PendingTx
// record - a record an incoming payment never has. A payment from someone else
// can reach History by exactly one route: the explorer's mempool, fetched with
// `sdk.getUnconfirmed` and merged in by M2.1. So a self-send, a fixture, or a
// second address inside the same wallet would all pass while the actual
// incoming path was dead. The payer here is a genuinely independent wallet in
// its own browser context, and the subject wallet never learns about the
// payment from anything it did itself.
//
// THE TWO CLAIMS ARE SPLIT ACROSS TWO TESTS ON PURPOSE:
//
//   - The BALANCE clause ("spendable balance does not include it") is the half
//     with real money behind it. A wallet that credited an unconfirmed incoming
//     payment would be handing the user a spendable balance the network has not
//     accepted, and if the payer replaced or dropped that transaction the
//     balance would simply be wrong. It must run on every build.
//
//   - The VISIBILITY clause needs `sdk.getUnconfirmed`. Without it
//     `addressMempool` returns `[]` and an incoming pending payment cannot
//     appear at all, so that test alone is gated on the SDK version the web
//     shell pins.
//
// WHY THE MINER IS HELD: on regtest a transaction can be broadcast AND mined
// between two of the decoder's 60s mempool polls, in which case no mempool row
// is ever written and there is nothing pending for anyone to see (spec I-40).
// `afterEach` releases the miner unconditionally - the regtest miner is SHARED,
// and a spec that leaves it parked hangs every run after it, including another
// session's, on funding that never confirms.
//
// RUN IT (the venue is workers:1 and SHARED; check for a neighbour first):
//   cd test/e2e && XC_REGTEST_COIN=RLTC XC_REGTEST_SSH_HOST=<regtest host> \
//       npx playwright test --config=playwright.regtest.config.js \
//       tests/history/incoming-pending.regtest.spec.js
//
// Any chain of the venue will do, as long as its decoder works: the decoder is
// the platform's ONLY mempool store (spec I-47). Every test asks the venue first
// (`mempoolAbsence`): it fails with the measured reason when the store cannot be
// read, and skips only when the chain has none. The balance test never skips.

import { randomBytes } from 'node:crypto';
import bitcoin from 'bitcoinjs-lib';
import {
    LICENSE_ACCEPTED_AT_KEY,
    LICENSE_ACCEPTED_VERSION_KEY,
    createWallet,
    expect,
    gotoSection,
    mainButton,
    openSettings,
    test,
} from '../../fixtures/wallet.js';
import { showHomeBalances } from '../../fixtures/homeBalances.js';
import { LICENSE_VERSION } from '../../../../packages/core/src/buildInfo.js';
import { SOUND_PALETTE } from '../../../../packages/core/src/notifications/notificationSounds.js';
import {
    approveAndGetTxid,
    blocksMined,
    expectPendingTransfer,
    historyRows,
    pendingRowFor,
    pickAssetByChainAndTick,
    PINNED_SDK,
    SDK_HAS_UNCONFIRMED,
    waitForMempoolRow,
} from '../../fixtures/pendingHistory.js';
import {
    expectConfirmModal,
    explorerJson,
    forgetStoredReads,
    fundAddress,
    minerRpc,
    mintXchain,
    readReceiveAddress,
    REGTEST_CHAIN_ID,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    backToHistoryList,
    searchHistory,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';
import { mempoolAbsence, pricedForHold } from '../../fixtures/venueMempool.js';

const PASSWORD = 'regtestpassword123';
/** Native coin for the payer, to pay miner fees for its mint and its send. */
const FUNDING = REGTEST_COIN === 'RBTC' ? 0.01 : 1;
/** XCHAIN the payer mints, then the slice of it that it actually pays over. */
const MINT_AMOUNT = 500;
const PAY_AMOUNT = '25';
/** What the payer sends somebody else in the same transaction. */
const OTHER_AMOUNT = '7';
/** An address nobody holds. Its version byte is the same on every regtest chain. */
const strangerAddress = () => bitcoin.payments.p2pkh({
    hash: randomBytes(20), network: bitcoin.networks.regtest,
}).address;
const TICK = 'XCHAIN';

/**
 * A second, fully independent wallet in its own browser context: the PAYER.
 *
 * The license gate has to be seeded by hand here. The `page` fixture in
 * wallet.js does it through an init script, and that only covers the page the
 * fixture hands out; a context made directly would open onto the legal gate
 * and the onboarding walk would fail on a missing button.
 */
async function openPayerWallet(browser) {
    const context = await browser.newContext();
    await context.addInitScript(
        ([atKey, versionKey, version]) => {
            try {
                window.localStorage.setItem(atKey, new Date().toISOString());
                window.localStorage.setItem(versionKey, version);
            } catch {
                // Storage unavailable: the gate renders and onboarding fails
                // loudly rather than silently testing the gate.
            }
        },
        [LICENSE_ACCEPTED_AT_KEY, LICENSE_ACCEPTED_VERSION_KEY, LICENSE_VERSION],
    );
    return { context, page: await context.newPage() };
}

/** The subject wallet's XCHAIN row on Home, which is its SPENDABLE balance. */
function ownTokenRow(page) {
    return page.locator(`[data-balance-key="${REGTEST_CHAIN_ID}:${TICK}"]`);
}

/**
 * Puts Home on the TOKENS tab, where a token balance actually lives.
 *
 * Home opens on Coins, which lists native rows only, so a token row is not in
 * the DOM there whatever the balance is. Asserting `toHaveCount(0)` against the
 * default tab is therefore vacuous - it passes on a wallet that is wrongly
 * crediting an unconfirmed payment just as happily as on a correct one. This
 * was not theory: the first run of this spec did exactly that, and only the
 * post-confirmation control caught it.
 *
 * The tab itself is asserted before it is used, so a renamed or removed tab
 * fails here by name rather than silently restoring the vacuum downstream.
 */
async function gotoTokensTab(page) {
    // Tokens is the Balances tab's Type now (operator 2026-11-15).
    const tab = page.getByRole('tab', { name: /^Balances/ });
    await expect(tab, 'Home has no Balances tab, so the balance claims below would be asserting '
        + 'against a list where a token row never appears at any balance')
        .toBeVisible({ timeout: 60_000 });
    await showHomeBalances(page, 'tokens');
}

/**
 * Drives the whole two-wallet choreography up to "the payment is in the
 * mempool and the chain is held still", and hands back what both tests assert
 * on. Everything here is setup: the claims live in the tests.
 *
 * `alsoPay` puts a second recipient, who is paid OTHER_AMOUNT, BEFORE the subject
 * in the same send, so the first output is not the subject's.
 *
 * @returns {Promise<{ subject: string, payer: string, txid: string, heldBlocks: number }>}
 */
async function payTheSubject(browser, page, { beforePayment, alsoPay } = {}) {
    /** The subject wallet's address: the RECIPIENT, and History's subject. */
    let subject;
    /** The address that pays it. */
    let payerAddress;
    /** The txid of the payment made TO it by someone else. */
    let txid;
    /** The miner's block counter at the moment it was parked. */
    let heldBlocks;

    await test.step('onboard the SUBJECT wallet, which will only ever receive', async () => {
        await createWallet(page, { password: PASSWORD });
        await switchToRegtest(page, PASSWORD);
        subject = await readReceiveAddress(page);
        expect(subject, 'the subject wallet named no address to be paid at').toBeTruthy();
        // The notification specs change a setting on the subject BEFORE anyone
        // pays it, so the rail is measured against the setting the user had,
        // not one flipped after the frame was already in flight.
        if (beforePayment) await beforePayment(page);
    });

    const payer = await openPayerWallet(browser);
    await test.step('onboard the PAYER wallet in its own context, and give it something to pay with', async () => {
        await payer.page.goto('/');
        await createWallet(payer.page, { password: PASSWORD });
        await switchToRegtest(payer.page, PASSWORD);

        payerAddress = await readReceiveAddress(payer.page);
        // Two wallets that turned out to be one wallet would make every claim
        // below true by accident, and the failure would read as a pass.
        expect(payerAddress, 'the payer and the subject are the same address, so nothing below '
            + 'would be testing an INCOMING payment at all').not.toBe(subject);

        await fundAddress(payerAddress, FUNDING);
        await payer.page.goto('/');
        await unlockAfterReload(payer.page, PASSWORD);

        // Before the miner is parked: the payer spends only CONFIRMED utxos,
        // so the mint's change output has to be in a block already.
        await mintXchain(payer.page, MINT_AMOUNT);
        await waitForTokenBalance(payerAddress, TICK, MINT_AMOUNT);
        await forgetStoredReads(payer.page);
        await payer.page.goto('/');
        await unlockAfterReload(payer.page, PASSWORD);
    });

    await test.step('park the miner, so the payment cannot confirm under the assertions', async () => {
        await pricedForHold();
        await minerRpc('pause_mining', {});
        const status = await minerRpc('status', {});
        expect(status?.mining_paused, 'the venue miner did not accept pause_mining, so the payment '
            + 'could confirm between the broadcast and the pending assertions and there would be '
            + 'nothing pending left to assert on').toBe(true);
        heldBlocks = await blocksMined();
    });

    await test.step(`the payer sends ${PAY_AMOUNT} ${TICK} to the subject`, async () => {
        await gotoSection(payer.page, 'Send');
        await pickAssetByChainAndTick(payer.page, TICK, REGTEST_CHAIN_ID, TICK);
        if (alsoPay) {
            await payer.page.getByRole('tab', { name: 'Advanced' }).click();
            await fieldByLabel(payer.page, 'Recipients')
                .fill(`${alsoPay}, ${TICK}, ${OTHER_AMOUNT}\n${subject}, ${TICK}, ${PAY_AMOUNT}`);
        } else {
            await fieldByLabel(payer.page, 'To').fill(subject);
            await payer.page.getByRole('textbox', { name: `Amount (${TICK})` }).fill(PAY_AMOUNT);
        }
        await mainButton(payer.page, 'Send').click();

        await expectConfirmModal(payer.page, 'this action', 30_000);
        txid = await approveAndGetTxid(payer.page);
    });

    // The payer has done its whole job. Closing it here matters: everything
    // after this point must be true of the SUBJECT's wallet alone, and a live
    // second context is an easy way to accidentally assert on the wrong page.
    await payer.context.close();

    return { subject, payer: payerAddress, txid, heldBlocks };
}

test.describe(`Incoming pending payment on ${REGTEST_CHAIN_LABEL} regtest`, () => {
    // Two onboardings, a mint, a real broadcast, and up to 210s of holding the
    // chain still while the decoder catches up.
    test.setTimeout(1_800_000);
    test.use({ actionTimeout: 30_000 });
    /** Why this chain can show no pending payment, or null. */
    let absent;
    test.beforeEach(async () => { absent = await mempoolAbsence(); });
    const needsMempool = () => test.skip(!!absent, `no incoming PENDING payment to show: ${absent}`);

    // UNCONDITIONAL. A failed or timed-out run must never leave the SHARED
    // regtest miner parked: the next spec, and another session's whole suite,
    // would hang on funding that never confirms with nothing naming this run.
    test.afterEach(async () => {
        await minerRpc('continue_mining', {}).catch(() => {});
    });

    test('is visible to the venue and is NOT spendable until it confirms', async ({ browser, page }) => {
        expect(absent, 'this test must run on every build, so its chain needs a mempool store').toBeNull();
        const { subject, txid, heldBlocks } = await payTheSubject(browser, page);

        await test.step('CLAIM 1: the venue really is holding an unconfirmed payment TO the subject', async () => {
            // Asserted against the explorer's own record before anything about
            // the screen, so that a later wallet-side failure can be read as a
            // wallet failure. If this ever goes red the venue is the problem.
            const row = await waitForMempoolRow(txid);
            expect(String(row.action).toUpperCase(),
                'the explorer decoded this mempool transaction as something other than a SEND')
                .toBe('SEND');
            expect(String(row.source), 'the mempool row names the subject as the SENDER, so this '
                + 'is not an incoming payment at all').not.toBe(subject);

            // And the half M1.1 exists for: the explorer can find this row BY
            // THE RECIPIENT. This is the exact server-side query
            // `sdk.getUnconfirmed(subject)` will make once the SDK carries it,
            // so proving it here separates "the explorer cannot match the
            // recipient" from "the wallet cannot ask".
            const byRecipient = await explorerJson(`mempool/${subject}/address`);
            const rows = Array.isArray(byRecipient?.data) ? byRecipient.data : [];
            expect(rows.some((r) => String(r.tx_hash).toLowerCase() === txid.toLowerCase()),
                `the explorer's address-filtered mempool did not return the payment to ${subject}, `
                + 'so the destination matching M1.1 added is not working on this venue')
                .toBe(true);

            expect(await blocksMined(), 'a block was mined while the miner was supposed to be '
                + 'parked, so nothing here was measured against an unconfirmed payment')
                .toBe(heldBlocks);
        });

        await test.step('CLAIM 2: the pending payment is NOT in spendable balance', async () => {
            // The clause with money behind it. An unconfirmed incoming payment
            // must never be spendable: the payer can still replace or drop it,
            // and a wallet that credited it would be offering the user a
            // balance the network never accepted.
            await page.goto('/');
            await unlockAfterReload(page, PASSWORD);
            await gotoTokensTab(page);

            const row = ownTokenRow(page);
            // The subject has never held this token, so the honest rendering is
            // no row at all. `toHaveCount(0)` also fails loudly (rather than
            // silently passing on a mis-typed key) if the row IS present.
            await expect(row, `the subject's spendable balance already shows ${TICK} while the `
                + 'payment is still unconfirmed, so an incoming pending amount is being credited')
                .toHaveCount(0, { timeout: 30_000 });

            expect(await blocksMined(), 'a block was mined while the miner was parked, so the '
                + 'balance above was not measured against an unconfirmed payment').toBe(heldBlocks);
        });

        await test.step('CLAIM 3: once it confirms, the payment becomes spendable', async () => {
            // The control for CLAIM 2. Without this, a wallet that never
            // credited the payment at ALL would pass CLAIM 2 perfectly.
            await minerRpc('continue_mining', {});
            await waitForValidAction(txid);
            await waitForTokenBalance(subject, TICK, Number(PAY_AMOUNT));

            await page.goto('/');
            await unlockAfterReload(page, PASSWORD);
            await gotoTokensTab(page);
            await expect(ownTokenRow(page), 'the payment confirmed and the explorer credits the '
                + 'subject, but the wallet still shows no balance for it')
                .toBeVisible({ timeout: 120_000 });
        });
    });

    // GATED ON THE PIN, not hand-flipped. `getUnconfirmed` shipped in SDK
    // 0.11.1; below that the wallet's `addressMempool` guard returns `[]` and
    // an incoming pending payment is invisible by construction, so running
    // this would pin a published-package gap as a wallet failure.
    test('appears in history as pending under the DEFAULT date filter', async ({ browser, page }) => {
        // Inside the body on purpose: at suite level this same call would gate
        // the WHOLE describe, taking the balance test down with it and leaving
        // the money claim unrun on every build.
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, which has `
            + 'no getUnconfirmed, so the network half of the History merge is a silent no-op and '
            + 'an incoming pending payment cannot reach the screen. Enables itself on the repin '
            + 'to 0.11.1 or later.');

        const { subject, txid, heldBlocks } = await payTheSubject(browser, page);

        // The venue precondition, kept short here because CLAIM 1 of the test
        // above is the full version: if there is no mempool row there is
        // nothing for the wallet to have missed.
        await waitForMempoolRow(txid);

        await test.step('the incoming payment is on screen, under the filters a real user has', async () => {
            await page.goto('/');
            await unlockAfterReload(page, PASSWORD);
            await gotoSection(page, 'History');

            // NO date widening, and that is the claim. The default window is
            // [today-30d, today] and `applyHistoryFilters` drops any entry with
            // a null timestamp while a date filter is active, so a merged
            // pending entry that forgot to carry `first_seen * 1000` is
            // invisible to every real user while sitting perfectly in the DOM
            // of a spec that widened first (spec I-21, I-54).
            const row = pendingRowFor(page, txid);
            await expect(row, 'no pending History row for the incoming payment under the DEFAULT '
                + 'filters. If widening the date window makes it appear, the defect is the date '
                + 'filter dropping the merged entry, not the merge itself')
                .toBeVisible({ timeout: 120_000 });

            const button = row.getByRole('button').first();
            // Named from the subject's side: it did not send anything.
            await expect(button, 'the incoming pending row is not named as a payment received')
                .toContainText('Receive');
            await expect(button, 'a blockless row is not classified as Pending')
                .toContainText('Pending');

            // It arrived from the network, not from a local record: the subject
            // wallet has no PendingTx for a payment it did not make, so the
            // only route to this row is getUnconfirmed. A `seen` state is the
            // positive evidence of that; `awaiting-network` would mean the row
            // came from somewhere it cannot have come from.
            await expect(row.locator('[data-pending-state]'),
                'the incoming pending row is in the local-record state, which an incoming payment '
                + 'can never legitimately be in')
                .toHaveAttribute('data-pending-state', 'seen');

            await expectPendingTransfer(page, txid, {
                direction: 'in', amount: PAY_AMOUNT, tick: TICK, destination: subject,
            });
            await backToHistoryList(page);

            // Exactly one row for it, so a duplicate cannot hide behind a
            // "the row is visible" assertion.
            await searchHistory(page, txid);
            await expect(historyRows(page), 'the incoming payment has more than one History row')
                .toHaveCount(1, { timeout: 30_000 });

            expect(await blocksMined(), 'a block was mined while the miner was parked, so the row '
                + 'above was not measured against an unconfirmed payment').toBe(heldBlocks);
        });
    });

    /* ───── M3: the notification rail ─────────────────────────────── */

    // The web shell's notify adapter dispatches every notification as a
    // window CustomEvent BEFORE the React layer decides whether to toast it
    // (see webNotifyAdapter.js), so a collector on that event is the exact
    // record of what the NotificationService delivered, toast or not. It is
    // installed as an init script so it survives the reloads the onboarding
    // walk makes, and it is the thing the negative claims below count on: a
    // toast that auto-dismisses could come and go between two polls of the
    // DOM, but an event cannot un-happen.
    const NOTIFICATION_EVENT = 'xchain:notification';
    const collectNotifications = (page) => page.addInitScript((eventName) => {
        window.__xcNotifications = [];
        window.addEventListener(eventName, (e) => {
            window.__xcNotifications.push({ kind: e.detail?.kind, title: e.detail?.title, body: e.detail?.body });
        });
    }, NOTIFICATION_EVENT);
    /** The in-app toast for an incoming payment that has not confirmed. */
    const pendingToast = (page) => page.getByRole('status')
        .filter({ hasText: /payment to your .* address is waiting for confirmation/i });
    const collected = (page) => page.evaluate(() => window.__xcNotifications || []);
    const receivedKinds = (list) => list.filter((n) => n.kind === 'incoming-pending' || n.kind === 'incoming-receipt');

    /** The window in which a frame must have reached the wallet: ~85s worst case (spec §1) plus slack. */
    const FRAME_BUDGET_MS = 120_000;
    /** How long a negative claim listens before calling the rail silent. */
    const SILENCE_MS = 100_000;

    const backButton = (page) => page.getByRole('banner').getByRole('button', { name: /^Back\b/ }).first();

    /**
     * Opens Settings, then Notifications, then one of its own pages when `row`
     * names one. Settings can reopen on the page it was left on, so this steps
     * back to its first page before it starts.
     */
    async function openNotificationSettings(page, row) {
        await openSettings(page);
        const landing = page.getByRole('heading', { level: 1, name: 'Settings', exact: true });
        await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();
        for (let i = 0; i < 5 && !(await landing.isVisible().catch(() => false)); i += 1) {
            await backButton(page).click();
        }
        const main = page.getByRole('main');
        await main.getByRole('button', { name: /^Notifications\b/ }).click();
        if (row) await main.getByRole('button', { name: new RegExp(`^${row}\\b`) }).click();
    }

    /**
     * Turns the named wallet event on or off and returns to Home. The event
     * switches stay disabled until the browser allows notifications, so that is
     * granted first, as a person who uses them has done.
     */
    async function setNotificationSwitch(page, name, on) {
        await page.context().grantPermissions(['notifications']);
        await openNotificationSettings(page);
        const sw = page.getByRole('switch', { name, exact: true });
        await expect(sw, `Notification settings have no "${name}" switch`).toBeVisible({ timeout: 30_000 });
        await expect(sw, `the "${name}" switch cannot be used`).toBeEnabled();
        if ((await sw.isChecked()) !== on) await sw.click();
        await expect(sw).toBeChecked({ checked: on });
        await gotoSection(page, 'Home');
    }

    test('raises exactly one in-app toast for the pending payment, and none again when it confirms', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so no pending sighting can reach the notification rail.');
        await collectNotifications(page);
        const { subject, payer, txid, heldBlocks } = await payTheSubject(browser, page);
        await waitForMempoolRow(txid);

        await test.step('CLAIM 1: one "incoming pending" toast, naming the chain and "pending" and neither party', async () => {
            // The user-facing surface first: the toast the operator would see.
            const toast = pendingToast(page);
            await expect(toast, 'no toast appeared for a payment the explorer\'s own '
                + 'mempool already carries. Check the subject\'s NotificationService subscribed to its '
                + 'regtest address (Settings -> Network filter) before blaming the explorer fan-out')
                .toBeVisible({ timeout: FRAME_BUDGET_MS });
            await expect(toast).toContainText(`${PAY_AMOUNT} ${TICK} pending`);
            await expect(toast).toContainText(REGTEST_CHAIN_LABEL);

            // The record behind the surface: exactly one delivery of that kind.
            await expect.poll(async () => receivedKinds(await collected(page)).length,
                { timeout: 30_000, message: 'the rail delivered a different number of "received" '
                    + 'notifications than the one toast on screen' }).toBe(1);
            const [n] = receivedKinds(await collected(page));
            expect(n.kind).toBe('incoming-pending');
            // Privacy (§46.4): no counterparty and no key, but always this payment's amount.
            expect(n.title).toBe(`${PAY_AMOUNT} ${TICK} pending`);
            expect(`${n.title} ${n.body}`).not.toContain(subject);
            expect(`${n.title} ${n.body}`).not.toContain(payer);

            expect(await blocksMined(), 'a block was mined while the miner was parked, so the toast '
                + 'above may have been the confirmation, not the pending sighting').toBe(heldBlocks);
        });

        await test.step('CLAIM 2: the confirmation of the same transaction raises no second "received" notification', async () => {
            await minerRpc('continue_mining', {});
            await waitForValidAction(txid);
            // The explorer's NEW_ACTION for this action has had every chance to
            // arrive: the change detector polls at 5s and the frame is live, so
            // 30s after the action is known indexed is a generous window. The
            // positive control that the confirmed-side frame DOES reach this
            // wallet is the toggle-off test below, where the receipt fires.
            await page.waitForTimeout(30_000);
            const kinds = receivedKinds(await collected(page)).map((n) => n.kind);
            expect(kinds, 'the confirmation was announced on top of the pending notice: one transaction, '
                + 'two "received" notifications').toEqual(['incoming-pending']);
        });
    });

    test('a send to two people names only our own amount as received', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, which has no getUnconfirmed.`);
        await collectNotifications(page);
        const stranger = strangerAddress();
        const { subject, txid, heldBlocks } = await payTheSubject(browser, page, { alsoPay: stranger });
        const sent = await waitForMempoolRow(txid);
        expect(sent.data, 'the payer did not send one version 1 SEND without a memo')
            .toBe(`SEND|1|${TICK}|${OTHER_AMOUNT}|${stranger}|${PAY_AMOUNT}|${subject}`);

        await test.step('the notice names our amount alone', async () => {
            await expect.poll(async () => receivedKinds(await collected(page)).map((n) => n.title),
                { timeout: FRAME_BUDGET_MS, message: 'the notice does not name our amount alone' })
                .toEqual([`${PAY_AMOUNT} ${TICK} pending`]);
        });

        await test.step('the row and the detail count our amount alone', async () => {
            await page.goto('/');
            await unlockAfterReload(page, PASSWORD);
            await gotoSection(page, 'History');
            const row = pendingRowFor(page, txid);
            await expect(row.locator('[data-pending-state]')).toHaveAttribute('data-pending-state', 'seen', { timeout: 120_000 });
            await expectPendingTransfer(page, txid, {
                direction: 'in', amount: PAY_AMOUNT, tick: TICK, destination: subject,
                others: [{ amount: OTHER_AMOUNT, destination: stranger }],
            });
            expect(await blocksMined(), 'a block was mined while the miner was parked').toBe(heldBlocks);
        });
    });

    test('toggle off: the same payment raises nothing while History still shows it pending, and its confirmation still raises a receipt', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so this would pass for the wrong reason.');
        await collectNotifications(page);
        const { txid } = await payTheSubject(browser, page, {
            beforePayment: (p) => setNotificationSwitch(p, 'Incoming pending payments', false),
        });
        await waitForMempoolRow(txid);

        await test.step('CLAIM 3: silent for the whole frame window, with the pending row on screen as the control', async () => {
            await page.waitForTimeout(SILENCE_MS);
            expect(receivedKinds(await collected(page)), 'the rail announced a pending payment with '
                + 'its toggle OFF').toEqual([]);
            // The rail is silent, not broken: the same sighting reached History.
            await gotoSection(page, 'History');
            await expect(pendingRowFor(page, txid), 'the pending row is missing too, so the silence '
                + 'above proves nothing about the toggle').toBeVisible({ timeout: 60_000 });
        });

        await test.step('CLAIM 4 (positive control for CLAIM 2): a payment never announced as pending IS announced when it confirms', async () => {
            await minerRpc('continue_mining', {});
            await waitForValidAction(txid);
            await expect.poll(async () => receivedKinds(await collected(page)).map((n) => n.kind),
                { timeout: FRAME_BUDGET_MS, message: 'no incoming-receipt arrived for the confirmed '
                    + 'payment. This is the confirmed-side branch that reads the explorer\'s '
                    + 'destinations[] (M1.4 / M3.3); before this work it had never fired' })
                .toEqual(['incoming-receipt']);
        });
    });

    test('quiet hours covering now: the same payment raises nothing', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so this would pass for the wrong reason.');
        await collectNotifications(page);
        const { txid } = await payTheSubject(browser, page, {
            beforePayment: async (p) => {
                // A window from an hour ago to two hours from now, in the
                // browser's local time (the wallet reads the quiet-hours
                // clock off the machine it runs on).
                const { start, end } = await p.evaluate(() => {
                    const h = new Date().getHours();
                    const hh = (n) => String(((n % 24) + 24) % 24).padStart(2, '0');
                    return { start: `${hh(h - 1)}:00`, end: `${hh(h + 2)}:00` };
                });
                await openNotificationSettings(p, 'Quiet hours');
                const sw = p.getByRole('switch', { name: 'Pause notifications', exact: true });
                await expect(sw).toBeVisible({ timeout: 30_000 });
                if (!(await sw.isChecked())) await sw.click();
                await expect(sw).toBeChecked();
                // Both times are saved as one record: the first has to be stored
                // before the second is written on top of it.
                await p.locator('#quiet-hours-start').fill(start);
                await expect(p.locator('#quiet-hours-start')).toHaveValue(start);
                await p.locator('#quiet-hours-end').fill(end);
                await expect(p.locator('#quiet-hours-end')).toHaveValue(end);
                await expect(p.locator('#quiet-hours-start')).toHaveValue(start);
                await gotoSection(p, 'Home');
            },
        });
        await waitForMempoolRow(txid);

        await test.step('CLAIM 5: silent for the whole frame window', async () => {
            await page.waitForTimeout(SILENCE_MS);
            expect(receivedKinds(await collected(page)), 'the rail announced a pending payment inside '
                + 'quiet hours').toEqual([]);
            await gotoSection(page, 'History');
            await expect(pendingRowFor(page, txid), 'the pending row is missing too, so the silence '
                + 'above proves nothing about quiet hours').toBeVisible({ timeout: 60_000 });
        });
    });

    /* ───── M4: event sounds ──────────────────────────────────────── */

    // Headless Chromium has no audio device, so "it played" is recorded at the
    // one place every play goes through: HTMLMediaElement.prototype.play. The
    // recorder resolves, so the adapter sees a successful play and nothing
    // else changes. Each entry is the element's src, an absolute URL that ends
    // in the palette file; a play is therefore a POSITIVE fact about which
    // file was asked for, not an absence. Installed as an init script for the
    // same reason as the notification collector above.
    const collectSoundPlays = (page) => page.addInitScript(() => {
        window.__xcSoundPlays = [];
        const proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
        if (!proto) return;
        proto.play = function play() {
            window.__xcSoundPlays.push(String(this.currentSrc || this.src || ''));
            return Promise.resolve();
        };
    });
    const soundPlays = (page) => page.evaluate(() => window.__xcSoundPlays || []);
    const resetSoundPlays = (page) => page.evaluate(() => { window.__xcSoundPlays = []; });
    const FAMILY = 'Incoming pending payments';

    const soundsSwitch = (page) => page.getByRole('switch', { name: 'Play notification sounds', exact: true });
    /** The family's field on the sounds page. Its name ends in the sound it is set to. */
    const soundField = (page) => page.getByRole('button', { name: new RegExp(`^${FAMILY} sound:`) });
    const expectSound = (page, id) => expect(soundField(page), `the family's saved sound is not "${id}"`)
        .toHaveAccessibleName(`${FAMILY} sound: ${SOUND_PALETTE.find((sound) => sound.id === id).label}`);

    /** Opens the family's sound list, taps each sound in turn and goes back. The last one stays. */
    async function pickSounds(page, ...ids) {
        await soundField(page).click();
        for (const id of ids) {
            const choice = page.locator(`[data-settings-choice="${id}"]`).getByRole('button');
            await choice.click();
            await expect(choice).toHaveAttribute('aria-current', 'true');
        }
        await backButton(page).click();
        await expectSound(page, ids.at(-1));
    }

    /**
     * Drives the real Settings screen: master sounds switch, the family's
     * picker, and returns to Home. `pick` is a palette id; pass
     * `enabled: false` AFTER a pick to leave a picked-but-muted record.
     */
    async function setSounds(page, { enabled, pick } = {}) {
        await openNotificationSettings(page, 'Notification sounds');
        const master = soundsSwitch(page);
        await expect(master, 'the sounds page has no master switch').toBeVisible({ timeout: 30_000 });
        if (pick !== undefined) {
            if (!(await master.isChecked())) await master.click();
            await expect(master).toBeChecked();
            await pickSounds(page, pick);
        }
        if (enabled !== undefined && (await master.isChecked()) !== enabled) await master.click();
        if (enabled !== undefined) await expect(master).toBeChecked({ checked: enabled });
        await gotoSection(page, 'Home');
    }

    test('sounds on: the pending toast is accompanied by the picked sound, preview plays it alone, and the pick survives a reload', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so no pending sighting can reach the notification rail.');
        await collectNotifications(page);
        await collectSoundPlays(page);
        const { txid, heldBlocks } = await payTheSubject(browser, page, {
            beforePayment: async (p) => {
                await setSounds(p, { enabled: true, pick: 'chime' });

                await test.step('CLAIM 6: preview plays the picked file with no live event and no toast', async () => {
                    await openNotificationSettings(p, 'Notification sounds');
                    await resetSoundPlays(p);
                    // Picking a sound is its preview (no inner button): go away and back.
                    await pickSounds(p, 'bong', 'chime');
                    await expect.poll(async () => soundPlays(p), { timeout: 10_000, message: 'Picking started no play' })
                        .toHaveLength(2);
                    expect((await soundPlays(p))[1]).toMatch(/\/sounds\/chime\.mp3$/);
                    expect(receivedKinds(await collected(p)), 'preview raised a notification').toEqual([]);
                    await gotoSection(p, 'Home');
                });

                await test.step('CLAIM 7: the pick and the master switch survive a reload (sparse top-level record)', async () => {
                    await p.reload();
                    await unlockAfterReload(p, PASSWORD);
                    await openNotificationSettings(p, 'Notification sounds');
                    await expect(soundsSwitch(p)).toBeChecked();
                    await expectSound(p, 'chime');
                    await gotoSection(p, 'Home');
                    await resetSoundPlays(p);
                });
            },
        });
        await waitForMempoolRow(txid);

        await test.step('CLAIM 8: one toast, one play of the picked file, and never a play without a toast', async () => {
            const toast = pendingToast(page);
            await expect(toast, 'no toast for a payment the explorer\'s mempool carries')
                .toBeVisible({ timeout: FRAME_BUDGET_MS });
            await expect.poll(async () => soundPlays(page), { timeout: 30_000, message: 'the toast showed but no sound play was started' })
                .toHaveLength(1);
            expect((await soundPlays(page))[0]).toMatch(/\/sounds\/chime\.mp3$/);
            const kinds = receivedKinds(await collected(page)).map((n) => n.kind);
            expect(kinds).toEqual(['incoming-pending']);
            expect((await soundPlays(page)).length, 'more plays than notifications: a sound was the sole signal')
                .toBeLessThanOrEqual(kinds.length);
            expect(await blocksMined(), 'a block was mined while the miner was parked').toBe(heldBlocks);
        });
    });

    test('a different pick plays a different file for the next event of that kind', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so no pending sighting can reach the notification rail.');
        await collectNotifications(page);
        await collectSoundPlays(page);
        const { txid } = await payTheSubject(browser, page, {
            beforePayment: async (p) => {
                await setSounds(p, { enabled: true, pick: 'bong' });
                await resetSoundPlays(p);
            },
        });
        await waitForMempoolRow(txid);

        await test.step('CLAIM 9: the play names the newly picked file, not the default', async () => {
            const toast = pendingToast(page);
            await expect(toast).toBeVisible({ timeout: FRAME_BUDGET_MS });
            await expect.poll(async () => soundPlays(page), { timeout: 30_000, message: 'no play after the toast' })
                .toHaveLength(1);
            expect((await soundPlays(page))[0]).toMatch(/\/sounds\/bong\.mp3$/);
        });
    });

    test('master off: the same event still toasts and plays nothing', async ({ browser, page }) => {
        needsMempool();
        test.fixme(!SDK_HAS_UNCONFIRMED, `the web shell pins xchain-sdk@${PINNED_SDK}, whose onAddress `
            + 'drops MEMPOOL_ACTION frames, so no pending sighting can reach the notification rail.');
        await collectNotifications(page);
        await collectSoundPlays(page);
        const { txid } = await payTheSubject(browser, page, {
            beforePayment: async (p) => {
                // Picked first, then muted: the record carries a sound and the
                // master alone is what silences it.
                await setSounds(p, { pick: 'chime' });
                await setSounds(p, { enabled: false });
                await resetSoundPlays(p);
            },
        });
        await waitForMempoolRow(txid);

        await test.step('CLAIM 10: the toast is there, the sound is not', async () => {
            const toast = pendingToast(page);
            await expect(toast, 'the toast itself is missing, so the silence below proves nothing about the master switch')
                .toBeVisible({ timeout: FRAME_BUDGET_MS });
            await page.waitForTimeout(10_000);
            expect(await soundPlays(page), 'a sound played with the master switch OFF').toEqual([]);
            expect(receivedKinds(await collected(page)).map((n) => n.kind)).toEqual(['incoming-pending']);
        });
    });
});
