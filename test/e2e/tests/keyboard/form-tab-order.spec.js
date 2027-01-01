// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import {
    createWallet,
    expect,
    gotoSection,
    openIssueSection,
    openSettings,
    test,
} from '../../fixtures/wallet.js';
import { dropdownValue, expectDropdownValue } from '../../fixtures/pickOption.js';

const VIEWPORT = { width: 1280, height: 800 };
const INTERACTIVE_SELECTOR = [
    'button:not(:disabled)',
    'a[href]',
    'input:not(:disabled):not([type="hidden"])',
    'select:not(:disabled)',
    'textarea:not(:disabled)',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

async function expectVisualTabOrderAndFocusRings(page, form, label) {
    const controls = await form.locator(INTERACTIVE_SELECTOR).evaluateAll((elements) => {
        // A native radio group is one Tab stop: the checked radio, or the
        // first one while none is checked. Arrow keys move within the group.
        const radioStop = (element) => {
            if (element.type !== 'radio' || !element.name) return true;
            const group = [...(element.form || document).querySelectorAll('input[type="radio"]')]
                .filter((radio) => radio.name === element.name);
            const checked = group.find((radio) => radio.checked);
            return checked ? checked === element : group[0] === element;
        };
        const visible = elements.filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            // Content of a closed disclosure is not focusable until it opens.
            const closedDisclosure = element.closest('details:not([open])');
            const insideClosed = closedDisclosure && !element.closest('summary');
            return element.tabIndex >= 0
                && !insideClosed
                && radioStop(element)
                && style.visibility !== 'hidden'
                && style.display !== 'none'
                && rect.width > 0
                && rect.height > 0;
        });
        return visible.map((element, index) => {
            const marker = `${index}`;
            const rect = element.getBoundingClientRect();
            element.dataset.e2eFormControl = marker;
            // Rows are read by vertical centre, not top edge: a row centres
            // controls of different heights, such as a 24px help button
            // beside a 44px switch hit area, whose tops differ by 10px.
            return { marker, middle: rect.top + rect.height / 2, left: rect.left };
        });
    });
    expect(controls.length, `${label}: the form has no keyboard controls`).toBeGreaterThan(0);

    await page.locator('body').evaluate((body) => {
        body.dataset.e2eOriginalTabindex = body.getAttribute('tabindex') ?? '';
        body.setAttribute('tabindex', '-1');
        body.focus();
    });

    const pageStops = await page.locator(INTERACTIVE_SELECTOR).evaluateAll((elements) => (
        elements.filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return element.tabIndex >= 0
                && style.visibility !== 'hidden'
                && style.display !== 'none'
                && rect.width > 0
                && rect.height > 0;
        }).length
    ));
    const reached = [];
    const missingRings = [];
    // Chromium also stops on elements this count leaves out (disclosure
    // summaries such as the reachability notice's Details, and keyboard-
    // focusable scroll containers), so the walk allows a margin past the
    // count; it still ends as soon as every form control has been reached.
    for (let index = 0; index <= pageStops * 2 + 10; index += 1) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
            const element = document.activeElement;
            const marker = element?.dataset.e2eFormControl;
            if (marker === undefined) return null;

            const paintsRing = (node, pseudo = null) => {
                const style = getComputedStyle(node, pseudo);
                const hasOutline = style.outlineStyle !== 'none'
                    && (parseFloat(style.outlineWidth) || 0) >= 1;
                const hasShadow = style.boxShadow !== 'none'
                    && !style.boxShadow.startsWith('rgba(0, 0, 0, 0)');
                return hasOutline || hasShadow;
            };
            let ring = paintsRing(element)
                || paintsRing(element, '::before')
                || paintsRing(element, '::after');
            if (!ring) {
                ring = [...element.querySelectorAll('*')].some((child) => (
                    paintsRing(child)
                    || paintsRing(child, '::before')
                    || paintsRing(child, '::after')
                ));
            }
            return {
                marker,
                ring,
                focusVisible: element.matches(':focus-visible'),
                name: element.getAttribute('aria-label')
                    || element.labels?.[0]?.textContent?.trim()
                    || element.textContent?.trim()
                    || element.tagName.toLowerCase(),
            };
        });
        if (!stop) continue;
        reached.push(stop.marker);
        if (!stop.focusVisible || !stop.ring) missingRings.push(stop.name);
        if (reached.length === controls.length) break;
    }

    await page.evaluate(() => {
        document.querySelectorAll('[data-e2e-form-control]').forEach((element) => {
            delete element.dataset.e2eFormControl;
        });
        const body = document.body;
        const original = body.dataset.e2eOriginalTabindex;
        delete body.dataset.e2eOriginalTabindex;
        if (original) body.setAttribute('tabindex', original);
        else body.removeAttribute('tabindex');
    });

    expect(reached, `${label}: every form control is reachable in DOM order`)
        .toEqual(controls.map(({ marker }) => marker));
    for (let index = 1; index < controls.length; index += 1) {
        const previous = controls[index - 1];
        const current = controls[index];
        const movesDown = current.middle >= previous.middle - 3;
        const staysLeftToRight = Math.abs(current.middle - previous.middle) > 3
            || current.left >= previous.left - 3;
        expect(
            movesDown && staysLeftToRight,
            `${label}: Tab moves from control ${previous.marker} centred at (${previous.left}, ${previous.middle}) `
                + `to control ${current.marker} centred at (${current.left}, ${current.middle})`,
        ).toBe(true);
    }
    expect(missingRings, `${label}: every keyboard-focused control paints a visible ring`)
        .toEqual([]);
}

