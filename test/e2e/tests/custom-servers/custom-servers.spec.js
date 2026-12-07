// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createWallet, expect, gotoSection, openSettings, test } from '../../fixtures/wallet.js';
import { enableDeveloperMode, switchToRegtest, unlockAfterReload } from '../../fixtures/regtest.js';
import {
    serveDefaultRegtestEndpoints,
    startStubEndpoints,
    STUB_BALANCE,
    STUB_CHAIN_ID,
    STUB_COIN,
    STUB_TICK,
} from '../../fixtures/stubEndpoints.js';

const WALLET_UNLOCK = 'customserverpassword123';

async function openRegtestEndpoints(page) {
    await openSettings(page);
    const main = page.getByRole('main');
    await main.getByRole('button', { name: /^Network and Fees\b/ }).click();
    await main.getByRole('button', { name: /^Network endpoints\b/ }).click();
    await main.getByRole('button', { name: /^Bitcoin · regtest\b/ }).click();
    await expect(main.getByLabel('Explorer URL', { exact: true })).toBeVisible();
    return main;
}

async function fillEndpoints(main, endpoints) {
    await main.getByLabel('Explorer URL', { exact: true }).fill(endpoints.explorerUrl);
    await main.getByLabel('Encoder URL', { exact: true }).fill(endpoints.encoderUrl);
    await main.getByLabel('Hub URL', { exact: true }).fill(endpoints.hubUrl);
}

async function saveAndUnlock(page, main) {
    const save = main.getByRole('button', { name: 'Save Endpoints', exact: true });
    const loaded = page.waitForEvent('load');
    await save.click();
    await loaded;
    await unlockAfterReload(page, WALLET_UNLOCK);
}

function stubBalanceRow(page) {
    return page.locator(`[data-balance-key="${STUB_CHAIN_ID}:${STUB_TICK}"]`);
}

test('a reachable custom server persists and an unreachable replacement is refused', async ({ page }) => {
    await page.route(/^http:\/\/localhost:(18080|10000|3123|3223)\//, (route) => route.abort('connectionrefused'));
    await serveDefaultRegtestEndpoints(page);
    const endpoints = await startStubEndpoints();
    try {
        await createWallet(page, { password: WALLET_UNLOCK, waitForBalances: false });

        await test.step('save the reachable explorer, encoder, and hub', async () => {
            await openSettings(page);
            await enableDeveloperMode(page);
            const main = await openRegtestEndpoints(page);
            await fillEndpoints(main, endpoints);
            await saveAndUnlock(page, main);
            await gotoSection(page, 'Home');
            await switchToRegtest(page, WALLET_UNLOCK);
        });

        await test.step('Home reads the known balance from the custom explorer', async () => {
            await gotoSection(page, 'Home');
            await expect(stubBalanceRow(page)).toContainText(STUB_BALANCE, { timeout: 60_000 });
            expect(endpoints.requests.some(({ pathname }) => (
                pathname === `/${STUB_COIN}/api/balances`
                || pathname.startsWith(`/${STUB_COIN}/api/address/`)
            ))).toBe(true);
        });

        await test.step('a reload keeps using the saved custom explorer', async () => {
            const before = endpoints.requests.length;
            await page.reload();
            await unlockAfterReload(page, WALLET_UNLOCK);
            await gotoSection(page, 'Home');
            await expect(stubBalanceRow(page)).toContainText(STUB_BALANCE, { timeout: 60_000 });
            expect(endpoints.requests.slice(before).some(({ pathname }) => (
                pathname === `/${STUB_COIN}/api/balances`
                || pathname.startsWith(`/${STUB_COIN}/api/address/`)
            ))).toBe(true);
        });

        await test.step('an unreachable explorer is refused without changing the stored value', async () => {
            const main = await openRegtestEndpoints(page);
            await main.getByLabel('Explorer URL', { exact: true }).fill(endpoints.unreachableUrl);
            await main.getByRole('button', { name: 'Save Endpoints', exact: true }).click();
            await expect(main.getByRole('alert').filter({ hasText: /Explorer/i }).first())
                .toBeVisible({ timeout: 30_000 });
            expect(endpoints.requests.some(({ pathname }) => pathname.startsWith('/unreachable'))).toBe(true);

            await page.reload();
            await unlockAfterReload(page, WALLET_UNLOCK);
            await gotoSection(page, 'Home');
            const persisted = await openRegtestEndpoints(page);
            await expect(persisted.getByLabel('Explorer URL', { exact: true })).toHaveValue(endpoints.explorerUrl);
            await expect(persisted.getByLabel('Encoder URL', { exact: true })).toHaveValue(endpoints.encoderUrl);
            await expect(persisted.getByLabel('Hub URL', { exact: true })).toHaveValue(endpoints.hubUrl);
        });
    } finally {
        await endpoints.close();
    }
});
