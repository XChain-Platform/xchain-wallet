// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// From the validator network spec, row 21: partial-claim (COLLECT)
// e2e coverage, missing on EVERY venue before this file. `xchain-e2e-test`'s
// collect.test.js proves only the two on-chain REJECTION branches (no active
// stake, no unclaimed rewards) and says outright that the positive path
// "is federation-driven and not exercisable on this pipeline". This spec is
// that positive path, driven from the wallet against a real regtest chain.
//
// WHY A REWARD HAS TO BE ARRANGED RATHER THAN EARNED. Reward accrual is
// PBFT-federation-driven (oracle rounds, ATTEST fee settlement); no regtest
// stack runs a federation. So one uniquely attributable `validator_rewards`
// row is written directly through the indexer's regtest-only execution seam
// (`runInIndexer`, the same delegated `ssh <host> docker exec <indexer>
// node` channel `priceSeed.js` already uses for price_snapshots) rather than
// composed on-chain. The COLLECT itself, its wire, its chain verdict and its
// reward-pool debit are all real.
//
// THE REWARD POOL IS FUNDED FOR REAL, not seeded: `payReward`
// (xchain-indexer/src/actions/collect/settle.js) debits
// `config.ADDRESS.REWARD` and credits SOURCE through the ordinary ledger, so
// the pool's balance has to come from an ordinary transaction the same way
// any address's balance does. A plain XCHAIN SEND to the regtest REWARD
// address (xchain-indexer/src/coins/BTC.js, network 'regtest', a fixed
// constant with no env override) does that.
//
import { randomBytes } from 'node:crypto';
import { waitForShownTxid } from '../../fixtures/pendingHistory.js';
import { createWallet, expect, gotoSection, mainButton, openPaletteCommand, test } from '../../fixtures/wallet.js';
import {
    ENCODER_URL,
    EXPLORER_URL,
    REGTEST_COIN,
    explorerJson,
    fundAddress,
    healVenueClock,
    mintXchain,
    nudgeChain,
    readReceiveAddress,
    runInIndexer,
    selectVenueSendAsset,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
    waitForValidAction,
    approveConfirm as approveWhenReady,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';
import { newSigningKey } from '../../fixtures/signingKey.js';

const PASSWORD = 'regtestpassword123';
const FUNDING_BTC = 0.01;
const MINT_XCHAIN = 200;

const STAKE_AMOUNT = '100';
const POOL_FUND = '60';
const REWARD_AMOUNT = '40.00000000';
const PARTIAL_CLAIM = '15';
const REWARD_REMAINDER = '25.00000000'; // REWARD_AMOUNT - PARTIAL_CLAIM

// Fixed regtest constant (xchain-indexer/src/coins/BTC.js network.regtest.addresses.REWARD);
// not a secret, not env-overridable on regtest.
const REWARD_POOL_ADDRESS = 'mrewardshQqD1ptkEBZGjPDF77L5uKJQmk';
const LOCAL_JSON_RPC_ROOT_RE = /^http:\/\/localhost:\d+\/$/;
const ENCODER_METHODS = new Set(['get_utxos', 'create_tx', 'broadcast_tx']);

async function useRailEncoder(page) {
    const state = { composedData: null, rejectNextBroadcast: false };
    await page.route(LOCAL_JSON_RPC_ROOT_RE, async (route) => {
        let body = null;
        try {
            body = route.request().postDataJSON();
        } catch {
            return route.fallback();
        }
        if (!ENCODER_METHODS.has(body?.method)) return route.fallback();
        if (body.method === 'create_tx') state.composedData = body.params?.data ?? null;
        if (body.method === 'broadcast_tx' && state.rejectNextBroadcast) {
            state.rejectNextBroadcast = false;
            const reason = 'bad-txns-inputs-missingorspent';
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: body.id ?? 1,
                    error: { code: -32010, message: reason, data: { reason } },
                }),
            });
            return;
        }
        await route.fallback({ url: `${ENCODER_URL}/` });
    });
    return state;
}

