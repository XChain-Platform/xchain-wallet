// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { createWallet, expect, gotoSection, test } from '../../fixtures/wallet.js';
import {
    describeOffenders,
    documentOverflow,
    overflowingElements,
} from '../../fixtures/responsive.js';

const WALLET_SECRET = 'e2e-profile-roundtrip-9271';
const CONTACT_NAME = 'E2E Grace';
const CONTACT_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const PHONE = '+1 202 555 0100';
const EMAIL = 'grace@example.com';
const STREET = '2 Dock Rd';
const CITY = 'Port';
const POSTAL_CODE = 'K1A 0B1';
const VIEWPORTS = [
    { name: 'phone', width: 412, height: 869 },
    { name: 'desktop', width: 1280, height: 800 },
];

function contactRow(page, name) {
    return page.getByRole('list', { name: 'Contacts' })
        .getByRole('button', { name, exact: true });
}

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

/** Picks one option of an IconSelect, found by the trigger's name (its label and current choice). */
async function pickOption(page, trigger, option) {
    await trigger.click();
    await page.getByRole('option', { name: option, exact: true }).click();
}

async function addField(page, kind) {
    await pickOption(page, page.getByRole('button', { name: 'Add Field: Add Field', exact: true }), kind);
}

async function openBackupAndRecovery(page) {
    await gotoSection(page, 'Settings');
    const back = page.getByRole('button', { name: 'Back to settings' }).filter({ visible: true }).first();
    if (await back.count()) await back.click();
    await page.getByRole('main').getByRole('button')
        .filter({ hasText: /^\s*Backup and Recovery/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Backup and Recovery', exact: true })).toBeVisible();
}

for (const viewport of VIEWPORTS) {
    test(`contact profile fields export as vCard and re-import as a duplicate on the ${viewport.name} viewport`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await createWallet(page, { password: WALLET_SECRET });

        await test.step('add a contact with a phone, an email and a shipping address', async () => {
            await gotoSection(page, 'Contacts');
            await page.getByRole('button', { name: 'Add contact', exact: true }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill(CONTACT_NAME);
            await page.getByRole('textbox', { name: 'Address', exact: true }).fill(CONTACT_ADDRESS);

            await addField(page, 'Phone');
            await page.getByRole('textbox', { name: 'Phone', exact: true }).fill(PHONE);
            await addField(page, 'Email');
            await page.getByRole('textbox', { name: 'Email', exact: true }).fill(EMAIL);
            await addField(page, 'Postal address');
            await pickOption(page, page.locator('#profile-postal-0-label'), 'Shipping');
            await page.getByRole('textbox', { name: 'Street', exact: true }).fill(STREET);
            await page.getByRole('textbox', { name: 'City', exact: true }).fill(CITY);
            await page.getByRole('textbox', { name: 'Postal code', exact: true }).fill(POSTAL_CODE);

            await expectNoHorizontalOverflow(page, `${viewport.name} filled profile form`);
            await page.getByRole('button', { name: 'Create contact', exact: true }).click();
            await expect(contactRow(page, CONTACT_NAME)).toBeVisible();
        });

        await test.step('read the profile fields back in Edit contact without saving', async () => {
            await contactRow(page, CONTACT_NAME).click();
            await page.getByRole('list', { name: 'Contact actions' })
                .getByRole('button', { name: /^Edit\b/ }).click();

            await expect(page.getByRole('textbox', { name: 'Phone', exact: true })).toHaveValue(PHONE);
            await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue(EMAIL);
            await expect(page.getByRole('textbox', { name: 'Street', exact: true })).toHaveValue(STREET);
            await expect(page.locator('#profile-postal-0-label')).toHaveAccessibleName('Type: Shipping');

            const back = page.getByRole('button', { name: 'Back to previous screen' });
            if (await back.isVisible()) await back.click();
            else await page.keyboard.press('Escape');
        });

        let vcard;
        let vcardName;
        await test.step('export the contacts as a vCard file', async () => {
            await openBackupAndRecovery(page);
            await page.getByRole('main').getByRole('button', { name: /^Export contacts/ }).first().click();
            await expect(page.getByRole('main').locator('form').filter({ visible: true }).first()).toBeVisible();

            await pickOption(page, page.getByRole('button', { name: /^File format:/ }), 'vCard file');
            await expect(page.getByRole('switch', { name: /^Include crypto addresses/ })
                .or(page.getByRole('checkbox', { name: /^Include crypto addresses/ })).first()).toBeChecked();

            const [download] = await Promise.all([
                page.waitForEvent('download'),
                page.getByRole('button', { name: 'Export', exact: true }).click(),
            ]);
            vcardName = download.suggestedFilename();
            expect(vcardName).toMatch(/\.vcf$/);
            const stream = await download.createReadStream();
            const chunks = [];
            for await (const chunk of stream) chunks.push(chunk);
            vcard = Buffer.concat(chunks);

            const text = vcard.toString('utf8');
            expect(text).toContain('BEGIN:VCARD');
            expect(text).toMatch(/^TEL[^\r\n]*:\+1 202 555 0100/m);
            expect(text).toContain(EMAIL);
            expect(text).toContain('X-ABLabel:Shipping');
            expect(text).toContain('X-XCHAIN-ADDRESS');
        });

        await test.step('re-import the file and see the contact marked Duplicate', async () => {
            await page.getByRole('button', { name: 'Back to settings' }).filter({ visible: true }).first().click();
            await expect(page.getByRole('main').getByRole('button', { name: /^Import contacts/ })).toBeVisible();
            await page.getByLabel('Contacts file to import', { exact: true })
                .setInputFiles({ name: vcardName, mimeType: 'text/vcard', buffer: vcard });

            await expect(page.getByRole('heading', { name: 'Review Import' })).toBeVisible();
            const rows = page.locator('[data-contact-import-row]');
            await expect(rows).toHaveCount(1);
            await expect(rows.first()).toContainText(CONTACT_NAME);
            await expect(rows.first().getByText('Duplicate', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} import review`);
        });
    });
}
