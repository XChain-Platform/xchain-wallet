// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A wallet imported from an older 12-word phrase, beside a first wallet: the
// upgrade asks for the password already in use and refuses another one before
// it shows a phrase, and its notification lists as read and never counts for
// the bell. Also: an address that is not active offers Set active first.

import {
    acknowledgeImportNotice,
    createWallet,
    DEFAULT_PASSWORD,
    expect,
    openPaletteCommand,
    openWalletPicker,
    switchToWallet,
    test,
    unlockButton,
    unlockWallet,
} from '../../fixtures/wallet.js';

// A made-up phrase from the legacy word list; it holds nothing.
const OLDER_PHRASE = 'explode gaze wolf admit nice charm except three any guitar into color';
const OLDER_WALLET = 'Old Phrase Wallet';

test.use({ viewport: { width: 402, height: 874 } });

const bell = (page) => page.getByRole('region', { name: 'App header' }).getByRole('button', { name: /^Notifications/ });

async function openWithOlderWallet(page) {
    await createWallet(page, { name: 'Main Wallet' });
    await openWalletPicker(page);
    await page.getByRole('button', { name: 'Add Wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Import wallet' }).click();
    await page.getByRole('button', { name: /^Wallet type:/ }).click();
    await page.getByRole('option', { name: /^FreeWallet \/ Dogewallet \/ PartyWallet/ }).click();
    await page.getByRole('textbox', { name: /^Recovery phrase/ }).fill(OLDER_PHRASE);
    await page.getByLabel('Wallet name', { exact: true }).fill(OLDER_WALLET);
    await page.getByLabel('Vault password', { exact: true }).fill(DEFAULT_PASSWORD);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await acknowledgeImportNotice(page, 'off');
    await switchToWallet(page, OLDER_WALLET);
}

async function walletNames(page) {
    await openWalletPicker(page);
    const rows = page.getByRole('main').getByRole('listitem');
    await expect(rows.first()).toBeVisible();
    return rows.allInnerTexts();
}

test('the upgrade refuses another password on step 1 and leaves the wallet list alone', async ({ page }) => {
    await openWithOlderWallet(page);
    const before = await walletNames(page);

    await page.getByRole('main').getByRole('button', { name: new RegExp(OLDER_WALLET) }).first().click();
    await page.getByRole('button', { name: /^Upgrade recovery phrase/ }).click();
    await expect(page.getByText('Step 1 of 3: Set up the new wallet')).toBeVisible();
    await expect(page.getByText(/This upgrade is optional\. The wallet you imported keeps working without it\./)).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(1);

    const password = page.getByLabel('Vault password', { exact: true });
    await password.fill('another-password-1');
    await page.getByRole('button', { name: 'Generate Recovery Phrase' }).click();
    await expect(page.getByRole('alert', { name: 'Form errors' })).toContainText('Incorrect password.', { timeout: 60_000 });
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('Step 1 of 3: Set up the new wallet')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reveal Recovery Phrase' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Back to previous screen' }).first().click();
    expect(await walletNames(page)).toEqual(before);
});

const INBOX_KEY = 'xchain.alertInbox.v1';
const storedInbox = (page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || '[]'), INBOX_KEY);
const row = (page, title) => page.getByRole('main').getByRole('listitem').filter({ hasText: title });
const home = (page) => page.getByRole('navigation', { name: 'Bottom navigation' }).getByRole('button', { name: 'Home', exact: true });

// Stores one unread notification the way the app records them, then tells the bell.
async function recordPriceAlert(page) {
    await page.evaluate((key) => {
        const rows = JSON.parse(window.localStorage.getItem(key) || '[]');
        rows.unshift({ id: 'price-e2e', type: 'price', title: 'BTC price alert', message: 'BTC moved.', at: Date.now(), read: false });
        window.localStorage.setItem(key, JSON.stringify(rows));
        window.dispatchEvent(new Event('xc:notifications-changed'));
    }, INBOX_KEY);
}

async function reload(page) {
    await page.reload();
    await expect(unlockButton(page).or(bell(page)).first()).toBeVisible({ timeout: 60_000 });
    if (await unlockButton(page).isVisible()) await unlockWallet(page);
}

test('the older phrase notification lists as read and never counts for the bell', async ({ page }) => {
    await openWithOlderWallet(page);
    const older = row(page, 'Older recovery phrase format');

    // Right after the import: listed with its text, read, and nothing on the bell.
    await bell(page).click();
    await expect(older).toContainText('Wallet works. Upgrading is optional.');
    await expect(older.getByLabel('Unread', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mark all read' })).toBeDisabled();
    await expect(bell(page)).not.toHaveAttribute('data-unread');
    await home(page).click();
    await expect(bell(page)).not.toHaveAttribute('data-unread');

    // Nothing was stored for it, so a wallet already on a device gets the same.
    expect((await storedInbox(page)).map((entry) => entry.id)).not.toContain('legacy-format');

    // Another notification still counts, alone, also after a reload.
    await recordPriceAlert(page);
    await expect(bell(page)).toHaveAttribute('data-unread', '1');
    await reload(page);
    await expect(bell(page)).toHaveAttribute('data-unread', '1');
    await bell(page).click();
    await expect(row(page, 'BTC price alert').getByLabel('Unread', { exact: true })).toHaveCount(1);
    await expect(older.getByLabel('Unread', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(bell(page)).not.toHaveAttribute('data-unread');

    // A click on the item still opens the upgrade.
    await bell(page).click();
    await older.getByRole('button').click();
    await expect(page.getByText('Step 1 of 3: Set up the new wallet')).toBeVisible();
});

test('an address that is not active offers Set active first', async ({ page }) => {
    await createWallet(page);
    await openPaletteCommand(page, 'Addresses');
    const rows = page.getByRole('button', { name: /^View address / });
    await expect(rows.first()).toBeVisible();
    // Each coin starts with one address, the active one, so a second is added.
    const idle = rows.filter({ hasNotText: 'Active' });
    await page.getByRole('button', { name: 'Add or import address' }).click();
    await page.getByRole('menuitem', { name: 'Add address' }).click();
    await page.getByTestId('add-address-generate').click();
    await expect(idle.first()).toBeVisible({ timeout: 60_000 });
    await idle.first().click();
    const actions = page.getByRole('list', { name: 'Actions', exact: true }).getByRole('button');
    await expect(actions.first()).toHaveAccessibleName(/^Set active/);
    await expect(actions.nth(1)).toHaveAccessibleName(/^Receive/);
    await expect(actions.filter({ hasText: 'Set active' })).toHaveCount(1);
});
