// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The two halves of a tester's report, driven end to end on regtest.
//
// 1. CONTACTS SURVIVE A WIPE THROUGH THE SEED. A contact lives only
//    in the vault, and a browser that purges site data on quit erases the
//    vault. The wallet's answer is the on-chain label publish (§19.5.2) plus a
//    restore on import, and before this the restore half was never called.
//    This spec adds a contact, expects the Contacts screen to say the edit is
//    only on this device and to open Backup, publishes from there, then
//    imports the same words in a browser context that has never held a
//    wallet (the purge, as Playwright can stage it) and expects the contact
//    back on the Contacts screen with nothing typed but the phrase.
//
//    The fresh import starts on MAINNET while the payload sits on this venue's
//    regtest chain, which is exactly the tester's shape (published on testnet,
//    re-imported onto a wallet that opens on mainnet): the restore has to
//    search every chain the registry knows, not the active set.
//
// 2. A FAILED SEND IS VISIBLE IN HISTORY. A send the wallet gave up on
//    left no row anywhere before this. Here a permanent broadcast rejection is
//    injected at the encoder boundary (the signature and the classification
//    path are real), and History must show the failure with its reason and
//    let the user remove it.
//
// RUN IT ON LITECOIN, the venue the publish spec is verified on:
//   cd test/e2e && XC_REGTEST_COIN=RLTC XC_REGTEST_SSH_HOST=<venue host> \
//       npx playwright test --config=playwright.regtest.config.js \
//       tests/onboarding/label-restore-and-failed-send.regtest.spec.js

import {
    acknowledgeDonationNotice,
    createWallet,
    dismissIntroCarousel,
    expect,
    gotoSection,
    LICENSE_ACCEPTED_AT_KEY,
    LICENSE_ACCEPTED_VERSION_KEY,
    mainButton,
    openPaletteCommand,
    test,
    openedWalletHome,
} from '../../fixtures/wallet.js';
import {
    approveConfirm,
    expectConfirmModal,
    failBroadcast,
    fundAddress,
    readReceiveAddress,
    REGTEST_ADDRESS_RE,
    REGTEST_CHAIN_LABEL,
    REGTEST_COIN,
    REGTEST_DESTINATION,
    selectVenueChain,
    selectVenueSendAsset,
    switchToRegtest,
    unlockAfterReload,
    waitForValidAction,
} from '../../fixtures/regtest.js';
import { kdfStepTimeout } from '../../timeout-budget.js';
import { LICENSE_VERSION } from '../../../../packages/core/src/buildInfo.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'regtestpassword123';
/**
 * One FILE publish (miner fees only) plus one 0.01 native send that must pass
 * the form's balance check to reach the broadcast it is meant to fail.
 */
const FUNDING = REGTEST_COIN === 'RBTC' ? 0.04 : 2;
const SEND_AMOUNT = '0.01';
const BASE_URL = `http://localhost:${Number(process.env.XC_PREVIEW_PORT) || 4183}`;

const RUN_TAG = String(Date.now()).slice(-8);
const CONTACT_CANARY = `ZQ7RST${RUN_TAG}`;

/** A browser context that has never held a wallet, license gate pre-accepted. */
async function freshContext(browser) {
    const context = await browser.newContext();
    await context.addInitScript(
        ([atKey, versionKey, version]) => {
            try {
                window.localStorage.setItem(atKey, new Date().toISOString());
                window.localStorage.setItem(versionKey, version);
            } catch { /* the gate renders and the spec fails loudly */ }
        },
        [LICENSE_ACCEPTED_AT_KEY, LICENSE_ACCEPTED_VERSION_KEY, LICENSE_VERSION],
    );
    return context;
}

