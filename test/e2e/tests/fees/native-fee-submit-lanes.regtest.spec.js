// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Campaign §11.3's browser half: does the native-fee flag actually reach the
// WIRE on each submit lane, or only on the one somebody drove?
//
// THE RISK THIS EXISTS FOR, in the campaign's own words: each form threads the
// same flag through up to three submit paths, and before `useNativeFee` (PC-51)
// centralized the state, a form that forgot one silently dropped the fee mode
// on that lane. Silently: the action composes, broadcasts, and then indexes
// invalid, having paid a real miner fee. The grep half is already a structural
// guard (`nativeFeeHookAdoption.test.js`); what a grep cannot see is whether
// the flag survives the trip to the encoder, which is what this drives.
//
// ISSUE covers the priced path on every venue. Bitcoin exercises the opt-in;
// Litecoin and Dogecoin exercise the mandatory native lane. SEND and MINT add
// the two fee-free action shapes, where selecting native mode must still
// compose, broadcast, and index without inventing a fee.
//
// LANE 1, the confirm path: compose with the toggle ON, approve, and
//     read the RESULT OFF THE CHAIN - the action must index valid AND pay the
//     protocol fee in coin. An action that dropped the flag indexes `invalid:
//     insufficient fee` or silently pays from the XCHAIN balance instead.
//
//   LANE 2, the watcher encode-only path: build the same action twice in
//     watcher mode, once with the toggle OFF and once ON, and compare the
//     unsigned transactions. This is a DIFFERENTIAL check on purpose - it needs
//     no transaction parsing, no address decoding and no broadcast, and it
//     answers exactly the question asked: does setting the flag change the
//     bytes the user is about to sign? A dropped flag makes the two builds
//     identical.
//
// LANE 3, the legacy submit path, is NOT covered here and the reason is worth
// recording rather than leaving as a silent gap: on this form the non-watcher
// path IS the confirm path, and the forms that still carry a distinct legacy
// submit are DeployContractForm / ExecuteContractForm, which need a deployed
// contract and the VM. That is a separate venue, not a separate assertion.
//
// PRE-FLIGHT: ISSUE is priced, so the venue needs a usable BTC/USD snapshot
// (§3.2). This stack's BTC chain clock is ~10h behind wall time, and staleness
// is judged against WALL clock, so the sentinels must be seeded at wall clock -
// the §3.2 recipe for a clock-frozen chain, measured safe on Bitcoin in
// session 22. for why the spec cannot do this itself yet.

