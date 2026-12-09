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
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createWallet, expect, gotoSection, openSettings, test } from '../../fixtures/wallet.js';
import { pickOption } from '../../fixtures/pickOption.js';
import {
    describeOffenders,
    documentOverflow,
    overflowingElements,
} from '../../fixtures/responsive.js';

const PASSWORD = 'contacts-flow-pass-1234';
const CONTACT_NAME = 'E2E Ada';
const EDITED_NAME = 'E2E Ada Edited';
const CONTACT_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const PROFILE_NAME = 'E2E Lin';
const PROFILE_PHONE = '+1 202 555 0111';
const PROFILE_EMAIL = 'lin@example.com';
const PROFILE_STREET = '9 Quay St';
const GOOGLE_FILE = {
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

/**
 * Filters the contact list to one network. On the Contacts page the network
 * filter sits inside the Filter contacts panel; Send's address-book picker
 * shows it on the screen itself. Either opens the full-screen network list,
 * and the panel is closed again so the filtered list is what the next step reads.
 */
async function pickContactNetwork(page, network) {
    const panel = page.getByRole('dialog', { name: 'Filter contacts' });
    const direct = page.getByRole('main').getByRole('button', { name: /^Filter by network/ });
    const openPanel = page.getByRole('button', { name: 'Filter contacts', exact: true });
    await expect(direct.or(openPanel).or(panel).first()).toBeVisible();
    if (!(await direct.isVisible()) && !(await panel.isVisible())) await openPanel.click();
    const filter = (await panel.isVisible())
        ? panel.getByRole('button', { name: /^Filter by network/ })
        : direct;
    await filter.click();
    await page.getByRole('dialog', { name: 'Network' })
        .getByRole('button', { name: `Select ${network}`, exact: true }).click();
    if (await panel.isVisible()) await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
}

for (const viewport of VIEWPORTS) {
    test(`contact CRUD and Send recipient picking fit the ${viewport.name} viewport`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await createWallet(page, { password: PASSWORD });

        await test.step('add and edit a Bitcoin contact', async () => {
            await gotoSection(page, 'Contacts');
            await page.getByRole('button', { name: 'Add contact', exact: true }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill(CONTACT_NAME);
            await page.getByRole('textbox', { name: 'Address', exact: true }).fill(CONTACT_ADDRESS);
            await page.getByRole('button', { name: 'Create contact', exact: true }).click();

            await expect(contactRow(page, CONTACT_NAME)).toBeVisible();
            await contactRow(page, CONTACT_NAME).click();
            // The contact's actions are an action list (G101); a row's name
            // carries its description, so it is matched by its leading title.
            const actions = page.getByRole('list', { name: 'Contact actions' });
            await actions.getByRole('button', { name: /^Edit\b/ }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill(EDITED_NAME);
            await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('Primary Bitcoin recipient');
            await page.getByRole('button', { name: 'Update Contact', exact: true }).click();

            // A phone shows the contact on its own View Contact screen; a wide
            // screen shows it in the detail panel beside the list, named by the contact.
            await expect(page.getByRole('heading', { name: 'View Contact' })
                .or(page.getByRole('region', { name: EDITED_NAME, exact: true })).first()).toBeVisible();
            await expect(page.getByRole('main').getByText(EDITED_NAME, { exact: true }).first()).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} edited contact`);
            const back = page.getByRole('button', { name: 'Back to previous screen' });
            if (await back.isVisible()) await back.click();
            await expect(contactRow(page, EDITED_NAME)).toBeVisible();
        });

        await test.step('filter contacts by network', async () => {
            await pickContactNetwork(page, 'Litecoin');
            await expect(contactRow(page, EDITED_NAME)).toHaveCount(0);
            await expect(page.getByText('No results for these filters', { exact: true })).toBeVisible();

            await pickContactNetwork(page, 'Bitcoin');
            await expect(contactRow(page, EDITED_NAME)).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} filtered contacts`);
        });

        await test.step('pick the contact from Send on the Bitcoin chain', async () => {
            await gotoSection(page, 'Send');
            const bitcoinAsset = page.getByRole('button', {
                name: 'Asset: BTC on Bitcoin',
            });
            await expect(bitcoinAsset).toBeVisible();
            await page.getByRole('button', { name: 'Open address book' }).click();
            await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();
            await pickContactNetwork(page, 'Bitcoin');
            await expectNoHorizontalOverflow(page, `${viewport.name} Send contacts picker`);

            const pickerRow = page.getByRole('main').getByRole('button')
                .filter({ hasText: EDITED_NAME });
            await expect(pickerRow).toHaveCount(1);
            await pickerRow.click();

            // A picked contact joins the field label, so the name reads "To <contact>".
            await expect(page.getByRole('combobox', { name: `To ${EDITED_NAME}`, exact: true }))
                .toHaveValue(CONTACT_ADDRESS);
            await expect(bitcoinAsset).toBeVisible();
            await expect(page.getByText(EDITED_NAME, { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} populated Send form`);
        });

        await test.step('delete the contact', async () => {
            await gotoSection(page, 'Contacts');
            await contactRow(page, EDITED_NAME).click();
            await page.getByRole('list', { name: 'Contact actions' })
                .getByRole('button', { name: /^Delete\b/ }).click();

            const dialog = page.getByRole('dialog', {
                name: `Delete ${EDITED_NAME} from contacts?`,
            });
            await expect(dialog).toBeVisible();
            await dialog.getByRole('button', { name: 'Delete contact', exact: true }).click();

            await expect(contactRow(page, EDITED_NAME)).toHaveCount(0);
            await expect(page.getByText('No contacts yet', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} empty contacts list`);
        });
    });
}

async function openContactSection(page, name) {
    await page.getByRole('main')
        .getByRole('tab', { name, exact: true })
        .or(page.getByRole('main').getByRole('button', { name, exact: true }))
        .first()
        .click();
}

async function openImportInput(page) {
    await openSettings(page);
    const back = page.getByRole('button', { name: 'Back to settings' }).filter({ visible: true }).first();
    if (await back.count()) await back.click();
    await page.getByRole('main').getByRole('button')
        .filter({ hasText: /^\s*Backup and Recovery/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Backup and Recovery', exact: true })).toBeVisible();
}

for (const viewport of VIEWPORTS) {
    test(`a full contact profile saves, exports as a card and imports back on the ${viewport.name} viewport`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await createWallet(page, { password: PASSWORD });

        await test.step('add a phone, an email and a shipping address to a new contact', async () => {
            await gotoSection(page, 'Contacts');
            await page.getByRole('button', { name: 'Add contact', exact: true }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill(PROFILE_NAME);
            await page.getByRole('textbox', { name: 'Address', exact: true }).fill(CONTACT_ADDRESS);

            await pickOption(page.getByRole('button', { name: /^Add Field/ }), 'phone');
            await page.getByRole('textbox', { name: 'Phone', exact: true }).fill(PROFILE_PHONE);
            await pickOption(page.getByRole('button', { name: /^Add Field/ }), 'email');
            await page.getByRole('textbox', { name: 'Email', exact: true }).fill(PROFILE_EMAIL);
            await pickOption(page.getByRole('button', { name: /^Add Field/ }), 'postal');
            await pickOption(page.getByRole('button', { name: /^Type/ }).last(), 'shipping');
            await page.getByRole('textbox', { name: 'Street', exact: true }).fill(PROFILE_STREET);
            await page.getByRole('textbox', { name: 'City', exact: true }).fill('Port');
            await page.getByRole('textbox', { name: 'Postal code', exact: true }).fill('K1A 0B2');

            await page.getByRole('button', { name: 'Create contact', exact: true }).click();
            await expect(contactRow(page, PROFILE_NAME)).toBeVisible();
        });

        await test.step('read the profile on View Contact Details', async () => {
            await contactRow(page, PROFILE_NAME).click();
            await openContactSection(page, 'Details');
            const info = page.getByLabel('Contact info', { exact: true });
            await expect(info).toContainText(PROFILE_PHONE);
            await expect(info).toContainText(PROFILE_EMAIL);
            const postal = page.getByRole('region', { name: 'Postal address' });
            await expect(postal).toContainText(PROFILE_STREET);
            await expect(postal).toContainText('Shipping');
            await expectNoHorizontalOverflow(page, `${viewport.name} contact details`);
        });

        let card;
        await test.step('export the contact card through the download', async () => {
            await openContactSection(page, 'Actions');
            const actions = page.getByRole('list', { name: 'Contact actions' });
            await actions.getByRole('button', { name: /^Export contact card\b/ })
                .or(actions.getByRole('link', { name: /^Export contact card\b/ }))
                .first()
                .click();
            await expect(page.getByRole('form', { name: 'Export Contact Card', exact: true })).toBeVisible();
            await expect(page.getByRole('switch', { name: /^Include crypto addresses/ })
                .or(page.getByRole('checkbox', { name: /^Include crypto addresses/ })).first()).toBeChecked();

            const downloadPromise = page.waitForEvent('download');
            await page.getByRole('button', { name: 'Export', exact: true }).click();
            const download = await downloadPromise;
            expect(download.suggestedFilename()).toMatch(/\.vcf$/);
            const buffer = await readFile(await download.path());
            const text = buffer.toString('utf8');
            for (const expected of ['BEGIN:VCARD', PROFILE_PHONE, PROFILE_EMAIL, PROFILE_STREET, 'X-XCHAIN-ADDRESS']) {
                expect(text, `the exported card holds ${expected}`).toContain(expected);
            }
            card = { name: download.suggestedFilename(), mimeType: 'text/vcard', buffer };
        });

        await test.step('import the card from Settings and read Duplicate', async () => {
            await openImportInput(page);
            await page.getByLabel('Contacts file to import', { exact: true }).setInputFiles(card);
            await expect(page.getByRole('heading', { name: 'Review Import' })).toBeVisible();
            const rows = page.getByRole('main').getByRole('article').filter({ hasText: PROFILE_NAME });
            await expect(rows).toHaveCount(1);
            await expect(rows.first().getByText('Duplicate', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} duplicate import review`);
        });

        await test.step('import the Google fixture and read its contact as New', async () => {
            await openImportInput(page);
            await page.getByLabel('Contacts file to import', { exact: true }).setInputFiles(GOOGLE_FILE);
            await expect(page.getByRole('heading', { name: 'Review Import' })).toBeVisible();
            const rows = page.getByRole('main').getByRole('article').filter({ hasText: 'Orin Vale' });
            await expect(rows).toHaveCount(1);
            await expect(rows.first().getByText('New', { exact: true })).toBeVisible();
            await expectNoHorizontalOverflow(page, `${viewport.name} google import review`);
        });
    });
}
