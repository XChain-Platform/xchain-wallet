// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// M2 acceptance test 3, driven: a transaction whose mempool row NEVER appears
// within the window shows the "not seen by network" warning state, visibly
// distinct from healthy pending, and the warning clears the moment the
// network does report it.
//
// WHY THIS NEEDS A VENUE LEVER. On a regtest stack every node accepts
// everything the wallet broadcasts, so "the network never reported it" is not
// a state a correct send can reach by itself. The decoder is the platform's
// ONLY mempool store (spec I-47): freeze it (`docker pause`) before the
// broadcast and nothing can ever publish a sighting, which is exactly the
// world M2.2's 180s `NETWORK_SEEN_WINDOW_MS` was written for. The miner is
// parked too, so the transaction is genuinely unconfirmed the whole time and
// the row is measured as a pending entry, not a confirmed one the wallet has
// not caught up with. `afterEach` thaws and releases both unconditionally: a
// paused decoder stalls the chain's whole pipeline for every neighbour.
//
// WHY ONE READ IS HELD. The state under test is a network that ANSWERS and does
// not list the send. About 30s into the freeze the explorer stops answering:
// it refuses the mempool read with HTTP 500 DB_ERROR, logged as
// DECODER_MEMPOOL_UNAVAILABLE. The wallet then keeps "awaiting network" on
// purpose, because telling someone a payment was not seen when nobody could be
// asked invites them to pay twice. So for the frozen period only, that one
// refusal is replaced in the page by the healthy answer the same explorer gave
// just before the freeze (`holdMempoolAnswer`). Every other answer reaches the
// page as it is, and CLAIM 4 runs on real reads only.
//
// WHY THE CLAIMS ARE SHAPED THIS WAY.
//   - CLAIM 1 pins the HEALTHY look first (state `awaiting-network`, no
//     warning glyph), so CLAIM 3's "distinct" is measured against a real
//     rendering of the other state on the same row, not against the copy.
//   - CLAIM 2 is the control that keeps this from passing for the wrong
//     reason: the explorer's own mempool must carry NOTHING for the txid, and
//     the explorer must not know the transaction at all. Before the SDK repin
//     every healthy send reached `not-seen` after 180s (frontier row 26), and
//     a test without this control would have certified that defect as the
//     feature.
//   - CLAIM 3 is the acceptance test: the same row flips to `not-seen`, wears
//     the warning, and the detail page names it.
//     The explorer's mempool may refuse the control read by then, so the
//     control also proves the decoder never left the freeze.
//   - CLAIM 4 drops the stand-in, thaws the decoder and proves the warning is
//     a report, not a verdict: once the network catches up, the SAME entry
//     confirms and no pending row is left behind.
//
// WHY THE PRICE IS CHECKED FIRST. The venue's price keeper (global setup)
// re-seeds the oracle price when its margin gets thin, and its settle step
// mines one block, which the miner hold does not prevent (`pause_mining` stops
// IDLE mining, not `generate_blocks`). A frozen decoder does not hide that
// block: once the window has passed the wallet asks the encoder about the
// transaction, learns its block, and rightly says "confirmed". So the window
// starts only with enough price life left for the keeper to stay quiet
// (`waitForQuietKeeper`). The block count is still RECORDED as an annotation,
// so a red run shows whether something else mined.
//
// RUN IT (the venue is workers:1 and SHARED; check for a neighbour first):
//   cd test/e2e && XC_REGTEST_COIN=RLTC XC_REGTEST_SSH_HOST=<regtest host> \
//       npx playwright test --config=playwright.regtest.config.js \
//       tests/history/not-seen.regtest.spec.js

import { createWallet, expect, gotoSection, mainButton, test } from '../../fixtures/wallet.js';
import {
    approveAndGetTxid,
    blocksMined,
    chainHistoryRow,
    confirmedRowFor,
    decoderControl,
    decoderIsFrozen,
    historyRowFor,
    historyRows,
    holdMempoolAnswer,
    mempoolReadingFor,
    mempoolRowFor,
    pendingRowFor,
    pickAssetByChainAndTick,
} from '../../fixtures/pendingHistory.js';
import {
    expectConfirmModal,
    fundAddress,
    minerRpc,
    mintXchain,
    readReceiveAddress,
    REGTEST_CHAIN_ID,
    REGTEST_CHAIN_LABEL,
    REGTEST_DESTINATION,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    openFromAddress,
    searchHistory,
    backToHistoryList,
    seedPrices,
} from '../../fixtures/regtest.js';
import { MIN_SEED_MARGIN_SECONDS } from '../../fixtures/priceSeed.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
/** Native coin, to pay miner fees for the mint and the send. */
const FUNDING = 1;
const MINT_AMOUNT = 500;
const SEND_AMOUNT = '25';
const TICK = 'XCHAIN';

