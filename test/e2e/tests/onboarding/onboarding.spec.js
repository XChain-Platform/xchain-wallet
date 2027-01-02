// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Onboarding golden path (§39 Phase 1 delivery contract).
//
//   1. Fresh browser -> landing is the Welcome / Onboarding screen.
//   2. Create path: password -> mnemonic -> verify -> ADS consent -> Home.
//   3. Lock -> Locked -> unlock with same password -> Home.
//   4. Import path: a known-good BIP39 vector lands on Home.
//
// The create walk itself lives in the shared fixture (see
// fixtures/wallet.js): it is the single most-changed surface in the app
// and every spec needs it.
//
// Sign + broadcast are blocked by the dev-SDK stub; those specs land
// alongside real SDK wiring.

import {
    acknowledgeImportNotice,
    answerPhraseWalletQuestion,
    createWallet,
    expect,
    dismissIntroCarousel,
    lockButton,
    lockWallet,
    nav,
    revealRecoveryPhrase,
    test,
    unlockWallet,
} from '../../fixtures/wallet.js';

// BIP39 test vector from the SLIP-0039 spec (known-good 12-word phrase).
const KNOWN_BIP39 =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test.describe('onboarding', () => {
    test('welcome screen offers the entry paths', async ({ page }) => {
        await page.goto('/');
        await dismissIntroCarousel(page);

        await expect(page.getByRole('heading', { name: 'XChain Wallet' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Create new wallet' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Import wallet' })).toBeVisible();
    });

    test('create → lock → unlock round-trip', async ({ page }) => {
        await createWallet(page, { name: 'E2E', password: 'password1234' });

        // Home: reached after KDF + vault save
        await expect(nav(page).getByRole('button', { name: 'Send', exact: true })).toBeEnabled();

        await lockWallet(page);
        // Unlock round-trip: proves kdfParams persisted correctly
        await unlockWallet(page, 'password1234');

        await expect(lockButton(page)).toBeVisible();
    });

    test('the recovery-phrase challenge rejects a wrong word', async ({ page }) => {
        await page.goto('/');
        await dismissIntroCarousel(page);
        await page.getByRole('button', { name: 'Create new wallet' }).click();
        await page.getByLabel('Password', { exact: true }).fill('password1234');
        await page.getByLabel('Confirm password', { exact: true }).fill('password1234');
        await page.getByRole('button', { name: 'Next' }).click();

        // Mnemonic display stage
        await revealRecoveryPhrase(page);
        await page.getByRole('checkbox', { name: /saved my recovery phrase/i }).check();
        await page.getByRole('button', { name: 'Verify recovery phrase' }).click();

        // Deliberately wrong words: the wallet must not be created.
        const boxes = page.getByRole('textbox', { name: /^Word \d+$/ });
        await expect(boxes, 'the 12-word recovery phrase did not render its three challenges')
            .toHaveCount(3);
        for (const box of await boxes.all()) await box.fill('wrongword');
        await page.getByRole('button', { name: 'Create wallet' }).click();

        // Still on the verification stage; no wallet, no Home.
        await expect(
            page.getByRole('heading', { name: 'Verify Your Recovery Phrase' }),
        ).toBeVisible();
        await expect(lockButton(page)).toHaveCount(0);
    });

    test('wrong password surfaces inline', async ({ page }) => {
        // Seed a wallet first.
        await createWallet(page, { password: 'rightpassword' });
        await lockWallet(page);
        // Wrong password

        await page.getByLabel('Password', { exact: true }).fill('WRONG');
        await page.getByRole('button', { name: 'Unlock' }).click();

        await expect(page.getByRole('alert')).toHaveText(/incorrect password/i);
    });

    test('import an existing BIP39 mnemonic', async ({ page }) => {
        await page.goto('/');
        await dismissIntroCarousel(page);
        await page.getByRole('button', { name: 'Import wallet' }).click();

        // Import takes a known-good phrase to the Automatic Donations
        // notice, and Continue from there to an unlocked wallet.
        await page.getByLabel('Recovery phrase', { exact: true }).fill(KNOWN_BIP39);
        await page.getByLabel('Wallet name', { exact: true }).fill('Imported E2E');
        await page.getByLabel('Password', { exact: true }).fill('importpassword1');
        await page.getByLabel('Confirm password', { exact: true }).fill('importpassword1');
        await page.getByRole('button', { name: 'Import' }).click();
        const notice = page.getByRole('heading', { name: 'Automatic Donations', exact: true });
        await answerPhraseWalletQuestion(page, notice);

        // Asserted rather than tolerated: this is the golden path, and a
        // helper that quietly no-opped would let the notice disappear.
        await expect(
            notice,
            'an import did not end on the Automatic Donations notice',
        ).toBeVisible({ timeout: 90_000 });
        await acknowledgeImportNotice(page);

        await expect(lockButton(page)).toBeVisible({ timeout: 90_000 });
    });

    test('import rejects wrong word count', async ({ page }) => {
        await page.goto('/');
        await dismissIntroCarousel(page);
        await page.getByRole('button', { name: 'Import wallet' }).click();

        // 13 words: not a valid BIP39 count.
        await page.getByLabel('Recovery phrase', { exact: true }).fill('word '.repeat(13).trim());
        await page.getByLabel('Password', { exact: true }).fill('xxxxxxxxxx');
        await page.getByLabel('Confirm password', { exact: true }).fill('xxxxxxxxxx');
        await page.getByRole('button', { name: 'Import' }).click();

        // The field error and the form-errors summary both carry the message.
        await expect(page.getByRole('alert').filter({ hasText: 'Expected 12, 15, 18, 21, or 24 words, got 13.' }).first())
            .toBeVisible();
    });
});

test.describe('onboarding licence page', () => {
    test.use({ acceptLicense: false });

    test('starts with the logo and one title, without either header bar', async ({ page }) => {
        await page.goto('/');

        const logo = page.getByRole('img', { name: 'XChain Wallet' });
        const title = page.getByRole('heading', { name: 'License Agreement' });
        await expect(page.getByRole('region', { name: 'App header' })).toHaveCount(0);
        // U106: no top bar of any kind above the logo.
        await expect(page.getByRole('banner')).toHaveCount(0);
        await expect(title).toHaveCount(1);
        expect(await logo.evaluate((node, heading) => Boolean(
            node.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING
        ), await title.elementHandle())).toBe(true);
    });
});