/** `hold` keeps a valid submit on the form, whose page would otherwise open before the next check. */
async function installSubmitCounter(form, hold) {
    await form.evaluate((element, held) => {
        element.dataset.e2eSubmitCount = '0';
        element.addEventListener('submit', (event) => {
            if (held) {
                event.preventDefault();
                event.stopPropagation();
            }
            element.dataset.e2eSubmitCount = `${Number(element.dataset.e2eSubmitCount || 0) + 1}`;
        }, { capture: true });
    }, hold);
}

async function resetSubmitCounter(form) {
    await form.evaluate((element) => { element.dataset.e2eSubmitCount = '0'; });
}

async function expectSubmitCount(form, count, label) {
    await expect(form, label).toHaveAttribute('data-e2e-submit-count', `${count}`);
}

async function expectEnterSubmissionBoundaries(page, {
    form,
    firstField,
    lastField,
    submitButton,
    label,
    hold = false,
}) {
    await installSubmitCounter(form, hold);

    await firstField.focus();
    await page.keyboard.press('Enter');
    await expectSubmitCount(form, 0, `${label}: Enter in an earlier field must not submit`);

    await lastField.focus();
    await page.keyboard.press('Enter');
    await expectSubmitCount(form, 1, `${label}: Enter in the last field submits once`);

    if (submitButton) {
        await resetSubmitCounter(form);
        await submitButton.click();
        await expectSubmitCount(form, 1, `${label}: the submit button submits once`);
    }
}

async function expectHeaderMenuEscapeKeepsForm(page, form, label) {
    const trigger = page.getByRole('button', { name: 'Open menu' });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const menu = page.getByRole('dialog', { name: 'Wallet menu' });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(form, `${label}: Escape must leave the current form mounted`).toBeVisible();
}