/**
 * M2.2's window, as shipped (`NETWORK_SEEN_WINDOW_MS`), plus one History poll
 * (60s) for the re-render that notices it expired. The third poll normally
 * lands just past the window, which leaves the rest as slack. Deliberately
 * NOT read from the source: the acceptance test is about the constant the
 * user experiences, and importing it would let a change to the constant
 * silently re-tune the test that is supposed to notice.
 */
const NOT_SEEN_BUDGET_MS = 240_000;

/** What the row says in each state, from the en table; asserted as text the user reads. */
const HEALTHY_LABEL = 'awaiting network';
const WARNING_LABEL = 'not seen by network';
const WARNING_GLYPH = '⚠';

/** How long the miner stays parked at most: the wait for the warning, plus the send and the detail page. */
const HELD_SECONDS = NOT_SEEN_BUDGET_MS / 1000 + 60;

/**
 * Waits until the price keeper has no reason to mine for `HELD_SECONDS`.
 * `seedPrices` re-seeds a thin margin itself, so this ends at the latest when
 * the current margin runs down to that point.
 */
async function waitForQuietKeeper() {
    const needed = MIN_SEED_MARGIN_SECONDS + HELD_SECONDS;
    await expect.poll(async () => {
        const price = await seedPrices();
        return price.seeded ? needed : price.marginSeconds ?? needed;
    }, {
        message: 'the venue price never had enough life left to keep the price keeper from mining '
            + 'into the window',
        intervals: [10_000],
        timeout: (HELD_SECONDS + 120) * 1000,
    }).toBeGreaterThanOrEqual(needed);
}

async function reloadToHome(page) {
    await page.goto('/');
    await unlockAfterReload(page, PASSWORD);
}

