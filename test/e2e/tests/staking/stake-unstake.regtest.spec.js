// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Coverage-map Staking row: the OTHER half of the validator lifecycle,
// driven from the wallet against a real regtest chain.
//
// Session 4 already proved a full validator STAKE end to end (form -> sign
// -> broadcast -> VALID index -> lock -> ACTIVE stake). Session 6 then tried
// UNSTAKE and hit: a PARTIAL unstake (20 of 50) carries the mandatory
// 64-hex signing pubkey plus an AMOUNT field, tips the OP_RETURN payload past
// the point a bare full sweep sits at, and the encoder's non-base58 chunk
// lane crashed with "Non-base58 character at XChainEncoder.prepareData:293".
// That bug closed 2026-07-25. This spec is the re-drive: not a new
// capability to build, but the question "does UNSTAKE broadcast now that the
// encoder is fixed" answered against a live chain.
//
// FOUR VENUE FACTS ARE BAKED IN:
//
// 1. THE FAILING SHAPE, NOT THE SAFE ONE. StakingActionForm keeps the wire
//    byte-identical to legacy for a full-balance unstake (VERSION|PUBKEY, no
//    AMOUNT) and only emits AMOUNT for a STRICT PARTIAL. A full sweep would
// dodge by construction and prove nothing about the fix; this spec
//    deliberately unstakes LESS than the full stake so the broadcast carries
//    the exact AMOUNT-bearing wire that crashed before.
//
// 2. ACTIVATION IS A REAL 6-BLOCK DELAY, ON BOTH ENDS. UNSTAKE and STAKE-v2
//    (top-up) both read `getActiveStakeByPubkey(pubkey, blockIndex)`
//    server-side, which requires `activation_block <= blockIndex` - an
//    UNSTAKE attempted before the stake activates fails
//    `invalid: SIGNING_PUBKEY (no active stake...)` for a reason that has
//    nothing to do with the encoder. This spec mines past BTC's
//    ACTIVATION_DELAY_BLOCKS (6) before attempting either.
//
// 3. ASSERTIONS READ THE EXPLORER, NOT THE SCREEN. "Unstake broadcast" is
//    the wallet reporting on itself. The UNSTAKE action's own chain status,
//    its wire (tx_data) and the `stakes` table's synthetic residual row are
//    the chain reporting on the wallet.
//
// 4. THE FALSIFICATION IS THE SAME REAL UNSTAKE, WITH THE ENCODER'S ANSWER
//    FAKED. Source is never touched (the running build is a shared static
//    `vite preview`, so an unrebuilt source edit would be a no-op fixture
//    anyway); `failBroadcast` intercepts the encoder's `broadcast_tx` call
//    the same way `confirm-broadcast.regtest.spec.js` proves Send's
//    permanent-failure classification. Here it proves the confirm surface
// would NOT have quietly reported an -style encoder crash as a
//    success, before the same inputs are sent for real.

