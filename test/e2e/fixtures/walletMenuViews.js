// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect } from './wallet.js';

export const MENU_WALK_SKIP = Object.freeze(['scan']);

const ROW = '[data-wallet-menu-row]';

export function walletMenuViewIds(groups) {
    const ids = [];
    for (const group of groups) {
        for (const row of group.rows) {
            if (!ids.includes(row.id)) ids.push(row.id);
        }
    }
    return ids;
}

async function openMenu(page, openMenuLabel) {
    await page
        .getByRole('button', { name: openMenuLabel, exact: true })
        .filter({ visible: true })
        .first()
        .click();
    await expect(page.locator(ROW).filter({ visible: true }).first()).toBeVisible();
}

async function expectMenuClosed(page) {
    await expect(page.locator(ROW).filter({ visible: true })).toHaveCount(0);
}

export async function visibleWalletMenuViewIds(page, { openMenuLabel }) {
    await openMenu(page, openMenuLabel);
    const ids = await page.locator(ROW).evaluateAll(
        (rows) => rows.map((row) => row.getAttribute('data-wallet-menu-row')),
    );
    await page.keyboard.press('Escape');
    await expectMenuClosed(page);
    return ids;
}

export async function openWalletMenuView(page, id, { openMenuLabel }) {
    await openMenu(page, openMenuLabel);
    const row = page.locator(`[data-wallet-menu-row="${id}"]`).filter({ visible: true });
    if (await row.count() === 0) throw new Error(`Wallet menu row ${id} is missing`);
    await row.first().click();
    await expectMenuClosed(page);
}