test.describe('keyboard form contracts at 1280 by 800', () => {
    test('Send, Receive request amount, Create token, and password security follow one contract', async ({ page }) => {
        test.slow();
        await page.setViewportSize(VIEWPORT);
        // Demo wallets cannot submit Send, so this walk uses a real dev wallet.
        await createWallet(page);

        await test.step('Send', async () => {
            // A new wallet has no contacts; save one so the recipient field
            // has a suggestion to offer.
            await gotoSection(page, 'Contacts');
            await page.getByRole('button', { name: 'Add contact', exact: true }).click();
            await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Erin');
            await page.getByRole('textbox', { name: 'Address', exact: true })
                .fill('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4');
            await page.getByRole('button', { name: 'Create contact', exact: true }).click();
            await expect(page.getByRole('list', { name: 'Contacts' })
                .getByText('Erin', { exact: true })).toBeVisible();

            await gotoSection(page, 'Send');
            const form = page.getByRole('form', { name: 'Send' });
            await expect(form).toBeVisible();
            await expectVisualTabOrderAndFocusRings(page, form, 'Send');

            const destination = form.getByRole('combobox', { name: /^To/ });
            await destination.fill('Erin');
            await expect(form.getByRole('listbox')).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(form.getByRole('listbox')).toHaveCount(0);
            await expect(form).toBeVisible();
            await destination.clear();

            await expectEnterSubmissionBoundaries(page, {
                form,
                firstField: destination,
                lastField: form.getByRole('textbox', { name: /^Amount/ }),
                submitButton: form.getByRole('button', { name: 'Send', exact: true }),
                label: 'Send',
            });
        });

        await test.step('Receive request amount', async () => {
            await gotoSection(page, 'Receive');
            const form = page.getByRole('form', { name: 'Receive payment' });
            await expect(form).toBeVisible();
            await expect(form.getByRole('textbox', { name: /^Amount/ })).toBeVisible();
            await expectVisualTabOrderAndFocusRings(page, form, 'Receive request amount');

            await expectEnterSubmissionBoundaries(page, {
                form,
                // The address is the form's first field; the type picker and label field are retired.
                firstField: form.getByLabel('Address', { exact: true }),
                lastField: form.getByRole('textbox', { name: /^Amount/ }),
                label: 'Receive request amount',
            });
        });

        await test.step('Create token', async () => {
            await gotoSection(page, 'Home');
            // Home has no action grid at 834px and wider (ruling U45), so the
            // Create token form is reached through the wallet menu at this width.
            await page.keyboard.press('ControlOrMeta+k');
            const palette = page.getByRole('dialog', { name: 'Wallet menu' });
            await expect(palette).toBeVisible();
            const paletteInput = palette.getByRole('combobox').first();
            await expect(paletteInput).toBeEditable();
            await paletteInput.fill('Create a token');
            const createToken = page.getByRole('option', { name: /^Create a token\b/ }).first();
            await expect(createToken).toBeVisible();
            await createToken.click();
            await expect(palette).toBeHidden();
            // Issue Token is one form; its network sits in the From section,
            // which starts closed.
            const form = page.getByRole('form', { name: 'Issue Token' });
            await expect(form).toBeVisible();
            await openIssueSection(page.getByRole('main'), 'From');
            const network = form.getByRole('button', { name: /^Network:/ });
            await expect(network).toBeVisible();
            // The Network field opens the full network-picker screen (ruling
            // U59); Escape closes it and returns to the form it came from.
            await network.click();
            const picker = page.getByRole('dialog', { name: 'Network' });
            await expect(picker).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(picker).toHaveCount(0);
            await expect(form).toBeVisible();

            await expectVisualTabOrderAndFocusRings(page, form, 'Create token');
            // The Issue Token button stays off until a ticker is typed, and a
            // disabled default button blocks Enter submission, so the two
            // fields are filled before the Enter boundaries are walked.
            await form.getByRole('textbox', { name: 'Ticker', exact: true }).fill('TABORDER');
            await form.getByRole('textbox', { name: /^Max supply/ }).fill('1000');
            await expectEnterSubmissionBoundaries(page, {
                form,
                firstField: form.getByRole('textbox', { name: 'Ticker', exact: true }),
                lastField: form.getByRole('textbox', { name: /^Max supply/ }),
                submitButton: form.getByRole('button', { name: 'Issue Token', exact: true }),
                label: 'Create token',
                hold: true,
            });
        });

        await test.step('Settings password security', async () => {
            await openSettings(page);
            const securityRow = page.getByRole('main').getByRole('button', { name: /^Security/ }).first();
            await expect(securityRow).toBeVisible();
            await securityRow.click();
            // The Wallet password page opens straight on its form.
            const passwordRow = page.getByRole('main').getByRole('button', { name: /^Wallet password\b/ }).first();
            await expect(passwordRow).toBeVisible();
            await passwordRow.click();

            // The direct page has no section heading, so the form is found by its label.
            const form = page.getByRole('form', { name: 'Change wallet password' });
            await expect(form).toBeVisible();
            await expectVisualTabOrderAndFocusRings(page, form, 'Settings password security');
            await expectHeaderMenuEscapeKeepsForm(page, form, 'Settings password security');
            await expectEnterSubmissionBoundaries(page, {
                form,
                firstField: form.getByLabel('Current wallet password', { exact: true }),
                lastField: form.getByLabel('Confirm new wallet password', { exact: true }),
                submitButton: form.getByRole('button', { name: 'Change password' }),
                label: 'Settings password security',
            });
        });
    });
});