import { readFile } from 'node:fs/promises';
import {
    addWalletFromPhrase, createWallet, expect, openIssueSection, openPaletteCommand, test,
} from '../../fixtures/wallet.js';
import { pickOption } from '../../fixtures/pickOption.js';
import {
    expectConfirmModal,
    fundAddress,
    fundAddressForNativeFee,
    mintXchain,
    readIssueSource,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    REGTEST_DESTINATION,
    REGTEST_TICKER,
    selectVenueChain,
    switchToRegtest,
    tokenBalance,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    warmFeeQuote,
    selectPickerAsset,
    approveConfirm,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';
import { readWatcherBundle } from '../../fixtures/watcherBundle.js';

const PASSWORD = 'regtestpassword123';
const OTHER_CHAIN_FUNDING = 100;
const STAMP = Date.now().toString().slice(-7);
const ISSUE_TICK = `FEE${STAMP}`;
const SEND_TICK = `SND${STAMP}`;
const MINT_TICK = `MNF${STAMP}`;
const SUPPLY = '1000';
const INITIAL_MINT = '500';
const MINT_AMOUNT = 100;
const SEND_AMOUNT = 25;

/** The venue's own answer for what this action's protocol fee costs in coin. */
async function feeQuote(action, params, source) {
    // Retried, not read once. This venue's fee-quote path stalls past the
    // explorer's 5s indexer-hop timeout often enough to redden this spec on a
    // perfectly healthy stack  , and reading it cold at the top of a
    // run is the likeliest moment to hit it. The failure then reads as a
    // price-seed problem that is not there.
    return warmFeeQuote({ action, params, source });
}

/** The native-fee opt-in, which on Bitcoin is a real control. */
function feeToggle(scope) {
    const name = /^Pay protocol fee in \S+/;
    return scope.getByRole('switch', { name }).or(scope.getByRole('checkbox', { name })).first();
}

async function setNativeFee(scope, enabled = true) {
    // The switch sits in the Fees section, closed until opened.
    await openIssueSection(scope, 'Speed and Fees');
    const toggle = feeToggle(scope);
    if (REGTEST_COIN === 'RBTC') {
        await expect(toggle, 'Bitcoin did not offer its native-fee choice')
            .toBeVisible({ timeout: 30_000 });
        if (enabled !== (await toggle.isChecked())) await toggle.click();
        await expect(toggle).toBeChecked({ checked: enabled });
        return;
    }
    expect(enabled, `${REGTEST_TICKER} cannot disable its mandatory native-fee lane`).toBe(true);
    await expect(toggle,
        `${REGTEST_TICKER} exposed an opt-in even though its native-fee lane is mandatory`)
        .toHaveCount(0);
}

/**
 * Fills the issue form and returns it, leaving the caller to submit.
 *
 * `tick` varies per call because a tick is claimed once on chain: reusing one
 * would make the second build fail for a reason that has nothing to do with
 * fees.
 */
async function fillIssueForm(page, tick, { nativeFee, initialMint = null }) {
    await openPaletteCommand(page, 'Issue token');
    const main = page.getByRole('main');
    await expect(fieldByLabel(main, 'Ticker')).toBeVisible({ timeout: 30_000 });
    await readIssueSource(main);
    await fieldByLabel(main, 'Ticker').fill(tick);
    await fieldByLabel(main, 'Max supply').fill(SUPPLY);
    if (initialMint !== null) {
        await openIssueSection(main, 'Initial mint');
        await fieldByLabel(main, 'Initial mint').fill(String(initialMint));
    }
    await setNativeFee(main, nativeFee);
    return main;
}

async function approveAndGetTxid(page) {
    await approveConfirm(page);
    const main = page.getByRole('main');
    await expect(main, 'no transaction id ever appeared after Approve')
        .toContainText(/[0-9a-f]{64}/, { timeout: 180_000 });
    const txid = (await main.innerText()).match(/[0-9a-f]{64}/)?.[0];
    expect(txid, 'success screen showed no transaction id').toBeTruthy();
    return txid;
}

async function assertNativeFeeRecord(action, quote, laterQuote) {
    const quotedSats = Number(quote?.requiredFeeSats || 0);
    if (quotedSats === 0) {
        expect(Number(action.fee?.native_coin_amount || 0),
            'a fee-free action unexpectedly paid a native protocol fee').toBe(0);
        return;
    }
    expect(Number(action.fee?.payment_mode), 'the indexed action did not use the native fee lane')
        .toBe(1);
    // The coin fee is priced from the oracle at the quoted block, so it can sit
    // one quote off; the chain is held to a quote taken on each side of the action.
    const bracket = [quotedSats, Number(laterQuote?.requiredFeeSats)].filter((sats) => sats > 0);
    expect(bracket,
        'the indexed native fee matches neither venue quote taken around the action')
        .toContain(Math.round(Number(action.fee?.native_coin_amount) * 1e8));
    expect(String(action.fee?.native_coin)).toBe(REGTEST_TICKER);
}

async function fundForIssue(source, tick) {
    if (REGTEST_COIN === 'RBTC') {
        return fundAddressForNativeFee(source, {
            action: 'ISSUE',
            params: `${tick}|${SUPPLY}|0|0|0`,
        });
    }
    return fundAddress(source, OTHER_CHAIN_FUNDING);
}

async function setupFundedWallet(page, name, issueTick) {
    await createWallet(page, { password: PASSWORD, name });
    await switchToRegtest(page, PASSWORD);
    await openPaletteCommand(page, 'Issue token');
    const main = page.getByRole('main');
    await expect(fieldByLabel(main, 'Ticker')).toBeVisible({ timeout: 30_000 });
    const source = await readIssueSource(main);
    expect(source, `the form has no ${REGTEST_CHAIN_LABEL} address to sign with`)
        .toMatch(REGTEST_ADDRESS_RE);

    await fundForIssue(source, issueTick);
    await page.reload();
    await unlockAfterReload(page, PASSWORD);
    await mintXchain(page, 20);
    await waitForTokenBalance(source, 'XCHAIN', 20, 1_200_000);
    await page.reload();
    await unlockAfterReload(page, PASSWORD);
    return source;
}

async function issueToken(page, tick, { initialMint = null } = {}) {
    const main = await fillIssueForm(page, tick, { nativeFee: true, initialMint });
    const submit = main.getByRole('button', { name: 'Issue Token', exact: true });
    await submit.click();
    await expectConfirmModal(page, `the ISSUE of ${tick}`, 120_000);
    const action = await waitForValidAction(await approveAndGetTxid(page), 1_200_000);
    expect(String(action.action)).toBe('ISSUE');
    expect(String(action.tick)).toBe(tick);
    return action;
}

async function pickMintToken(page, tick) {
    const main = page.getByRole('main');
    await main.getByRole('button', { name: /^Token:/ }).click();
    await selectPickerAsset(page, tick, { timeoutMs: 60_000 });
}

async function waitForExactTokenBalance(address, tick, expected) {
    const deadline = Date.now() + 1_200_000;
    let last = null;
    while (Date.now() < deadline) {
        last = await tokenBalance(address, tick).catch(() => last);
        if (last === expected) return last;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    throw new Error(`${tick} balance for ${address} never reached ${expected} (last=${last})`);
}

test.describe(`the native-fee flag on each submit lane on ${REGTEST_CHAIN_LABEL}`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(3_600_000);

    test('the flag reaches the wire on the confirm path and on the watcher build', async ({ page, otherPhone }) => {
        let source;
        let quotedSats;
        let phrase;

        await test.step(`onboard and fund on ${REGTEST_CHAIN_LABEL}`, async () => {
            phrase = await createWallet(page, { password: PASSWORD, name: 'Fee Lane Wallet' });
            await switchToRegtest(page, PASSWORD);

            await openPaletteCommand(page, 'Issue token');
            const main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Ticker')).toBeVisible({ timeout: 30_000 });
            source = await readIssueSource(main);
            expect(source, `the form has no ${REGTEST_CHAIN_LABEL} address to sign with`)
                .toMatch(REGTEST_ADDRESS_RE);

            await fundForIssue(source, ISSUE_TICK);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);
            await mintXchain(page, 20);
            await waitForTokenBalance(source, 'XCHAIN', 20, 1_200_000);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            // The venue's own price of this action, read BEFORE composing so the
            // spec fails on a stale oracle with that named rather than blaming
            // the wallet several steps later (§3.2).
            const quote = await feeQuote('ISSUE', `${ISSUE_TICK}|${SUPPLY}|0|0|0`, source);
            expect(quote?.valid,
                `the venue cannot price this action (${quote?.status}); seed the sentinels at wall `
                + 'clock per campaign §3.2 before re-running - this is a venue state, not a wallet bug')
                .toBe(true);
            quotedSats = Number(quote.requiredFeeSats);
            expect(quotedSats, 'the quoted protocol fee is not a positive number of sats')
                .toBeGreaterThan(0);
        });

        await test.step('LANE 1: the confirm path pays the fee in coin, on chain', async () => {
            // The coin fee is priced from the oracle at the quoted block, so the
            // onboarding quote can be stale by now. Take one right before compose
            // and one after the action is indexed, and hold the chain to any of them.
            const quoteBefore = await feeQuote('ISSUE', `${ISSUE_TICK}|${SUPPLY}|0|0|0`, source);
            const main = await fillIssueForm(page, ISSUE_TICK, { nativeFee: true });
            const password = fieldByLabel(main, 'Password');
            if (await password.count() > 0 && await password.isVisible()) await password.fill(PASSWORD);
            // In full mode this form is SINGLE-ENCODE: the form button
            // composes and opens the confirm screen directly, with no review
            // stage in between. Watcher mode uses the same named action.
            await main.getByRole('button', { name: 'Issue Token', exact: true }).click();

            await expectConfirmModal(page, 'this action', 60_000);
            const action = await waitForValidAction(await approveAndGetTxid(page), 1_200_000);
            expect(String(action.tick), 'the indexed ISSUE used a different ticker').toBe(ISSUE_TICK);
            expect(String(action.status),
                'the action indexed invalid, which is what a DROPPED fee flag looks like: the wallet '
                + 'signed and paid a miner fee for something the chain would never accept')
                .toBe('valid');
            // The fee record lives UNDER `fee`, not at the top level, and the
            // top-level `payment_mode` is null on every action - reading it
            // there reports a correct coin payment as an XCHAIN one.
            expect(Number(action.fee?.payment_mode),
                'the action was accepted but recorded as paying its fee in XCHAIN, so the coin lane '
                + 'the user chose never reached the wire')
                .toBe(1);
            // And the amount is the one the venue quoted before composing, in
            // the chain's own coin: the flag did not merely survive, it bought
            // what it said it would.
            const quoteAfter = await feeQuote('ISSUE', `${ISSUE_TICK}|${SUPPLY}|0|0|0`, source);
            const quotedBracket = [quotedSats, Number(quoteBefore?.requiredFeeSats), Number(quoteAfter?.requiredFeeSats)]
                .filter((sats) => sats > 0);
            expect(quotedBracket,
                `the coin fee on chain is none of the sats quoted around the compose (${quotedBracket.join(', ')})`)
                .toContain(Math.round(Number(action.fee?.native_coin_amount) * 1e8));
            expect(String(action.fee?.native_coin)).toBe(REGTEST_TICKER);
        });

        await test.step('LANE 2: the watcher build changes when the flag is set', async () => {
            // A wallet's mode is fixed at setup, so the watcher lane mirrors
            // the funded wallet's addresses as a second, watch-only wallet. It
            // lives on a second phone because one app refuses a phrase it
            // already holds ("already in this app as ..."); there it sees the
            // same funded address and XCHAIN, which a watcher cannot mint. That
            // phone opens its vault with a Normal wallet of its own, reaches
            // the venue, then pairs.
            const watcherPhone = otherPhone;
            await createWallet(watcherPhone, { password: PASSWORD, name: 'Second Phone' });
            await switchToRegtest(watcherPhone, PASSWORD);
            await addWalletFromPhrase(watcherPhone, phrase, {
                password: PASSWORD, name: 'Fee Lane Watcher', walletMode: 'watcher',
            });

            const build = async (tick, nativeFee) => {
                // Remount the form through Home: a bundle result offers no Build Another,
                // and reopening Issue token over a mounted result keeps that result.
                await openPaletteCommand(watcherPhone, 'Home');
                const main = await fillIssueForm(watcherPhone, tick, { nativeFee });
                await main.getByRole('button', { name: 'Issue Token', exact: true }).click();
                // The watcher review is the shared confirm screen; its
                // Approve builds the unsigned transaction.
                await expect(watcherPhone.getByTestId('confirm-modal'), 'the watcher review did not open')
                    .toBeVisible({ timeout: 90_000 });
                await approveConfirm(watcherPhone, 'the watcher build');
                const hex = watcherPhone.getByRole('textbox', { name: 'Unsigned transaction code' });
                const bundleNotice = watcherPhone.getByTestId('result-screen-notice')
                    .filter({ hasText: 'Bundle ready for your signer' });
                // Fail on the review's own refusal at once rather than waiting out the hand-off.
                const refused = watcherPhone.getByTestId('confirm-error')
                    .or(watcherPhone.getByTestId('confirm-notice'));
                await expect(hex.or(bundleNotice).or(refused).first(),
                    'the watcher build produced no unsigned hand-off and no refusal')
                    .toBeVisible({ timeout: 120_000 });
                if (await refused.first().isVisible()) {
                    const said = (await refused.first().innerText()).trim();
                    throw new Error(`the watcher build of ${tick} was refused: ${said}`);
                }
                if (await bundleNotice.isVisible()) {
                    await expect(hex, 'the chunked watcher build offered only its commit transaction')
                        .toHaveCount(0);
                    const saved = watcherPhone.waitForEvent('download', { timeout: 30_000 });
                    await main.getByRole('button', { name: 'Save File', exact: true }).click();
                    const file = await saved;
                    expect(file.suggestedFilename(), 'the watcher build did not export its signing bundle')
                        .toBe('xchain-watcher-bundle.xcw');
                    const read = readWatcherBundle(await readFile(await file.path(), 'utf8'));
                    expect(['P2SH', 'P2WSH', 'TAPROOT'], 'the bundle does not describe a chunked carrier')
                        .toContain(read.bundle.carrier);
                    expect(read.commitTxid, 'the bundle names a different commit transaction')
                        .toBe(read.bundle.commitTxid);
                    expect(read.revealSpends, 'the bundled reveal does not spend the bundled commit')
                        .toContain(read.commitTxid);
                    return { wireHex: read.commitHex + read.revealHex, bundle: read };
                }
                const value = await hex.inputValue();
                expect(value, 'the unsigned transaction is empty').toMatch(/^[0-9a-f]{40,}$/i);
                return { wireHex: value, bundle: null };
            };

            if (REGTEST_COIN !== 'RBTC') {
                const mandatory = await build(`${ISSUE_TICK}M`, true);
                expect(mandatory.wireHex, 'the mandatory watcher build is empty')
                    .toMatch(/^[0-9a-f]{40,}$/i);
                return;
            }

            // ONE coin output PER BUILD, each able to pay the protocol fee. An
            // unsigned build is an outstanding transaction, so the encoder
            // reserves its inputs for five minutes, and it selects the largest
            // output first: with a single funded output the unflagged build
            // takes it and leaves the flagged one only LANE 1's change, which
            // covers the fee only while the venue prices XCHAIN low. Selection
            // stops at sufficiency, so each build takes one P2WPKH input and
            // the length differential below stays exact.
            await fundForIssue(source, `${ISSUE_TICK}A`);
            await fundForIssue(source, `${ISSUE_TICK}B`);
            const off = await build(`${ISSUE_TICK}A`, false);
            const on = await build(`${ISSUE_TICK}B`, true);

            // The encoder picks the carrier from the payload size, and the pair
            // differs only in the flag, so both builds must ride the same one.
            expect(on.bundle?.bundle.carrier ?? null, 'the fee flag changed how the ISSUE is carried')
                .toBe(off.bundle?.bundle.carrier ?? null);
            expect(on.wireHex,
                'the watcher build is byte-identical with the fee flag on and off, so the encode-only '
                + 'lane never carried it (the PC-51 failure this sweep exists for)')
                .not.toBe(off.wireHex);
            // The coin fee is an output of the transaction that carries the
            // action: the reveal when chunked, otherwise the single one.
            const carrying = (built) => (built.bundle ? built.bundle.revealHex : built.wireHex);
            expect(carrying(on).length - carrying(off).length,
                `the flagged transaction is not longer by an output (off=${carrying(off).length}, `
                + `on=${carrying(on).length} hex chars)`)
                .toBeGreaterThan(50);
        });
    });

    test('the Advanced SEND lane has no fee switch and settles on chain', async ({ page }) => {
        const source = await setupFundedWallet(page, 'Native SEND Wallet', SEND_TICK);
        await issueToken(page, SEND_TICK);
        await waitForTokenBalance(source, SEND_TICK, Number(SUPPLY), 1_200_000);
        await page.reload();
        await unlockAfterReload(page, PASSWORD);

        const params = `0|${SEND_TICK}|${SEND_AMOUNT}|${REGTEST_DESTINATION}`;
        const quote = await feeQuote('SEND', params, source);
        expect(quote?.valid, `the venue refused the SEND before the wallet composed it: ${quote?.status}`)
            .toBe(true);

        await openPaletteCommand(page, 'Advanced action');
        const main = page.getByRole('main');
        await expect(fieldByLabel(main, 'Action')).toBeVisible({ timeout: 30_000 });
        await selectVenueChain(main);
        await pickOption(fieldByLabel(main, 'Action'), 'SEND');
        await main.getByRole('textbox', { name: 'TICK', exact: true }).fill(SEND_TICK);
        await main.getByRole('textbox', { name: 'AMOUNT', exact: true })
            .fill(String(SEND_AMOUNT));
        await main.getByRole('textbox', { name: 'DESTINATION', exact: true })
            .fill(REGTEST_DESTINATION);
        await expect(feeToggle(main), 'SEND exposes a protocol-fee switch').toHaveCount(0);
        await main.getByRole('button', { name: 'Sign Action', exact: true }).click();

        await expectConfirmModal(page, 'the SEND', 120_000);
        const action = await waitForValidAction(await approveAndGetTxid(page), 1_200_000);
        expect(String(action.action)).toBe('SEND');
        const sent = (action.sends || []).find((row) => (
            String(row.tick) === SEND_TICK && String(row.destination) === REGTEST_DESTINATION
        ));
        expect(sent, 'the indexed SEND does not contain the form destination and ticker').toBeTruthy();
        expect(Number(sent.amount)).toBe(SEND_AMOUNT);
        expect(String(sent.status)).toBe('valid');
        await assertNativeFeeRecord(action, quote, await feeQuote('SEND', params, source));
        await waitForTokenBalance(REGTEST_DESTINATION, SEND_TICK, SEND_AMOUNT, 1_200_000);
        await waitForExactTokenBalance(source, SEND_TICK, Number(SUPPLY) - SEND_AMOUNT);
    });

    test('the Mint form has no fee switch and increases the indexed supply', async ({ page }) => {
        const source = await setupFundedWallet(page, 'Native MINT Wallet', MINT_TICK);
        await issueToken(page, MINT_TICK, { initialMint: INITIAL_MINT });
        await waitForTokenBalance(source, MINT_TICK, Number(INITIAL_MINT), 1_200_000);
        await page.reload();
        await unlockAfterReload(page, PASSWORD);

        const params = `0|${MINT_TICK}|${MINT_AMOUNT}`;
        const quote = await feeQuote('MINT', params, source);
        expect(quote?.valid, `the venue refused the MINT before the wallet composed it: ${quote?.status}`)
            .toBe(true);

        await openPaletteCommand(page, 'Mint supply');
        const main = page.getByRole('main');
        await expect(main.getByRole('textbox', { name: /^Amount/ }))
            .toBeVisible({ timeout: 30_000 });
        await selectVenueChain(main);
        await pickMintToken(page, MINT_TICK);
        await main.getByRole('textbox', { name: /^Amount/ }).fill(String(MINT_AMOUNT));
        await expect(feeToggle(main), 'MINT exposes a protocol-fee switch').toHaveCount(0);
        await main.getByRole('button', { name: 'Mint', exact: true }).click();

        await expectConfirmModal(page, 'the MINT', 120_000);
        const action = await waitForValidAction(await approveAndGetTxid(page), 1_200_000);
        expect(String(action.action)).toBe('MINT');
        expect(String(action.tick)).toBe(MINT_TICK);
        expect(Number(action.amount)).toBe(MINT_AMOUNT);
        await assertNativeFeeRecord(action, quote, await feeQuote('MINT', params, source));
        await waitForTokenBalance(
            source,
            MINT_TICK,
            Number(INITIAL_MINT) + MINT_AMOUNT,
            1_200_000,
        );
    });
});