/** A fresh Ed25519 signing key. A new-key STAKE is VALID only with a KEY_PROOF
 * signed by that key, so the spec keeps the secret for the form's proof step. */
let signingSeed = '';
function newSigningPubkey() {
    const key = newSigningKey();
    signingSeed = key.seed;
    return key.pubkey;
}

/** Mines until the INDEXER's own processed height reaches `target`, the same
 * indexer-tip (not raw node tip) wait `stake-unstake.regtest.spec.js` uses,
 * copied rather than imported: it is spec-local there too. */
async function mineToHeight(target, timeoutMs = 240_000) {
    const deadline = Date.now() + timeoutMs;
    let tip = null;
    let indexed = null;
    while (Date.now() < deadline) {
        const status = await explorerJson('status').catch(() => null);
        tip = Number(status?.chain_tip?.[REGTEST_COIN]);
        // `last_block` is the height the indexer has processed and the one the
        // wallet reads as its watermark; `decoder_tip` can run blocks ahead.
        indexed = Number(status?.last_block?.[REGTEST_COIN]);
        if (Number.isFinite(indexed) && indexed >= target) return indexed;
        if (!Number.isFinite(tip) || tip < target) await nudgeChain();
        await new Promise((r) => setTimeout(r, 1_500));
    }
    throw new Error(`indexer never reached ${target} (chain tip ${tip}, indexed ${indexed})`);
}

/** The wallet's shared confirm surface, used by every action form. */
async function approveConfirm(page) {
    const confirm = page.getByTestId('confirm-modal');
    await expect(confirm).toBeVisible({ timeout: 60_000 });
    const password = fieldByLabel(page, 'Password');
    if (await password.count() > 0 && await password.isVisible()) await password.fill(PASSWORD);
    await approveWhenReady(page);
}

/** Navigates through the wallet menu, the way Staking is reached (it
 * hangs off Home's secondary actions and the palette, never a nav tab). */

/** Reads the full txid from either action or SEND completion markup: the
 * staking forms print it whole, and Send draws it truncated with the full id
 * as the accessible name. */
async function readDoneTxid(page) {
    return waitForShownTxid(page.getByRole('main'), {
        // The wallet itself waits for the network and then looks the payment up.
        timeout: 180_000,
        message: 'the done screen names a real txid',
    });
}

function amountField(scope) {
    return scope.getByRole('textbox', { name: /^Amount/ });
}

/**
 * Every row of an explorer list endpoint, normalized (bare array, `{data}`
 * or `{rows}`), matching the house convention `extractRows` in
 * StakingActionForm.jsx / StakeDetail.jsx uses for the same two endpoints.
 */
async function explorerRows(path) {
    const body = await explorerJson(path);
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    if (Array.isArray(body?.rows)) return body.rows;
    return [];
}

/**
 * Independent unclaimed-reward total for `address`: accrued
 * (`validator_rewards`, via `/rewards/{address}/address`) minus VALID claims
 * (`reward_claims`, via `/collects/{address}/address`) - the exact sum
 * `getUnclaimedRewardTotal` computes server-side, read here through the
 * public explorer rather than trusted from the wallet's own screen.
 */
async function unclaimedTotal(address) {
    const rewards = await explorerRows(`rewards/${address}/address`);
    const claims = await explorerRows(`collects/${address}/address`);
    const accrued = rewards.reduce((s, r) => s + Number(r.amount || 0), 0);
    const claimed = claims
        .filter((c) => String(c.status).toLowerCase() === 'valid')
        .reduce((s, c) => s + Number(c.amount || 0), 0);
    return accrued - claimed;
}

/**
 * The script run INSIDE the regtest indexer container to arrange one
 * synthetic `validator_rewards` row. Same safety shape as
 * `priceSeed.js`'s `containerScript`: connection params come from the
 * container's own `INDEXER_DB_*` env, nothing is echoed, and it refuses
 * outright off a regtest `INDEXER_NETWORK`. Refuses separately when the
 * (source, pubkey, reward_type, round_reference) marker already exists,
 * so a prior run's leftover row can never satisfy this run's assertions.
 */
