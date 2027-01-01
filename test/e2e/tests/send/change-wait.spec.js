// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createWallet, expect, gotoSection, openPaletteCommand, test } from '../../fixtures/wallet.js';
import { fieldByLabel } from '../../fixtures/fields.js';

const PASSWORD = 'change-wait-password';
const VALID_BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const WAITING = 'Waiting for the change from your last transaction. This usually takes less than a minute.';
const GIVEN_UP = "Your last transaction was sent, but its change isn't ready to spend yet. "
    + 'Wait a minute and try again. Nothing was signed or sent.';
const SPENT = 'aa'.repeat(32);
const CHANGE = 'bb'.repeat(32);

async function patchSource(page, glob, from, to) {
    await page.route(glob, async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const patched = source.replace(from, () => to);
        expect(patched, `the patched line is gone from ${glob}`).not.toBe(source);
        await route.fulfill({ response, body: patched });
    });
}

// The dev server cannot broadcast, so the wallet starts as it stands right after
// a send took its only coin; the change is listed once the test sets __changeListed.
async function startAfterASend(page) {
    await patchSource(page, '**/background/ownSpends.js*', 'let held = [];',
        `let held = [{ key: 'bitcoin-mainnet|${SPENT}:0', claim: 'first', until: Date.now() + 1800000, txid: '${CHANGE}', sent: true }];`);
    await patchSource(page, '**/src/hostBridge.js*', /async createTx\(\{ data, rawData, pubkey, customOutputs, change \}\) \{/,
        `async getUTXOs() {
            return [globalThis.__changeListed
                ? { txid: '${CHANGE}', vout: 1, value: 90000000 }
                : { txid: '${SPENT}', vout: 0, value: 100000000 }];
        },
        async createTx({ data, rawData, pubkey, customOutputs, change }) {
            globalThis.__builds = (globalThis.__builds || 0) + 1;`);
    await createWallet(page, { password: PASSWORD });
}

const builds = (page) => page.evaluate(() => globalThis.__builds || 0);
const listChange = (page) => page.evaluate(() => { globalThis.__changeListed = true; });
const waitDialog = (page) => page.getByRole('dialog', { name: WAITING });

async function pressSend(page) {
    await gotoSection(page, 'Send');
    const main = page.getByRole('main');
    await main.getByLabel('To', { exact: true }).fill(VALID_BTC);
    await main.getByRole('textbox', { name: /^Amount/ }).fill('0.01');
    await main.getByRole('button', { name: 'Send', exact: true }).click();
}

async function pressCreateToken(page) {
    await openPaletteCommand(page, 'Issue token');
    const main = page.getByRole('main');
    await fieldByLabel(main, 'Ticker').fill('CHAINED');
    await fieldByLabel(main, 'Max supply').fill('100');
    // The availability lookup starts after a 350 ms debounce.
    await page.waitForTimeout(500);
    await main.getByRole('button', { name: 'Issue Token', exact: true }).click();
}

for (const [name, press] of [['a send', pressSend], ['a new token', pressCreateToken]]) {
    test(`${name} right after another one waits for the change and then goes on by itself`, async ({ page }) => {
        test.slow();
        await startAfterASend(page);
        await press(page);

        await expect(waitDialog(page)).toBeVisible();
        await expect(waitDialog(page).getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
        await expect(page.getByTestId('confirm-modal')).toHaveCount(0);
        expect(await builds(page), 'nothing may be built during the wait').toBe(0);

        await listChange(page);
        await expect(page.getByTestId('confirm-modal')).toBeVisible({ timeout: 40_000 });
        await expect(waitDialog(page)).toHaveCount(0);
        expect(await builds(page)).toBe(1);
    });
}

test('Cancel ends the wait, keeps the form and builds nothing later', async ({ page }) => {
    test.slow();
    await startAfterASend(page);
    await pressSend(page);
    await expect(waitDialog(page)).toBeVisible();
    await waitDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(waitDialog(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByLabel('To', { exact: true })).toHaveValue(VALID_BTC);
    await listChange(page);
    // Longer than the longest pause between two looks.
    await page.waitForTimeout(12_000);
    await expect(page.getByTestId('confirm-modal')).toHaveCount(0);
    expect(await builds(page)).toBe(0);
});

test('a change that does not come ends the wait with a plain sentence', async ({ page }) => {
    test.slow();
    await startAfterASend(page);
    await pressSend(page);
    await expect(waitDialog(page)).toBeVisible();

    await expect(page.getByRole('alert').filter({ hasText: GIVEN_UP })).toBeVisible({ timeout: 100_000 });
    await expect(waitDialog(page)).toHaveCount(0);
    expect(await builds(page)).toBe(0);
});