import { createWallet, expect, openPaletteCommand, test } from '../../fixtures/wallet.js';
import { newSigningKey } from '../../fixtures/signingKey.js';
import {
    ENCODER_URL,
    EXPLORER_URL,
    REGTEST_COIN,
    approveConfirm as approveConfirmBounded,
    expectConfirmModal,
    failBroadcast,
    fundAddress,
    healVenueClock,
    mintXchain,
    nudgeChain,
    readReceiveAddress,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    openFromAddress,
    approveConfirm as approveWhenReady,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
const FUNDING_BTC = 0.01;
const MINT_XCHAIN = 300;

const STAKE_AMOUNT = '100';
const UNSTAKE_PARTIAL = '30';
// The faked-failure attempt unstakes a different amount. The encoder refuses a
// byte-identical rebuild for five minutes, and after a faked rejection the
// inputs are still unspent, so the real attempt has to be a different transaction.
const UNSTAKE_FAKED = '25';
const TOPUP_AMOUNT = '20';

/** A fresh Ed25519 signing key. A new-key STAKE is VALID only with a KEY_PROOF
 * signed by that key, so the spec keeps the secret for the form's proof step. */
let signingSeed = '';
function newSigningPubkey() {
    const key = newSigningKey();
    signingSeed = key.seed;
    return key.pubkey;
}

async function explorerJson(path) {
    const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/${path}`, {
        signal: AbortSignal.timeout(15_000),
    });
    return res.json();
}

/** Every `stakes` row (STAKE originals, top-ups, and UNSTAKE's synthetic
 * residual rows) for `address`, whatever pubkey they carry. */
async function stakesForSource(address) {
    const body = await explorerJson(`stakes/${address}/source`);
    return Array.isArray(body) ? body : (Array.isArray(body?.data) ? body.data : []);
}

/** The wallet's shared confirm surface, used by every action form. */
async function approveConfirm(page) {
    const confirm = page.getByTestId('confirm-modal');
    await expect(confirm).toBeVisible({ timeout: 60_000 });
    const password = fieldByLabel(page, 'Password');
    if (await password.count() > 0 && await password.isVisible()) await password.fill(PASSWORD);
    await approveWhenReady(page);
}

/** Navigates through the wallet menu, the way a returning user reaches
 * anything that is not one of the four primary tabs. Staking is not a nav
 * destination at any width; it hangs off Home's secondary actions
 * and off the palette, so the palette is what works identically in every
 * shell. */

/** The txid off a form's done screen: StakeForm and StakingActionForm both
 * end on one summary line and a single Txid `<dl>` row. */
async function readDoneTxid(page) {
    const value = page.getByRole('main').locator('dl dd').first();
    await expect(value).toBeVisible({ timeout: 30_000 });
    const txid = (await value.innerText()).trim();
    expect(txid, 'the done screen names a real txid').toMatch(/^[0-9a-f]{64}$/);
    return txid;
}

function amountField(scope) {
    return scope.getByRole('textbox', { name: /^Amount/ });
}

/** Mines (paced by `nudgeChain`, never outrunning the indexer) until the
 * INDEXER's own processed height reaches `target` - i.e. past a stake's
 * `activation_block`.
 *
 * MEASURED, not assumed: this waits on `last_block`, not `chain_tip` or
 * `decoder_tip`. Both of those can sit blocks ahead of what the indexer has
 * processed (on 2026-10-17 `decoder_tip` read 1331 while `last_block` read
 * 1327, one short of the stake's activation block 1328). Stake Detail resolves
 * a stake's activation against `last_block` through the wallet's indexer
 * watermark, and the preflight dry run reads indexer state too, so a stake
 * opened before `last_block` clears the bar shows "Nothing staked" with every
 * action disabled. */
async function mineToHeight(target, timeoutMs = 240_000) {
    const deadline = Date.now() + timeoutMs;
    let tip = null;
    let indexed = null;
    while (Date.now() < deadline) {
        const status = await explorerJson('status').catch(() => null);
        tip = Number(status?.chain_tip?.[REGTEST_COIN]);
        indexed = Number(status?.last_block?.[REGTEST_COIN]);
        if (Number.isFinite(indexed) && indexed >= target) return indexed;
        if (!Number.isFinite(tip) || tip < target) await nudgeChain();
        await new Promise((r) => setTimeout(r, 1_500));
    }
    throw new Error(`indexer never reached ${target} (chain tip ${tip}, indexed ${indexed})`);
}

/** Polls `fetchFn` (mining while it waits) until `predicate` accepts. */
async function waitForCondition(fetchFn, predicate, what, timeoutMs = 120_000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        try {
            last = await fetchFn();
            if (predicate(last)) return last;
        } catch { /* transient while a block lands */ }
        await nudgeChain();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`${what} never observed; last=${JSON.stringify(last)}`);
}

test.describe('STAKE -> UNSTAKE lifecycle on regtest (partial unstake, re-driven against the fixed encoder)', () => {
    // The regtest config bounds `expect` but leaves ACTION timeouts unbounded, so
    // a click on a locator that never appears would hang until the whole test
    // times out and report nothing useful. Bounded here, spec-locally.
    test.use({ actionTimeout: 30_000 });

    // Onboarding, funding, a mint, THREE signed actions (STAKE, a deliberately
    // failed UNSTAKE, the real UNSTAKE) plus a top-up, and two rounds of
    // mining past a 6-block activation delay on a shared venue. Sized well
    // above the DEPLOY+EXECUTE spec's 25 minutes for the extra round trips.
    test.setTimeout(1_800_000);

    // BITCOIN BY DESIGN, IN THE PRODUCT, NOT JUST IN THIS SPEC. Staking is
    // BTC-only at launch: `flows/stakingQueries.js` says so in its own comment
    // and its callers resolve a BTC chain through `useBtcAddressesPresent`
    // before querying, and `flows/stakeAction.js` carries the same note. So on
    // Litecoin there is no staking surface to drive and a red here would be a
    // defect report against the wallet for honouring its own launch scope.
    // Skipped rather than converted or `fixme`d. Row 32 drove this green on
    // Bitcoin; it stays the record, and this guard is what keeps that record
    // from reading as a failure on every other chain.
    test.beforeEach(() => {
        test.skip(REGTEST_COIN !== 'RBTC',
            `staking is BTC-only at launch (flows/stakingQueries.js); ${REGTEST_COIN} has no staking surface `
            + 'to drive');
    });

    test.beforeAll(async () => {
        // Heal the shared node's clock before trusting it. Other suites on this
        // venue jump mocktime to cross deadlines, and a killed run never reaches
        // the teardown that would undo it - so the next suite inherits whatever
        // clock was left behind. `healVenueClock` releases the node back to real
        // time when that is safe and only pins when the chain sits in the
        // future; the old unconditional tip+5 pin here was itself the ratchet
        // that walked this venue five hours behind wall time.
        await healVenueClock();
    });

    test('a stake activates, a partial UNSTAKE broadcasts valid, and a same-key top-up broadcasts as VERSION 2', async ({ page }) => {
        let staker;
        let pubkey;
        let stakeAction;
        let unstakeAction;

        await test.step('onboard onto regtest, fund, and mint XCHAIN', async () => {
            await createWallet(page, { password: PASSWORD });
            await switchToRegtest(page, PASSWORD);

            staker = await readReceiveAddress(page);
            // One retry: the utxo-tracker view can lag the mined block on the
            // shared venue, and funding is setup, not the claim under test.
            try {
                await fundAddress(staker, FUNDING_BTC);
            } catch {
                await nudgeChain();
                await fundAddress(staker, FUNDING_BTC);
            }

            // Balances are fetched per chain on mount, so a reload is the cheapest
            // way to make the freshly-confirmed UTXO visible to the forms.
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            // Capability staking debits AMOUNT straight out of the XCHAIN balance
            // (no separate gas concept, unlike a contract EXECUTE), so this only
            // has to cover STAKE_AMOUNT + TOPUP_AMOUNT with margin.
            await mintXchain(page, MINT_XCHAIN);
            await waitForTokenBalance(staker, 'XCHAIN', MINT_XCHAIN);

            await page.reload();
            await unlockAfterReload(page, PASSWORD);
        });

        await test.step('stake XCHAIN under a fresh signing pubkey', async () => {
            pubkey = newSigningPubkey();

            await openPaletteCommand(page, 'Staking');
            const newStakeBtn = page.getByRole('button', { name: 'New Stake', exact: true });
            await expect(newStakeBtn).toBeVisible({ timeout: 30_000 });
            await newStakeBtn.click();

            // Bitcoin is the only chain with an address, so StakeNew skips its
            // inline network step and lands straight on StakeForm.
            const validatorOption = page.getByRole('button', { name: /^Validator staking/ });
            await expect(validatorOption).toBeVisible({ timeout: 30_000 });
            await validatorOption.click();

            const main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Signing public key'))
                .toBeVisible({ timeout: 30_000 });

            // The address that will sign must be the one that was funded and
            // minted to: the form resolves its own source from wallet state.
            expect(await (await openFromAddress(main)).inputValue(),
                'the stake form signs with the funded address').toBe(staker);

            await fieldByLabel(main, 'Signing public key').fill(pubkey);
            await fieldByLabel(main, 'Signing key secret').fill(signingSeed);
            // Auto-detect (new-vs-topup) is what StakeForm actually gates the
            // wire's VERSION on; wait for it rather than trusting the radio's
            // default, so a detection regression would fail HERE, not silently
            // stake the wrong VERSION.
            await expect(main.getByText('✓ No existing stake for this public key. New stake is selected.'))
                .toBeVisible({ timeout: 30_000 });

            await amountField(main).fill(STAKE_AMOUNT);
            await main.getByRole('button', { name: 'Stake', exact: true }).click();
            await approveConfirm(page);

            await expect(main.getByText(/Stake broadcast\./)).toBeVisible({ timeout: 120_000 });
            const txid = await readDoneTxid(page);

            stakeAction = await waitForValidAction(txid);
            expect(stakeAction.action).toBe('STAKE');
            expect(Number(stakeAction.version), 'a fresh pubkey stakes as VERSION 1').toBe(1);
            expect(stakeAction.source, 'staked by the funded address').toBe(staker);
            expect(String(stakeAction.signing_pubkey).toLowerCase()).toBe(pubkey);
            expect(Number(stakeAction.amount)).toBeCloseTo(Number(STAKE_AMOUNT), 8);
            expect(Number(stakeAction.activation_block), 'the chain assigned a real activation block')
                .toBeGreaterThan(Number(stakeAction.block_index));
        });

        await test.step('mine past the 6-block BTC activation delay', async () => {
            // UNSTAKE and STAKE-v2 both gate on `activation_block <= blockIndex`
            // server-side (getActiveStakeByPubkey); attempting either before this
            // point fails on stake-ownership grounds that have nothing to do with
            // the encoder, which would make this spec's verdict ambiguous. +3 for
            // margin on top of the indexer-height fix in `mineToHeight` itself.
            await mineToHeight(Number(stakeAction.activation_block) + 3);
        });

        await test.step('FALSIFY: a permanent broadcast failure on UNSTAKE surfaces as an error, never a silent success', async () => {
            await openPaletteCommand(page, 'Staking');
            // Each stake row is a native button inside its own list item, named
            // for the position, its amount and its owner.
            const row = page.getByRole('button', { name: /^Open Validator stake, / });
            await expect(row).toBeVisible({ timeout: 60_000 });
            await row.click();

            // The stake's actions are a list of action rows, each named by its
            // title and description ("Unstake Start the cooldown...").
            const unstakeBtn = page.getByRole('list', { name: 'Stake actions' })
                .getByRole('button', { name: /^Unstake\b/ });
            await expect(unstakeBtn).toBeVisible({ timeout: 30_000 });
            await expect(unstakeBtn).toBeEnabled();
            await unstakeBtn.click();

            const main = page.getByRole('main');
            // Prefilled from the stake this address owns; asserting it is the
            // same guard as the STAKE step's From check.
            await expect(fieldByLabel(main, 'Signing public key'))
                .toHaveValue(pubkey, { timeout: 30_000 });

            // The encoder is faked from here, deliberately breaking the ONLY
            // thing this spec's "it broadcasts" claim depends on: the network's
            // answer. Everything upstream (compose, tamper-check, signature) is
            // still real, exactly as `failBroadcast`'s own contract promises.
            await failBroadcast(page, 'permanent');

            await amountField(main).fill(UNSTAKE_FAKED);
            await main.getByRole('button', { name: 'Unstake', exact: true }).click();

            const confirm = await expectConfirmModal(page, 'the (faked-failure) partial UNSTAKE');
            const password = fieldByLabel(page, 'Password');
            if (await password.count() > 0 && await password.isVisible()) await password.fill(PASSWORD);
            await approveConfirmBounded(page, 'the (faked-failure) partial UNSTAKE');

            // RED, on purpose: the happy-path assertions two steps below
            // (success text, `waitForValidAction`) would fail exactly like this
            // if the fix regressed. Proving they CAN fail is what makes them
            // meaningful when they pass for real.
            //
            // MEASURED (not the guess this spec started with): a permanent
            // broadcast rejection does NOT leave the confirm modal open with a
            // `confirm-error` panel - useConfirmAction's 'error' phase resolves
            // through `openConfirmScreen`'s own catch, which closes the confirm
            // screen and returns the PLAIN FORM with the failure surfaced as a
            // StatusMessage `role="alert"`. The injected node reason
            // (bad-txns-inputs-missingorspent) is a spend conflict, so the wallet
            // says a coin was already used and nothing was sent. That is the
            // permanent verdict this step injects, as opposed to the queued
            // "Signed. Not broadcast yet." a transient failure earns.
            await expect(confirm).toHaveCount(0, { timeout: 120_000 });
            const err = main.getByRole('alert');
            await expect(err).toBeVisible({ timeout: 30_000 });
            await expect(err, 'the spent-input rejection was not reported as a coin conflict')
                .toContainText('One of the coins this transaction spends was already used by another '
                    + 'transaction. Nothing was sent.');
            await expect(page.getByText('Signed. Not broadcast yet.'),
                'a permanent rejection was presented as a queued retry').toHaveCount(0);
            await expect(page.getByText(/Unstake broadcast\./)).toHaveCount(0);

            // Restore: drop the fake encoder answer. The plain form's own state
            // (amount, pubkey) survives the round trip untouched.
            await page.unroute(`${ENCODER_URL}/**`);
        });

        await test.step('the real partial UNSTAKE broadcasts and indexes valid', async () => {
            const main = page.getByRole('main');
            // The refusal returned to the plain form with state intact; re-assert
            // rather than trust it, since a regression here would silently
            // unstake the wrong amount. Then set the real amount.
            await expect(amountField(main)).toHaveValue(UNSTAKE_FAKED);
            await amountField(main).fill(UNSTAKE_PARTIAL);
            await main.getByRole('button', { name: 'Unstake', exact: true }).click();
            await expectConfirmModal(page, 'the real partial UNSTAKE');
            const realPassword = fieldByLabel(page, 'Password');
            if (await realPassword.count() > 0 && await realPassword.isVisible()) await realPassword.fill(PASSWORD);
            await approveConfirmBounded(page, 'the real partial UNSTAKE');

            await expect(main.getByText(/Unstake broadcast\./)).toBeVisible({ timeout: 120_000 });
            const txid = await readDoneTxid(page);

            unstakeAction = await waitForValidAction(txid);
            expect(unstakeAction.action).toBe('UNSTAKE');
            expect(unstakeAction.source).toBe(staker);
            expect(String(unstakeAction.signing_pubkey).toLowerCase()).toBe(pubkey);
            expect(Number(unstakeAction.amount)).toBeCloseTo(Number(UNSTAKE_PARTIAL), 8);
            expect(Number(unstakeAction.cooldown_end_block),
                'a cooldown window was assigned').toBeGreaterThan(Number(unstakeAction.block_index));

            // The exact wire-format claim this row exists to re-test.
            // broke on the AMOUNT-bearing lane specifically: a full sweep stays
            // legacy-short (UNSTAKE|0|<pubkey>, 3 segments) and would never have
            // hit the P2SH chunk lane; a strict partial adds AMOUNT (4 segments)
            // and is the shape that crashed before.
            expect(String(unstakeAction.tx_data).split('|').length,
                'a partial UNSTAKE carries AMOUNT on the wire (UNSTAKE|0|<pubkey>|<amount>)')
                .toBe(4);

            // Read the RESULT off the chain, not off the screen: unstake.js's
            // own docstring promises the residual re-stakes as a synthetic
            // VERSION-2 row keyed by this UNSTAKE's own action_index.
            const rows = await waitForCondition(
                () => stakesForSource(staker),
                (list) => list.some((r) => Number(r.action_index) === Number(unstakeAction.action_index)),
                'the synthetic residual stake row for the partial unstake');

            const residual = rows.find((r) => Number(r.action_index) === Number(unstakeAction.action_index));
            expect(residual, 'a residual stake row exists for this UNSTAKE').toBeTruthy();
            expect(residual.status).toBe('valid');
            expect(Number(residual.version), 'the residual re-stake rides as VERSION 2 (top-up)').toBe(2);
            expect(String(residual.signing_pubkey).toLowerCase()).toBe(pubkey);
            expect(Number(residual.amount),
                'residual = original stake - the partial unstake amount')
                .toBeCloseTo(Number(STAKE_AMOUNT) - Number(UNSTAKE_PARTIAL), 8);

            const original = rows.find((r) => Number(r.action_index) === Number(stakeAction.action_index));
            expect(original, 'the original stake row is still present').toBeTruthy();
            expect(Number(original.deactivation_block),
                'the swept original row now carries a real deactivation block')
                .toBeGreaterThan(Number(unstakeAction.block_index));
        });

        await test.step('Top-up mode: staking again under the SAME pubkey broadcasts as VERSION 2', async () => {
            await openPaletteCommand(page, 'Staking');
            const newStakeBtn = page.getByRole('button', { name: 'New Stake', exact: true });
            await expect(newStakeBtn).toBeVisible({ timeout: 30_000 });
            await newStakeBtn.click();

            const validatorOption = page.getByRole('button', { name: /^Validator staking/ });
            await expect(validatorOption).toBeVisible({ timeout: 30_000 });
            await validatorOption.click();

            const main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Signing public key'))
                .toBeVisible({ timeout: 30_000 });
            await fieldByLabel(main, 'Signing public key').fill(pubkey);

            // The original stake (still active) plus the just-unstaked residual
            // both carry this pubkey, so detection must find SOME active row and
            // default to top-up rather than "already in use".
            await expect(main.getByText(/Existing stake found; defaulting to Top up\./))
                .toBeVisible({ timeout: 30_000 });

            await amountField(main).fill(TOPUP_AMOUNT);
            await main.getByRole('button', { name: 'Stake', exact: true }).click();
            await approveConfirm(page);

            await expect(main.getByText(/Stake broadcast\./)).toBeVisible({ timeout: 120_000 });
            const txid = await readDoneTxid(page);

            const topupAction = await waitForValidAction(txid);
            expect(topupAction.action).toBe('STAKE');
            expect(Number(topupAction.version), 'staking a key already in use rides as VERSION 2').toBe(2);
            expect(topupAction.source).toBe(staker);
            expect(String(topupAction.signing_pubkey).toLowerCase()).toBe(pubkey);
            expect(Number(topupAction.amount)).toBeCloseTo(Number(TOPUP_AMOUNT), 8);
        });
    });
});
