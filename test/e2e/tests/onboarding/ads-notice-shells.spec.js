// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Rendered gate for the Automatic Donations notice. The notice informs
// and does not ask: one Continue button, no decline or skip control, no
// field or switch, no per-chain amount, and Continue leaves the ads setting
// untouched so the default (on) still holds on Home.
//
// The static smoke reads source; this spec reads the rendered screen after a
// fresh create and after a mnemonic import, at each shell's viewport:
// web narrow and wide, popup size, desktop and phone.

import {
    DEFAULT_PASSWORD,
    answerPhraseWalletQuestion,
    backToSettingsList,
    completeRecoveryPhraseChallenge,
    readRecoveryPhrase,
    dismissIntroCarousel,
    expect,
    nav,
    openAutomaticDonations,
    test,
    unlockedAnyScreen,
} from '../../fixtures/wallet.js';
import { kdfStepTimeout } from '../../timeout-budget.js';

// The recovery phrase shows during create: no screenshot, trace or video.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });

const KNOWN_BIP39 =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const SHELLS = [
    { shell: 'W', width: 360, height: 800 },
    { shell: 'W', width: 1440, height: 900 },
    { shell: 'X', width: 360, height: 600 },
    { shell: 'D', width: 1280, height: 800 },
    { shell: 'M', width: 412, height: 869 },
];

const DECLINE_COPY = /decline|skip|not now|no thanks|maybe later|turn off|disable|opt out|cancel/i;
// The approved notice states the wallet-wide fiat defaults (Held 2 ruling,
// 2026-11-17); a per-chain coin amount would still be wrong.
const CHAIN_AMOUNT_COPY = /\b(sats?|satoshis?|LTC|DOGE|BTC|XCP)\b|\d,\d{3}/i;

const noticeHeading = (page) =>
    page.getByRole('heading', { name: 'Automatic Donations', exact: true });

async function assertNotice(page) {
    await expect(noticeHeading(page)).toBeVisible({ timeout: kdfStepTimeout() });
    const form = page.getByRole('form', { name: 'Automatic Donations' });
    await expect(form, 'the notice is a form-page surface').toBeVisible();

    // The header Back is disabled on the notice after create and after import.
    const back = page.getByRole('button', { name: /^Back to (previous step|wallet setup)$/ });
    await expect(back, 'the notice header carries Back').toHaveCount(1);
    await expect(back, 'the notice header Back is disabled').toBeDisabled();

    // Exactly one visible button on the whole screen, named Continue.
    const buttons = page.getByRole('button');
    const visible = [];
    for (let i = 0; i < await buttons.count(); i += 1) {
        const button = buttons.nth(i);
        // The header Back is inert on this screen; an enabled one is a second way out.
        if (await button.isVisible() && await button.isEnabled()) visible.push((await button.innerText()).trim() || await button.getAttribute('aria-label'));
    }
    expect(visible, 'enabled visible buttons on the notice').toEqual(['Continue']);
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();

    // No decline or skip control of any kind, and no field, checkbox or switch.
    await expect(page.getByRole('button', { name: DECLINE_COPY })).toHaveCount(0);
    await expect(page.getByRole('link', { name: DECLINE_COPY })).toHaveCount(0);
    const controls = page.locator(
        'input, select, textarea, [role="checkbox"], [role="switch"], [role="radio"], '
        + '[role="textbox"], [role="combobox"], [role="slider"]',
    );
    expect(await controls.count(), 'form controls on the notice').toBe(0);

    // The fiat defaults from the schema, and no per-chain amount.
    const text = await form.innerText();
    expect(text, 'notice states the per-transaction default').toContain('$0.05');
    expect(text, 'notice states the send-at default').toContain('$5.00');
    expect(text, 'notice text carries a per-chain amount').not.toMatch(CHAIN_AMOUNT_COPY);

    // A notice: one info notice whose title is the subtitle and whose body is
    // three statement paragraphs, then one action.
    const notice = form.locator('[data-tone="info"]');
    expect(await notice.count(), 'one info notice').toBe(1);
    expect(await notice.locator('p').count(), 'statement paragraphs').toBe(3);
    expect(await form.locator('ul, ol').count(), 'no list on the notice').toBe(0);
    expect(await form.getByRole('button').count(), 'actions inside the notice').toBe(1);
}

// The create walk up to the notice; the shared createWallet helper answers it.
async function createToNotice(page) {
    await page.getByRole('button', { name: 'Create new wallet' }).click();
    await page.getByLabel('Password', { exact: true }).fill(DEFAULT_PASSWORD);
    // Exact or by role: each field's 'About ...' help tip (U57) carries its label too.
    await page.getByRole('textbox', { name: /^Confirm( password)?$/ }).fill(DEFAULT_PASSWORD);
    const next = page.getByRole('button', { name: 'Next' });
    await expect(next).toBeEnabled({ timeout: 30_000 });
    await next.click();
    const words = await readRecoveryPhrase(page);
    await page.getByRole('checkbox', { name: /written down|saved my recovery phrase/i }).check();
    await page.getByRole('button', { name: 'Verify recovery phrase' }).click();
    await completeRecoveryPhraseChallenge(page, words);
    await page.getByRole('button', { name: 'Create wallet' }).click();
}

async function continueToHome(page) {
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(unlockedAnyScreen(page)).toBeVisible({ timeout: kdfStepTimeout() });
    // The ads setting is not written: the default (on) still holds in Settings.
    await openAutomaticDonations(page);
    const perTransaction = page.getByRole('combobox', { name: 'Per transaction', exact: true });
    await expect(perTransaction).toBeVisible();
    await expect(perTransaction, 'Continue leaves the default on').toHaveText(/\$0\.05/);
    await expect(page.getByTestId('ads-hero')).toContainText('$0.05 per transaction');
    await backToSettingsList(page);
    if (await nav(page).count() === 0) {
        await page.getByRole('button', { name: 'Back', exact: true }).click();
    }
    await expect(unlockedAnyScreen(page)).toBeVisible();
}

for (const { shell, width, height } of SHELLS) {
    test.describe(`${shell} ${width}x${height}`, () => {
        test.use({ viewport: { width, height } });

        test(`${shell} ${width}x${height}: notice after a fresh create`, async ({ page }) => {
            await page.goto('/');
            await dismissIntroCarousel(page);
            // Walk create up to the notice without answering it.
            await createToNotice(page);
            await assertNotice(page);
            await continueToHome(page);
        });

        test(`${shell} ${width}x${height}: notice after a mnemonic import`, async ({ page }) => {
            await page.goto('/');
            await dismissIntroCarousel(page);
            await page.getByRole('button', { name: 'Import wallet' }).click();
            await page.getByLabel('Recovery phrase', { exact: true }).fill(KNOWN_BIP39);
            await page.getByLabel('Wallet name', { exact: true }).fill('Notice Import');
            await page.getByLabel('Password', { exact: true }).fill(DEFAULT_PASSWORD);
            await page.getByRole('textbox', { name: /^Confirm( password)?$/ }).fill(DEFAULT_PASSWORD);
            await page.getByRole('button', { name: 'Import' }).click();
            await answerPhraseWalletQuestion(page, page.getByRole('heading', { name: 'Automatic Donations', exact: true }));
            await assertNotice(page);
            await continueToHome(page);
        });
    });
}
