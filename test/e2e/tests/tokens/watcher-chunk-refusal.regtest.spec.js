// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Builds one ISSUE twice from the same funded watcher wallet, differing only in description length.
// The short build must export one transaction; the chunked one must export commit and reveal together.

import { readFile } from 'node:fs/promises';
import { createWallet, expect, openPaletteCommand, test } from '../../fixtures/wallet.js';
import {
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_ID,
    REGTEST_COIN,
    approveConfirm,
    fundAddress,
    issuePlainToken,
    readIssueSource,
    switchToRegtest,
    unlockAfterReload,
} from '../../fixtures/regtest.js';
import { fieldByLabel } from '../../fixtures/fields.js';
import { readWatcherBundle, satsAsCoin } from '../../fixtures/watcherBundle.js';

const PASSWORD = 'regtestpassword123';
const FUNDING = REGTEST_COIN === 'RBTC' ? 0.01 : 1;
const SUPPLY = '1000';

/**
 * A description long enough that the action cannot fit an 80-byte OP_RETURN,
 * and varied enough that no compression could squeeze it back under.
 *
 * 200 characters, inside the form's own 250 cap, so this stays a payload-size
 * experiment and never becomes a field-validation one.
 */
const LONG_DESCRIPTION =
    'A deliberately long on-chain description, written to push this ISSUE past the eighty-byte '
    + 'OP_RETURN limit so the encoder chunks it into a commit-plus-reveal pair: 7f3a91c fixtures, '
    + 'no repetition.';

/** The control's description: short, so the same action fits one transaction. */
const SHORT_DESCRIPTION = 'Short.';

/** Ticks are claimed once on chain, so each build gets its own. */
const RUN = String(Date.now()).slice(-6);
const TICK_SHORT = `WCS${RUN}`;
const TICK_LONG = `WCL${RUN}`;

/** Fills the issue form and leaves it at the review stage, ready to build. */
async function stageIssue(page, tick, description) {
    await openPaletteCommand(page, 'Issue token');
    const main = page.getByRole('main');
    await expect(fieldByLabel(main, 'Ticker')).toBeVisible({ timeout: 30_000 });
    // §3.5: every form carries its own chain picker and the wallet defaults to
    // Bitcoin. Skipping this composes on the contended chain instead of the one
    // the run was pointed at, which is a silently wrong-venue pass.
    await readIssueSource(main);
    // The watcher review is the shared confirm screen, which says another
    // device signs; its Approve builds the unsigned transaction.
    await issuePlainToken(main, { ticker: tick, supply: SUPPLY, description });
    await expect(page.getByTestId('confirm-modal').filter({ hasText: /Another phone signs for this wallet/i }),
        'the form did not reach the watcher review stage')
        .toBeVisible({ timeout: 30_000 });
    return main;
}

const hexBox = (page) => page.getByRole('textbox', { name: 'Unsigned transaction code' });

/** Reads the amount printed beside one row label of the bundle fee list. */
function bundleFeeValue(page, label) {
    const fees = page.getByRole('main').locator('dl')
        .filter({ has: page.locator('dt', { hasText: /^Commit fee$/ }) });
    return fees.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');
}