function buildRewardSeedScript({ address, pubkey, amount, rewardType, roundReference }) {
    const decls = Object.entries({ ADDRESS: address, PUBKEY: pubkey, AMOUNT: amount, TYPE: rewardType, REF: roundReference })
        .map(([k, v]) => `const ${k} = ${JSON.stringify(v)};`).join('\n');
    return `'use strict';
const mariadb = require('mariadb');
${decls}
const env = process.env;
if (env.INDEXER_NETWORK !== 'regtest'){
    console.error('REFUSING: INDEXER_NETWORK is ' + JSON.stringify(env.INDEXER_NETWORK) + ', not regtest.');
    process.exit(2);
}
const params = {
    host: env.INDEXER_DB_HOST, port: Number(env.INDEXER_DB_PORT || 3306),
    user: env.INDEXER_DB_USER, password: env.INDEXER_DB_PASS, database: env.INDEXER_DB_NAME,
};
(async () => {
    const conn = await mariadb.createConnection(params);
    try {
        const src = await conn.query('SELECT id FROM index_addresses WHERE address=? LIMIT 1', [ADDRESS]);
        const pk  = await conn.query('SELECT id FROM index_pubkeys WHERE pubkey=? LIMIT 1', [PUBKEY]);
        if (!src.length || !pk.length)
            throw new Error('address or pubkey not yet interned; the stake must confirm before seeding');
        const sourceId = Number(src[0].id), pubkeyId = Number(pk[0].id);
        const dupe = await conn.query(
            'SELECT 1 FROM validator_rewards WHERE source_id=? AND signing_pubkey_id=?'
            + ' AND reward_type=? AND round_reference=? AND round_qualifier=0',
            [sourceId, pubkeyId, TYPE, REF]);
        if (dupe.length) throw new Error('REFUSING: reward marker already used');
        const tip = await conn.query('SELECT MAX(block_index) AS h FROM blocks');
        const blockIndex = Number(tip[0].h);
        await conn.query(
            'INSERT INTO validator_rewards'
            + ' (source_id, signing_pubkey_id, reward_type, round_reference, round_qualifier, amount, block_index)'
            + ' VALUES (?, ?, ?, ?, 0, ?, ?)',
            [sourceId, pubkeyId, TYPE, REF, AMOUNT, blockIndex]);
        process.stdout.write(JSON.stringify({ sourceId, pubkeyId, blockIndex }) + '\\n');
    } finally {
        await conn.end().catch(() => {});
    }
})().catch((err) => {
    console.error('SEED FAILED: ' + err.message);
    process.exit(1);
});
`;
}

/** Arranges the one synthetic reward this spec claims against. The round
 * reference mixes wall time with random bytes, unique per run regardless of
 * how many times this suite has driven this venue before. */
async function arrangeValidatorReward({ address, pubkey, amount }) {
    const rewardType = 'oracle_round';
    const roundReference = Date.now() * 1000 + randomBytes(2).readUInt16BE(0);
    const result = await runInIndexer(buildRewardSeedScript({
        address, pubkey: pubkey.toLowerCase(), amount, rewardType, roundReference,
    }));
    expect(result?.sourceId, `reward seed did not resolve: ${JSON.stringify(result)}`).toBeTruthy();
    return { rewardType, roundReference, ...result };
}

/** Sends `amount` XCHAIN from the wallet's active address to the regtest
 * reward pool, for real: `payReward` debits that address's ordinary ledger
 * balance, so the pool needs an ordinary funded balance, not a seeded one. */
