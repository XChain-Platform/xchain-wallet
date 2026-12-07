// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFile } from 'node:fs/promises';
import { createWallet, expect, gotoSection, openSettings, test } from '../../fixtures/wallet.js';
import { pickOption } from '../../fixtures/pickOption.js';
import {
    describeOffenders,
    documentOverflow,
    overflowingElements,
} from '../../fixtures/responsive.js';

const CONTACT_NAME = 'E2E Lin';
const CONTACT_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const PHONE = '+1 202 555 0111';
const EMAIL = 'lin@example.com';
const STREET = '9 Quay St';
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

async function addProfileField(page, kind) {
    await pickOption(page.getByRole('button', { name: /^Add Field/ }), kind);
}

async function openContactSection(page, name) {
    await page.getByRole('main')
        .getByRole('tab', { name, exact: true })
        .or(page.getByRole('main').getByRole('button', { name, exact: true }))
        .first()
        .click();
}

for (const viewport of VIEWPORTS) {
    test(`a contact's profile reads, exports as a card and re-imports as a duplicate on the ${viewport.name} viewport`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await createWallet(page);

        await test.step('create a contact with a phone, an email and a postal address', async () => {
            await gotoSection(page, 'Contacts');
            await page.getByRole('button', { name: 'Add contact', exact: true }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill(CONTACT_NAME);
            await page.getByRole('textbox', { name: 'Address', exact: true }).fill(CONTACT_ADDRESS);

            await addProfileField(page, 'phone');
            await page.getByRole('textbox', { name: 'Phone', exact: true }).fill(PHONE);
            await addProfileField(page, 'email');
            await page.getByRole('textbox', { name: 'Email', exact: true }).fill(EMAIL);
            await addProfileField(page, 'postal');
            await pickOption(page.getByRole('button', { name: /^Type/ }).last(), 'shipping');
            await page.getByRole('textbox', { name: 'Street', exact: true }).fill(STREET);
            await page.getByRole('textbox', { name: 'City', exact: true }).fill('Port');
            await page.getByRole('textbox', { name: 'Postal code', exact: true }).fill('K1A 0B2');

            await page.getByRole('button', { name: 'Create contact', exact: true }).click();
            await expect(contactRow(page, CONTACT_NAME)).toBeVisible();
        });

        await test.step('read the profile on the Details tab', async () => {
            await contactRow(page, CONTACT_NAME).click();
            await openContactSection(page, 'Details');

            const info = page.getByLabel('Contact info', { exact: true });
            await expect(info).toContainText(PHONE);
            await expect(info).toContainText(EMAIL);
            const postal = page.getByRole('region', { name: 'Postal address' });
            await expect(postal).toContainText(STREET);
            await expect(postal).toContainText('Shipping');
            await expectNoHorizontalOverflow(page, `${viewport.name} contact details`);
        });

        let card;
        await test.step('export the contact card through the download', async () => {
            await openContactSection(page, 'Actions');
            await page.getByRole('list', { name: 'Contact actions' })
                .getByRole('button', { name: /^Export contact card\b/ })
                .or(page.getByRole('list', { name: 'Contact actions' })
                    .getByRole('link', { name: /^Export contact card\b/ }))
                .first()
                .click();

            await expect(page.getByRole('form', { name: 'Export Contact Card', exact: true })).toBeVisible();
            await expect(page.getByRole('switch', { name: /^Include crypto addresses/ })
                .or(page.getByRole('checkbox', { name: /^Include crypto addresses/ })).first()).toBeChecked();

            const downloadPromise = page.waitForEvent('download');
            await page.getByRole('button', { name: 'Export', exact: true }).click();
            const download = await downloadPromise;
            expect(download.suggestedFilename()).toMatch(/\.vcf$/);
            const path = await download.path();
            card = await readFile(path);
            const text = card.toString('utf8');
            for (const expected of ['BEGIN:VCARD', PHONE, EMAIL, STREET, 'X-XCHAIN-ADDRESS']) {
                expect(text, `the exported card holds ${expected}`).toContain(expected);
            }
            card = { name: download.suggestedFilename(), buffer: card };
        });

        await test.step('re-import the card from Settings and read Duplicate', async () => {
            await openSettings(page);
            const back = page.getByRole('button', { name: 'Back to settings' }).filter({ visible: true }).first();
            if (await back.count()) await back.click();
            await page.getByRole('main').getByRole('button')
                .filter({ hasText: /^\s*Backup and Recovery/ }).first().click();
            await expect(page.getByRole('heading', { level: 1, name: 'Backup and Recovery', exact: true })).toBeVisible();

            await page.getByLabel('Contacts file to import', { exact: true }).setInputFiles({
                name: card.name,
                mimeType: 'text/vcard',
                buffer: card.buffer,
            });

            await expect(page.getByText('Review Import', { exact: true }).first()).toBeVisible();
            const rows = page.getByRole('main').getByRole('article').filter({ hasText: CONTACT_NAME });
            await expect(rows).toHaveCount(1);
            await expect(rows.first()).toContainText('Duplicate');
            await expectNoHorizontalOverflow(page, `${viewport.name} import review`);
        });
    });
}