test.describe('the watcher lane and an action the encoder chunks', () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(900_000);

    test('exports both halves of a chunked action as one bundle, and still builds the single one', async ({ page }) => {
        let source;

        await test.step('onboard, fund, and go watch-only', async () => {
            // The mode is chosen when the wallet is created and stays fixed.
            await createWallet(page, {
                password: PASSWORD, name: 'Watcher Chunk Wallet', walletMode: 'watcher',
            });
            await switchToRegtest(page, PASSWORD);

            await openPaletteCommand(page, 'Issue token');
            const main = page.getByRole('main');
            await expect(fieldByLabel(main, 'Ticker')).toBeVisible({ timeout: 30_000 });
            source = await readIssueSource(main);
            expect(source, 'this wallet has no address on the venue chain').toMatch(REGTEST_ADDRESS_RE);

            // Fund each build with its own confirmed UTXO, since an unsigned build
            // reserves the input it selected even though this watcher never broadcasts it.
            await fundAddress(source, FUNDING);
            await fundAddress(source, FUNDING);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);
        });

        await test.step('CONTROL: a short payload still exports an unsigned transaction', async () => {
            await stageIssue(page, TICK_SHORT, SHORT_DESCRIPTION);
            await approveConfirm(page, 'the single-transaction watcher build');

            const hex = hexBox(page);
            await expect(hex, 'the watcher lane produced no unsigned transaction for a payload that '
                + 'fits one transaction, so the chunk handling has broken the single-transaction lane')
                .toBeVisible({ timeout: 120_000 });
            const value = await hex.inputValue();
            expect(value, 'the exported transaction is empty').toMatch(/^[0-9a-f]{40,}$/i);

            // The panel names the encoding, and this is the one that is safe to
            // hand a signer: a single transaction that carries the action itself.
            await expect(page.getByText(/OP_RETURN/i).first(),
                'the control did not encode as OP_RETURN, so it is not the single-transaction case '
                + 'this pair needs as its other half')
                .toBeVisible({ timeout: 30_000 });
        });

        await test.step('the chunked payload exports commit and reveal together, never the commit alone', async () => {
            // Return through the result screen's own control; re-selecting the route keeps the result mounted.
            await page.getByRole('button', { name: 'Build Another', exact: true }).click();
            await stageIssue(page, TICK_LONG, LONG_DESCRIPTION);
            await approveConfirm(page, 'the chunked watcher build');

            const main = page.getByRole('main');
            const notice = page.getByTestId('result-screen-notice');
            await expect(notice, 'the chunked build did not reach the bundle export')
                .toContainText('Bundle ready for your signer', { timeout: 120_000 });
            await expect(notice, 'the bundle notice does not tell the signer to sign the commit before the reveal')
                .toContainText('Sign the commit, then the reveal. Both are in this bundle.');
            for (const phase of ['Phase 1: Commit', 'Phase 2: Reveal']) {
                await expect(main.getByText(phase, { exact: true }), `the bundle does not list ${phase}`)
                    .toBeVisible();
            }
            await expect(main.getByText(/too large for one transaction/i),
                'the wallet refused an action it can now export whole')
                .toHaveCount(0);
            // Offer no lone unsigned code: the commit alone spends coin into a script only the reveal opens.
            await expect(hexBox(page),
                'the wallet offered a lone unsigned transaction for a chunked action, which is the '
                + 'commit with no reveal')
                .toHaveCount(0);
            await expect(main.getByRole('button', { name: new RegExp(`^From\\b.*${source}`) }),
                'the bundle does not name the funded address it spends from')
                .toBeVisible();

            const saved = page.waitForEvent('download', { timeout: 30_000 });
            await main.getByRole('button', { name: 'Save File', exact: true }).click();
            const file = await saved;
            expect(file.suggestedFilename(), 'Save File did not export the one-bundle hand-off')
                .toBe('xchain-watcher-bundle.xcw');
            const read = readWatcherBundle(await readFile(await file.path(), 'utf8'));
            const { bundle } = read;

            expect(['P2SH', 'P2WSH', 'TAPROOT'], 'the long payload did not chunk, so this pair no longer '
                + 'differs in encoding').toContain(bundle.carrier);
            expect(bundle.chainId, 'the bundle was built for another chain').toBe(REGTEST_CHAIN_ID);
            expect(read.commitTxid, 'the commit PSBT is not the transaction the bundle names')
                .toBe(bundle.commitTxid);
            expect(read.revealSpends, 'the reveal does not spend the commit it ships with, so signing '
                + 'both still leaves the carrier unopened').toContain(read.commitTxid);
            expect(read.revealTxid, 'the bundle carries the commit twice').not.toBe(read.commitTxid);

            const total = BigInt(bundle.commitFeeSats) + BigInt(bundle.revealFeeSats);
            for (const [label, sats] of [
                ['Commit fee', bundle.commitFeeSats],
                ['Reveal fee', bundle.revealFeeSats],
                ['Total', total],
            ]) {
                await expect(bundleFeeValue(page, label), `the ${label} on screen is not the exported bundle's`)
                    .toContainText(satsAsCoin(sats));
            }

            // Continue to the import screen, which checks the signed pair against this bundle.
            const importSigned = main.getByRole('button', { name: 'Import Signed Bundle', exact: true });
            await expect(importSigned, 'the bundle screen offers no way to bring the signed pair back')
                .toBeVisible();
            await importSigned.click();
            await expect(page.getByText('Bundles and single PSBTs both work. Commit and reveal are checked together.'),
                'Import Signed Bundle did not open the import screen for this bundle')
                .toBeVisible({ timeout: 30_000 });
        });
    });
});