async function fundRewardPool(page, amount) {
    await gotoSection(page, 'Send');
    await selectVenueSendAsset(page, 'XCHAIN');
    await fieldByLabel(page, 'To').fill(REWARD_POOL_ADDRESS);
    await amountField(page.getByRole('main')).fill(amount);
    await mainButton(page, 'Send').click();
    await approveConfirm(page);
    const txid = await readDoneTxid(page);
    await waitForValidAction(txid);
}

test.describe('partial COLLECT (validator reward claim) on regtest', () => {
    test.use({ actionTimeout: 30_000 });

    // Onboarding, funding, a mint, a stake, a pool-funding SEND, a seeded
    // reward, a deliberately-failed claim, and the real partial claim - more
    // round trips than stake-unstake, sized the same order of magnitude.
    test.setTimeout(1_800_000);

    // COLLECT is BTC-only (xchain-indexer/src/actions/collect/validate.js
    // rejects any other chain outright), matching stake-unstake's own guard.
    test.beforeEach(() => {
        test.skip(REGTEST_COIN !== 'RBTC',
            `COLLECT is BTC-only; ${REGTEST_COIN} has no staking/reward surface to drive`);
    });

    test.beforeAll(async () => {
        await healVenueClock();
    });

    test('a seeded validator reward claims partially, leaves the remainder pending, and the wire carries AMOUNT', async ({ page }) => {
        const encoder = await useRailEncoder(page);
        let staker;
        let pubkey;
        let stakeAction;
        let unclaimedBefore;

        await test.step('onboard onto regtest, fund, mint XCHAIN, and stake under a fresh pubkey', async () => {
            await createWallet(page, { password: PASSWORD });
            await switchToRegtest(page, PASSWORD);

            staker = await readReceiveAddress(page);
            await fundAddress(staker, FUNDING_BTC);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            await mintXchain(page, MINT_XCHAIN);
            await waitForTokenBalance(staker, 'XCHAIN', MINT_XCHAIN);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            pubkey = newSigningPubkey();
            await openPaletteCommand(page, 'Staking');
            const newStakeBtn = page.getByRole('button', { name: 'New Stake', exact: true });
            await expect(newStakeBtn).toBeVisible({ timeout: 30_000 });
            await newStakeBtn.click();
            const validatorOption = page.getByRole('button', { name: /^Validator staking/ });
            await expect(validatorOption).toBeVisible({ timeout: 30_000 });
            await validatorOption.click();

            const main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Signing public key')).toBeVisible({ timeout: 30_000 });
            await fieldByLabel(main, 'Signing public key').fill(pubkey);
            await fieldByLabel(main, 'Signing key secret').fill(signingSeed);
            await expect(main.getByText('✓ No existing stake for this public key. New stake is selected.'))
                .toBeVisible({ timeout: 30_000 });
            await amountField(main).fill(STAKE_AMOUNT);
            await main.getByRole('button', { name: 'Stake', exact: true }).click();
            await approveConfirm(page);
            await expect(main.getByText(/Stake broadcast\./)).toBeVisible({ timeout: 120_000 });

            stakeAction = await waitForValidAction(await readDoneTxid(page));
            expect(stakeAction.action).toBe('STAKE');
            expect(stakeAction.source).toBe(staker);
        });

        await test.step('mine past the activation delay, then fund the reward pool for real', async () => {
            await mineToHeight(Number(stakeAction.activation_block) + 3);
            await fundRewardPool(page, POOL_FUND);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);
        });

        await test.step('arrange one uniquely attributable validator reward via the indexer seam', async () => {
            await arrangeValidatorReward({ address: staker, pubkey, amount: REWARD_AMOUNT });
            unclaimedBefore = await unclaimedTotal(staker);
            expect(unclaimedBefore, 'the seeded reward is visible before any claim').toBeCloseTo(Number(REWARD_AMOUNT), 8);
        });

        await test.step('FALSIFY: a permanent broadcast failure on a partial Claim never succeeds and never records a claim', async () => {
            await openPaletteCommand(page, 'Staking');
            const row = page.getByRole('button', { name: /^Open Validator stake, / });
            await expect(row).toBeVisible({ timeout: 60_000 });
            await row.click();

            const claimBtn = page.getByRole('list', { name: 'Stake actions' })
                .getByRole('button', { name: /^Claim\b/ });
            await expect(claimBtn).toBeVisible({ timeout: 30_000 });
            await expect(claimBtn).toBeEnabled();
            await claimBtn.click();

            const main = page.getByRole('main');
            await expect(main.getByText(`${Number(REWARD_AMOUNT)} XCHAIN available`))
                .toBeVisible({ timeout: 30_000 });
            encoder.composedData = null;
            encoder.rejectNextBroadcast = true;
            await amountField(main).fill(PARTIAL_CLAIM);
            await main.getByRole('button', { name: 'Claim Rewards', exact: true }).click();

            const confirm = page.getByTestId('confirm-modal');
            await expect(confirm).toBeVisible({ timeout: 60_000 });
            expect(encoder.composedData, 'the rejected partial claim carries AMOUNT on the wire')
                .toBe(`COLLECT|0|${PARTIAL_CLAIM}`);
            await approveConfirm(page);

            await expect(confirm).toHaveCount(0, { timeout: 120_000 });
            const err = main.getByRole('alert');
            await expect(err).toBeVisible({ timeout: 30_000 });
            await expect(page.getByText(/Claim broadcast\./)).toHaveCount(0);
            expect(await unclaimedTotal(staker), 'a rejected broadcast must not move the unclaimed total')
                .toBeCloseTo(unclaimedBefore, 8);
        });

        await test.step('the real partial claim broadcasts, indexes valid, and leaves the remainder pending', async () => {
            await fundAddress(staker, FUNDING_BTC);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);

            await openPaletteCommand(page, 'Staking');
            const row = page.getByRole('button', { name: /^Open Validator stake, / });
            await expect(row).toBeVisible({ timeout: 60_000 });
            await row.click();
            const claimBtn = page.getByRole('list', { name: 'Stake actions' })
                .getByRole('button', { name: /^Claim\b/ });
            await expect(claimBtn).toBeEnabled({ timeout: 30_000 });
            await claimBtn.click();

            const main = page.getByRole('main');
            await expect(main.getByText(`${Number(REWARD_AMOUNT)} XCHAIN available`))
                .toBeVisible({ timeout: 30_000 });
            encoder.composedData = null;
            await amountField(main).fill(PARTIAL_CLAIM);
            await main.getByRole('button', { name: 'Claim Rewards', exact: true }).click();

            const confirm = page.getByTestId('confirm-modal');
            await expect(confirm).toBeVisible({ timeout: 60_000 });
            expect(encoder.composedData, 'the successful partial claim carries AMOUNT on the wire')
                .toBe(`COLLECT|0|${PARTIAL_CLAIM}`);
            await approveConfirm(page);
            await expect(main.getByText(/Claim broadcast\./)).toBeVisible({ timeout: 120_000 });

            const collectAction = await waitForValidAction(await readDoneTxid(page));
            expect(collectAction.action).toBe('COLLECT');
            expect(collectAction.status).toBe('valid');
            expect(collectAction.source).toBe(staker);
            expect(Number(collectAction.amount)).toBeCloseTo(Number(PARTIAL_CLAIM), 8);
            // A strict partial carries AMOUNT on the wire (COLLECT|0|<amount>, 3
            // segments); a full claim stays legacy-short (COLLECT|0, 2 segments).
            expect(String(collectAction.tx_data).split('|').length,
                'a partial COLLECT carries AMOUNT on the wire').toBe(3);

            const unclaimedAfter = await unclaimedTotal(staker);
            expect(unclaimedAfter, 'unclaimed after = unclaimed before - the claimed amount')
                .toBeCloseTo(unclaimedBefore - Number(PARTIAL_CLAIM), 8);
            expect(unclaimedAfter).toBeCloseTo(Number(REWARD_REMAINDER), 8);
        });
    });
});