test.describe(`A send the network never reports, on ${REGTEST_CHAIN_LABEL} regtest`, () => {
    // Fund + mint (mined), then a 180s window held deliberately still, then a
    // decoder poll (60s) and a confirmation. The long pole is the window.
    test.setTimeout(1_800_000);
    test.use({ actionTimeout: 30_000 });

    // The most important lines in the file: a frozen decoder or a parked
    // miner left behind by a failed run breaks every neighbour on the venue
    // with nothing in their logs naming this spec.
    test.afterEach(async () => {
        await decoderControl('unpause').catch(() => {});
        await minerRpc('continue_mining', {}).catch(() => {});
    });

    test('shows the "not seen by network" warning, distinct from healthy pending, and clears it once the network catches up', async ({ page }) => {
        let own;
        let sendTxid;
        let heldBlocks;
        let held;
        let sentAt;

        // The venue lever this test needs is `docker pause` on the decoder over
        // the venue ssh key. A venue whose key is gated to other commands
        // refuses it by name, and no wallet behaviour can be measured there.
        // `unpause` is the probe because on a running decoder it changes
        // nothing (decoderControl treats "is not paused" as success).
        const leverRefusal = await decoderControl('unpause')
            .then(() => '', (err) => String(err?.message || err));
        test.skip(/command refused/.test(leverRefusal),
            `the venue ssh key cannot pause the decoder (${leverRefusal.trim()}), so no send can `
            + 'be held unreported. Allow `docker pause` and `docker unpause` of the regtest '
            + 'decoder containers in the venue gate to run this test.');

        await test.step(`onboard onto ${REGTEST_CHAIN_LABEL} regtest, fund, and mint ${TICK}`, async () => {
            await createWallet(page, { password: PASSWORD });
            await switchToRegtest(page, PASSWORD);
            own = await readReceiveAddress(page);
            expect(own, 'the throwaway destination is this wallet\'s own address')
                .not.toBe(REGTEST_DESTINATION);
            await fundAddress(own, FUNDING);
            await reloadToHome(page);
            // Mined BEFORE anything is held: the send spends the mint's change.
            await mintXchain(page, MINT_AMOUNT);
            await waitForTokenBalance(own, TICK, MINT_AMOUNT);
            await waitForQuietKeeper();
            await reloadToHome(page);
        });

        await test.step('park the miner and freeze the decoder, so nothing can report or confirm the send', async () => {
            await minerRpc('pause_mining', {});
            const status = await minerRpc('status', {});
            expect(status?.mining_paused, 'the venue miner did not accept pause_mining').toBe(true);
            heldBlocks = await blocksMined();
            held = await holdMempoolAnswer(page, own);
            await decoderControl('pause');
        });

        await test.step(`send ${SEND_AMOUNT} ${TICK} into a network that cannot report it`, async () => {
            await gotoSection(page, 'Send');
            await pickAssetByChainAndTick(page, TICK, REGTEST_CHAIN_ID, TICK);
            await expect(await openFromAddress(page.getByRole('main'))).toHaveValue(own);
            await fieldByLabel(page, 'To').fill(REGTEST_DESTINATION);
            await page.getByRole('textbox', { name: `Amount (${TICK})` }).fill(SEND_AMOUNT);
            await mainButton(page, 'Send').click();
            await expectConfirmModal(page, 'this action', 30_000);
            sendTxid = await approveAndGetTxid(page);
            sentAt = Date.now();
            await page.getByRole('button', { name: 'View in history' }).click();
        });

        await test.step('CLAIM 1: right after broadcast the row is HEALTHY pending: "awaiting network", no warning', async () => {
            const row = pendingRowFor(page, sendTxid);
            await expect(row, 'no pending History row for the send under the DEFAULT filters')
                .toBeVisible({ timeout: 60_000 });
            const state = row.locator('[data-pending-state]');
            await expect(state, 'a freshly broadcast send is not in the awaiting-network state')
                .toHaveAttribute('data-pending-state', 'awaiting-network');
            await expect(state, 'the healthy pending label does not read as awaiting the network')
                .toContainText(HEALTHY_LABEL);
            await expect(state, 'a healthy pending row is wearing the warning glyph, so the '
                + 'warning state would not be distinct from it')
                .not.toContainText(WARNING_GLYPH);
        });

        await test.step('CLAIM 2 (control): the network really has not reported it', async () => {
            // The venue's half of "never appears". If a row IS here, the
            // decoder was not actually frozen and CLAIM 3 would be measuring
            // the wallet's clock against a sighting it should have consumed.
            expect(await mempoolRowFor(sendTxid), 'the explorer\'s mempool carries the send, so the '
                + 'decoder was not frozen and this run cannot produce a transaction the network never '
                + 'reported').toBeNull();
            expect(await historyRowFor(own, sendTxid), 'the explorer\'s history already carries the '
                + 'send, so it was decoded and indexed under a decoder that was supposed to be frozen')
                .toBeNull();
            expect(await decoderIsFrozen(), 'the decoder is running, so it can still report the send')
                .toBe(true);
        });

        await test.step('CLAIM 3: after the window, the SAME row shows the "not seen by network" warning, and the detail page names it', async () => {
            const row = pendingRowFor(page, sendTxid);
            const state = row.locator('[data-pending-state]');
            await expect(state, 'the row never reached the not-seen state after the 180s window: '
                + 'either the window is not timed from the broadcast, or the state never re-renders '
                + 'without a network event')
                .toHaveAttribute('data-pending-state', 'not-seen', { timeout: NOT_SEEN_BUDGET_MS });
            test.info().annotations.push({
                type: 'not-seen-after',
                description: `${Math.round((Date.now() - sentAt) / 1000)}s after the wallet showed the `
                    + `transaction id, ${held.standIns()} refused mempool read(s) answered by the stand-in`,
            });

            // Distinct in what the user reads, not only in a data attribute.
            await expect(state, 'the not-seen row does not say so').toContainText(WARNING_LABEL);
            await expect(state, 'the not-seen row does not wear the warning glyph, so it cannot be '
                + 'picked out of a list without reading it').toContainText(WARNING_GLYPH);
            await expect(state, 'the not-seen row still reads as healthy pending')
                .not.toContainText(HEALTHY_LABEL);

            // Still nothing reported: the state was reached by the clock, which
            // is the only honest way to reach it.
            expect(await mempoolReadingFor(sendTxid), 'a mempool row appeared during the window, so the '
                + 'not-seen state was not reached on a transaction the network never reported')
                .not.toBe('listed');
            expect(held.reported(sendTxid), 'the explorer listed the send to the page during the window')
                .toBe(false);
            expect(await decoderIsFrozen(), 'the decoder did not stay frozen for the whole window, so '
                + 'the network could have reported the send').toBe(true);
            expect(held.standIns(), 'the explorer never refused the page\'s mempool read, so the '
                + 'stand-in was not used. If the explorer now answers under a frozen decoder, remove '
                + 'the stand-in').toBeGreaterThan(0);
            expect(await historyRowFor(own, sendTxid), 'the explorer indexed the send during the '
                + 'window, so the decoder was not frozen for the whole of it').toBeNull();
            // Recorded, not asserted: see the file header.
            const strayBlocks = (await blocksMined()) - heldBlocks;
            test.info().annotations.push({
                type: 'chain-during-window',
                description: strayBlocks === 0
                    ? 'the chain stayed still for the whole window'
                    : `${strayBlocks} block(s) were generated during the window; `
                        + 'the frozen decoder saw none of them',
            });

            // Exactly one row for the transaction: a warning state that
            // duplicated the entry would also be "visible".
            await searchHistory(page, sendTxid);
            await expect(historyRows(page), 'the not-seen transaction has more than one History row')
                .toHaveCount(1, { timeout: 30_000 });

            // Drill in: the action detail carries the same verdict.
            await pendingRowFor(page, sendTxid).getByRole('button').first().click();
            // The one reader of the state on this page is the status bar's
            // Confirmed step (operator rulings 2026-11-13: the bar alone
            // carries the pending state, and Details has no second timeline).
            const bar = page.getByRole('list', { name: 'Transaction Status' });
            await expect(bar, 'the detail page has no status bar').toBeVisible({ timeout: 30_000 });
            await expect(bar.locator('li[data-step="confirmed"]'),
                'the status bar does not mark the not-seen state').toHaveAttribute('data-state', 'warn');
            await expect(bar.locator('li[data-step="confirmed"]'),
                'the status bar does not name the not-seen state').toContainText('Not Seen');
            // Details repeats no status timeline (operator ruling 2026-11-13):
            // the bar is the one reader of the state on this page.
            await page.getByRole('tab', { name: 'Details' }).click();
            await expect(fieldByLabel(page, 'Transaction status'),
                'Details still draws a second status timeline')
                .toHaveCount(0);
            await backToHistoryList(page);
        });

        await test.step('CLAIM 4: once the network catches up, the warning clears and the SAME entry confirms', async () => {
            // Real reads only from here: the stand-in goes before the thaw.
            await held.release();
            const standIns = held.standIns();

            // Thaw the decoder and release the chain. Whether the decoder's
            // next poll reports the transaction from the node's mempool first
            // or decodes it straight out of a block (a stray keeper block may
            // already hold it), the wallet's row must end up as the one
            // confirmed entry with no warning left behind. The intermediate
            // `seen` state is the lifecycle spec's claim, not this one's.
            await decoderControl('unpause');
            await minerRpc('continue_mining', {});
            await waitForValidAction(sendTxid);
            const chainRow = await chainHistoryRow(own, sendTxid);
            expect(Number(chainRow.block_index)).toBeGreaterThan(0);

            await searchHistory(page, sendTxid);
            await expect(pendingRowFor(page, sendTxid),
                'the pending entry is STILL in the list after its transaction confirmed')
                .toHaveCount(0, { timeout: 120_000 });
            await expect(confirmedRowFor(page, chainRow.action_index, own),
                `no confirmed History row for action ${chainRow.action_index}`)
                .toBeVisible({ timeout: 60_000 });
            await expect(historyRows(page), 'more than one row for the transaction after confirming')
                .toHaveCount(1);

            expect(held.standIns(), 'the stand-in still answered a read after it was removed')
                .toBe(standIns);
            expect(held.realAnswers(), 'the page got no healthy mempool answer from the explorer after '
                + 'the stand-in was removed, so the warning did not clear on real reads')
                .toBeGreaterThan(0);
        });
    });
});
