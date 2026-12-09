// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.


import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWallet, expect, gotoSection, openSettings, test } from '../../fixtures/wallet.js';
import {
    describeOffenders,
    documentOverflow,
    overflowingElements,
} from '../../fixtures/responsive.js';

const WALLET_SECRET = 'vcard-import-wallet';
const CONTACT_NAME = 'Orin Vale';
const VCARD_FILE = {
    name: 'google-3.0.vcf',
    mimeType: 'text/vcard',
    buffer: readFileSync(fileURLToPath(
        new URL('../../../unit/fixtures/vcard/google-3.0.vcf', import.meta.url),
    )),
};
const VIEWPORTS = [
    { name: 'phone', width: 412, height: 869 },
    { name: 'desktop', width: 1280, height: 800 },
];

async function settleLayout(page) {
    await page.evaluate(() => new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
}

async function expectNoHorizontalOverflow(page, label) {
    await settleLayout(page);
    const offenders = await overflowingElements(page);
    expect(
        offenders,
        `${label}: ${offenders.length} element(s) paint outside the viewport\n${describeOffenders(offenders)}`,
    ).toEqual([]);

    const { scrollWidth, clientWidth } = await documentOverflow(page);
    expect(
        scrollWidth,
        `${label}: the document scrolls sideways (${scrollWidth}px in ${clientWidth}px)`,
    ).toBeLessThanOrEqual(clientWidth + 1);
}

async function openBackupAndRecovery(page) {
    await openSettings(page);
    const back = page.getByRole('button', { name: 'Back to settings' }).filter({ visible: true }).first();
    if (await back.count()) await back.click();
    await page.getByRole('main').getByRole('button')
        .filter({ hasText: /^\s*Backup and Recovery/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Backup and Recovery', exact: true })).toBeVisible();
}

async function pickVcardFile(page) {
    await openBackupAndRecovery(page);
    await page.getByLabel('Contacts file to import', { exact: true }).setInputFiles(VCARD_FILE);
    await expect(page.getByRole('heading', { name: 'Review Import' })).toBeVisible();
}

function reviewRow(page) {
    return page.getByRole('main').getByRole('article').filter({ hasText: CONTACT_NAME });
}

for (const viewport of VIEWPORTS) {
    test(`a vCard import reviews, saves and flags a repeat on the ${viewport.name} viewport`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await createWallet(page, { password: WALLET_SECRET });

        await test.step('review the file as a new contact', async () => {
            await pickVcardFile(page);
            await expect(reviewRow(page)).toHaveCount(1);
            await expect(reviewRow(page).getByText('New', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} Review Import`);
        });

        await test.step('import it and find it in Contacts', async () => {
            await page.getByRole('button', { name: 'Import Contacts', exact: true }).click();
            await gotoSection(page, 'Contacts');
            await expect(page.getByRole('list', { name: 'Contacts' })
                .getByRole('button', { name: CONTACT_NAME, exact: true })).toBeVisible();
        });

        await test.step('importing the same file again marks it a duplicate', async () => {
            await pickVcardFile(page);
            await expect(reviewRow(page)).toHaveCount(1);
            await expect(reviewRow(page).getByText('Duplicate', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} duplicate Review Import`);
        });
    });
}