/** The words typed, the name given, nothing else: the tester's re-import. */
async function importFromPhrase(page, words, name) {
    await page.goto(BASE_URL);
    await dismissIntroCarousel(page);
    await page.getByRole('button', { name: 'Import wallet' }).click();
    await fieldByLabel(page, 'Recovery phrase').fill(words.join(' '));
    await fieldByLabel(page, 'Wallet name').fill(name);
    await fieldByLabel(page, 'Password').fill(PASSWORD);
    await page.getByLabel(/^Confirm( password)?$/).fill(PASSWORD);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await acknowledgeDonationNotice(page, 'off');
    await expect(openedWalletHome(page), 'the import never reached an unlocked wallet')
        .toBeVisible({ timeout: kdfStepTimeout() });
}

test.describe(`contacts restore on import and failed sends in History, on ${REGTEST_CHAIN_LABEL}`, () => {
    test.use({ actionTimeout: 30_000 });
    test.setTimeout(1_800_000);

    test('a contact published from the Contacts nudge comes back on a bare re-import, and a failed send shows in History', async ({ page, browser }) => {
        let words;
        let owner;
        let publishTxid;

        await test.step('create, switch to regtest, fund the address the publish signs from', async () => {
            words = await createWallet(page, { password: PASSWORD, name: 'Label Owner' });
            await switchToRegtest(page, PASSWORD);
            owner = await readReceiveAddress(page);
            expect(owner, `Receive gave no ${REGTEST_CHAIN_LABEL} address`).toMatch(REGTEST_ADDRESS_RE);
            await fundAddress(owner, FUNDING);
            await page.reload();
            await unlockAfterReload(page, PASSWORD);
        });

        await test.step('add a contact; the Contacts screen says it is only on this device and opens Backup', async () => {
            await openPaletteCommand(page, 'Contacts');
            await page.getByRole('button', { name: /^(Add contact|Create first contact)$/ }).click();
            await page.getByRole('textbox', { name: 'Name' }).fill(CONTACT_CANARY);
            await page.getByRole('textbox', { name: 'Address' }).fill(owner);
            await page.getByRole('button', { name: 'Create contact', exact: true }).first().click();
            await expect(page.getByText(CONTACT_CANARY).first(), 'the contact was never saved')
                .toBeVisible({ timeout: 30_000 });

            // The publish nudge: the unpublished edit is named where it was made,
            // and the one real button on the row lands on Backup.
            const nudge = page.locator('#contacts-publish-nudge');
            await expect(nudge, 'the Contacts screen never said the edit is unpublished')
                .toBeVisible({ timeout: 30_000 });
            await expect(nudge).toContainText(/only on this device/);
            await nudge.getByRole('button', { name: 'Open Backup' }).click();

            // Open Backup lands on the whole Backup section (the 'backup'
            // subpage, as the palette's Backup entry does), not on the Backup
            // and Recovery row list: one card per action, Publish labels
            // on-chain among them with its own Publish Now button.
            const main = page.getByRole('main');
            await expect(main.getByRole('heading', { name: 'Publish labels on-chain', exact: true }),
                'Open Backup did not land on the Backup section')
                .toBeVisible({ timeout: 30_000 });
        });

        await test.step('publish the labels from Backup and wait for the chain to accept the FILE', async () => {
            const main = page.getByRole('main');
            // Publish Now opens the publish form in place of its card.
            await main.getByRole('button', { name: /^Publish Now\b/ }).click();
            // The network is the standard Network field and its full-screen list.
            await selectVenueChain(main, 'Network');
            // An unlocked session publishes with its pooled signer and asks no
            // password (2026-11-14); fill it only when the form shows it.
            const password = fieldByLabel(page, 'Wallet password');
            if (await password.count()) await password.fill(PASSWORD);
            await main.getByRole('button', { name: 'Publish Labels', exact: true }).click();
            // The publish signs through the shared confirm screen, which opens
            // in place of the form. When it never opens, the fixture reports
            // the error the form put above it instead of a missing locator.
            await expectConfirmModal(page, 'the label publish', 120_000);
            await approveConfirm(page, 'the label publish');
            await expect(main.getByText('✓ Labels published'), 'the publish never reported success')
                .toBeVisible({ timeout: 180_000 });
            publishTxid = (await main.innerText()).match(/[0-9a-f]{64}/)?.[0];
            expect(publishTxid, 'the report shows no txid').toMatch(/^[0-9a-f]{64}$/);
            await main.getByRole('button', { name: 'Done', exact: true }).click();

            await waitForValidAction(publishTxid);
        });

        await test.step('re-import the phrase in a browser that never held a wallet: the contact is back', async () => {
            const context = await freshContext(browser);
            try {
                const restored = await context.newPage();
                await importFromPhrase(restored, words, 'Restored Owner');

                // The toast is the wallet's own claim; the list below is the
                // proof. The toast is short-lived, so it is checked softly.
                await expect.soft(restored.getByText(/Restored 1 contact/),
                    'the import did not announce the restored contact')
                    .toBeVisible({ timeout: 20_000 });

                await openPaletteCommand(restored, 'Contacts');
                await expect(restored.getByText(CONTACT_CANARY).first(),
                    'the contact published under this seed did not come back on import')
                    .toBeVisible({ timeout: 60_000 });
                // And the nudge stays quiet: nothing on this device is unpublished.
                await expect(restored.locator('#contacts-publish-nudge')).toHaveCount(0);
            } finally {
                await context.close();
            }
        });

        await test.step('a send whose broadcast is permanently rejected shows in History as failed, with its reason', async () => {
            await gotoSection(page, 'Send');
            await selectVenueSendAsset(page);
            await failBroadcast(page, 'permanent');
            await fieldByLabel(page, 'To').fill(REGTEST_DESTINATION);
            await page.getByRole('textbox', { name: /^Amount/ }).fill(SEND_AMOUNT);
            await mainButton(page, 'Send').click();
            await expectConfirmModal(page, 'this action', 30_000);
            await approveConfirm(page);
            await expect(page.getByRole('alert').first(), 'the rejected broadcast raised no error')
                .toBeVisible({ timeout: 120_000 });
            await page.unroute(/.*/);

            await openPaletteCommand(page, 'History');
            const failedRow = page.locator('[data-pending-state="failed"]').first();
            await expect(failedRow, 'History shows no failed row for the rejected send')
                .toBeVisible({ timeout: 60_000 });
            // Expect no "never sent" claim: the payment itself may have used those coins.
            await expect(failedRow).toContainText(/Failed$/);

            // Open it: the action detail says to check activity first in
            // its error notice, keeps the node's own text in the Details
            // view's Failure details row, and offers the way out as the
            // Actions view's "Remove from history" row (G101 rows are
            // sentence case).
            await failedRow.locator('xpath=ancestor::button[1]').click();
            const failedPanel = page.getByRole('region', { name: 'Transaction details' });
            await expect(failedPanel.getByRole('alert').filter({ hasText: /Check your activity first: it may already have gone through\./ }),
                'the failed detail does not say to check activity first')
                .toBeVisible({ timeout: 30_000 });
            await expect(failedPanel.getByText(/^Reason: /), 'the raw reason is still in the prose')
                .toHaveCount(0);
            const views = failedPanel.getByRole('tablist', { name: 'Action View' });
            await views.getByRole('tab', { name: 'Details' }).click();
            await expect(failedPanel.getByRole('tabpanel', { name: 'Details' }).getByText(/bad-txns-inputs-missingorspent/),
                'the Failure details row is not the node\'s rejection')
                .toBeVisible();
            await views.getByRole('tab', { name: 'Actions' }).click();
            await failedPanel.getByRole('tabpanel', { name: 'Actions' })
                .getByRole('button', { name: /^Remove from history\b/ }).click();

            // Gone from the list, and only that row.
            await expect(page.locator('[data-pending-state="failed"]'),
                'the failed row survived Remove from history')
                .toHaveCount(0, { timeout: 60_000 });
        });
    });
});
