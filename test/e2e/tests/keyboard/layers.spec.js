// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Keyboard-only use of the layers and the main screens in demo mode: every
// popup closes on Escape and hands focus back, a dialog neither leaks focus
// nor traps it past Escape, and Send, Receive and Settings are reachable by
// Tab with a visible focus indicator on every stop.

import {
    dismissIntroCarousel,
    expect,
    gotoSection,
    test,
    unlockedShell,
} from '../../fixtures/wallet.js';
import { enterDemoWallet } from '../../fixtures/responsive.js';

const SIZES = [
    { name: 'phone', width: 360, height: 800 },
    { name: 'desktop', width: 1280, height: 800 },
];

// Where focus is, and whether it shows an outline or a ring.
const focusState = () => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const shadowed = Boolean(style.boxShadow) && style.boxShadow !== 'none';
    const box = el.getBoundingClientRect();
    return {
        tag: el.tagName.toLowerCase(),
        name: (el.getAttribute('aria-label') || el.innerText || el.value || '').trim().slice(0, 40),
        ringed: outlined || shadowed,
        visible: box.width > 0 && box.height > 0,
        inDialog: Boolean(el.closest('[role="dialog"]')),
        inMain: Boolean(el.closest('main, [role="main"]')),
    };
};

const NOTICE_FILE = '**/shared/routes/LargeMultiSend.jsx*';

// Records, in the page, when Send's heading and form are first drawn and whether
// either is hidden or removed later, however briefly.
const watchSend = () => {
    const seen = { drawn: [], lost: [] };
    const shown = {
        heading: () => [...document.querySelectorAll('h1')].filter((el) => el.textContent.trim() === 'Send'),
        form: () => [...document.querySelectorAll('input')].filter((el) => /^Amount/.test(el.getAttribute('aria-label') || el.labels?.[0]?.textContent.trim() || '')),
    };
    const look = () => {
        for (const [part, find] of Object.entries(shown)) {
            const visible = find().some((el) => el.checkVisibility());
            if (visible && !seen.drawn.includes(part)) seen.drawn.push(part);
            if (!visible && seen.drawn.includes(part) && !seen.lost.includes(part)) seen.lost.push(part);
        }
    };
    window.__sendSeen = seen;
    new MutationObserver(look).observe(document.documentElement, { attributes: true, childList: true, subtree: true });
};

for (const size of SIZES) {
    test.describe(`keyboard layers at ${size.width}x${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await enterDemoWallet(page, { dismissIntroCarousel, expect, unlockedShell });
        });

        test('header wallet menu opens by keyboard, closes on Escape and returns focus', async ({ page }) => {
            const trigger = page.getByRole('button', { name: 'Open menu' });
            await trigger.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('dialog', { name: 'Wallet menu' });
            await expect(menu).toBeVisible();
            await expect(menu.getByRole('combobox')).toBeFocused();
            await page.keyboard.press('Escape');
            await expect(menu).toBeHidden();
            await expect(trigger).toBeFocused();
        });

        test('wallet menu keeps focus inside, closes on Escape and returns focus', async ({ page }) => {
            const opener = page.getByRole('button', { name: 'Open menu' });
            await opener.focus();
            await page.keyboard.press('ControlOrMeta+k');
            const palette = page.getByRole('dialog', { name: 'Wallet menu' });
            await expect(palette).toBeVisible();
            for (let i = 0; i < 8; i += 1) {
                await page.keyboard.press('Tab');
                const state = await page.evaluate(focusState);
                expect(state?.inDialog, `Tab ${i + 1} stays in the wallet menu (${state?.name})`).toBe(true);
            }
            await page.keyboard.press('Escape');
            await expect(palette).toBeHidden();
            await expect(opener, 'focus returns to the control it came from').toBeFocused();
        });

        test('shortcut help closes on Escape', async ({ page }) => {
            await page.keyboard.press('Shift+Slash');
            const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
            await expect(help).toBeVisible();
            for (let i = 0; i < 6; i += 1) {
                await page.keyboard.press('Tab');
                expect((await page.evaluate(focusState))?.inDialog, `Tab ${i + 1} stays in the help`).toBe(true);
            }
            await page.keyboard.press('Escape');
            await expect(help).toBeHidden();
        });

        // The Home balance card keeps only its two circle buttons (G11), so the
        // in-page menu that must close on Tab is History's More actions menu.
        test('page actions menu closes when Tab leaves it', async ({ page }) => {
            await gotoSection(page, 'History');
            const trigger = page.getByRole('button', { name: 'More actions' });
            await trigger.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('menu');
            await expect(menu).toBeVisible();
            for (let i = 0; i < 12 && await menu.isVisible(); i += 1) await page.keyboard.press('Tab');
            await expect(menu, 'Tab past the last item closes the menu instead of leaving it open behind focus').toBeHidden();
        });

        test('the Settings footer row opens Settings and closes the wallet menu', async ({ page }) => {
            const opener = page.getByRole('button', { name: 'Open menu' });
            await opener.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('dialog', { name: 'Wallet menu' });
            const settings = menu.locator('[data-wallet-menu-row="settings"]');
            await settings.focus();
            await page.keyboard.press('Enter');
            await expect(menu).toBeHidden();
            await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
        });

        test('opening a detail screen by keyboard puts focus on its heading', async ({ page }) => {
            await gotoSection(page, 'Dispensers');
            const row = page.getByRole('button', { name: /^Open .* dispenser #/ }).first();
            await row.focus();
            await page.keyboard.press('Enter');
            const heading = page.getByRole('heading', { level: 1, name: 'Dispenser detail' });
            await expect(heading).toBeVisible();
            await expect(heading, 'focus does not fall to the page body').toBeFocused();
        });

        test('a form opened in place by keyboard takes focus on its heading and Back returns to the opener', async ({ page }) => {
            await gotoSection(page, 'Contacts');
            const add = page.getByRole('button', { name: 'Add contact' }).first();
            await add.focus();
            await page.keyboard.press('Enter');
            const form = page.getByRole('heading', { level: 1, name: 'New contact' });
            await expect(form).toBeVisible();
            await expect(form, 'focus does not fall to the page body').toBeFocused();
            await page.getByRole('button', { name: 'Back to previous screen' }).focus();
            await page.keyboard.press('Enter');
            await expect(page.getByRole('heading', { level: 1, name: 'Contacts' })).toBeVisible();
            await expect(add, 'Back returns focus to the control that opened the form').toBeFocused();
        });

        test('a catalogue destination chosen by keyboard takes focus on its heading', async ({ page }) => {
            const opener = page.getByRole('button', { name: 'Open menu' });
            await opener.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('dialog', { name: 'Wallet menu' });
            await expect(menu).toBeVisible();
            const row = menu.locator('[data-wallet-menu-row="receive"]');
            await row.focus();
            await page.keyboard.press('Enter');
            const heading = page.getByRole('heading', { level: 1, name: 'Receive', exact: true });
            await expect(heading).toBeVisible();
            await expect(heading, 'focus stays on the destination screen').toBeFocused();
        });

        for (const route of ['Send', 'Receive', 'Settings']) {
            test(`${route} is fully reachable by Tab with visible focus`, async ({ page }) => {
                await gotoSection(page, route);
                const heading = page.getByRole('heading', { level: 1, name: route, exact: true });
                await expect(heading).toHaveCount(1);
                // The walk starts from the last focused place. Before the screen has moved
                // focus to its heading, that can be past the form, in the navigation bar.
                await expect(heading, 'arriving puts focus on the heading').toBeFocused();
                // The heading is drawn while the screen still says Loading, with no control under it.
                await expect(page.getByRole('main').getByRole('button').first(), 'the screen draws its controls').toBeVisible();
                await page.evaluate(() => document.activeElement?.blur());
                const stops = [];
                for (let i = 0; i < 60; i += 1) {
                    await page.keyboard.press('Tab');
                    const state = await page.evaluate(focusState);
                    if (!state) {
                        // The first Tab can land on the page itself; a later one
                        // means focus left for the browser, which ends the walk.
                        if (stops.length === 0 && i === 0) continue;
                        break;
                    }
                    stops.push(state);
                }
                expect(stops.filter((s) => s.inMain).length, 'Tab reaches controls of the screen').toBeGreaterThan(3);
                expect(stops.length, 'Tab leaves the page instead of looping inside it').toBeLessThan(60);
                expect(stops.filter((s) => !s.ringed).map((s) => s.name), 'stops without a focus indicator').toEqual([]);
                expect(stops.filter((s) => !s.visible).map((s) => s.name), 'focus on a hidden control').toEqual([]);
                expect(stops.filter((s) => s.tag === 'span').map((s) => s.name), 'text spans in the tab order').toEqual([]);
            });
        }

        // Send draws a notice about an unfinished large send, which has its own file. The
        // file is held here until the test lets it go, so machine speed changes nothing.
        test('Send waits for its unfinished-send notice, then stays drawn and keeps focus', async ({ page }) => {
            const held = [];
            let letGo;
            const released = new Promise((resolve) => { letGo = resolve; });
            await page.route(NOTICE_FILE, async (route) => {
                held.push(route.request().url());
                await released;
                await route.continue();
            });
            await page.evaluate(watchSend);
            const sendFile = page.waitForRequest('**/shared/routes/Send.jsx*');
            await gotoSection(page, 'Send');
            await expect.poll(() => held.length, { message: 'Send asks for the notice file' }).toBe(1);
            // Send itself has run, so only the held file can keep it from drawing.
            await page.evaluate((url) => import(url), (await sendFile).url());
            await page.waitForTimeout(1000);
            expect((await page.evaluate(() => window.__sendSeen)).drawn, 'drawn while the file is held').toEqual([]);
            letGo();
            const heading = page.getByRole('heading', { level: 1, name: 'Send', exact: true });
            await expect(page.getByRole('main').getByRole('textbox', { name: /^Amount/ }), 'the form is drawn').toBeVisible();
            await expect(heading, 'arriving puts focus on the heading').toBeFocused();
            await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
            const seen = await page.evaluate(() => window.__sendSeen);
            expect(seen.drawn, 'the watcher saw both').toEqual(['heading', 'form']);
            expect(seen.lost, 'hidden or removed after it was drawn').toEqual([]);
            await expect(heading, 'the heading keeps focus').toBeFocused();
        });

        test('Send shows the load error before any form when its notice file fails, and Try Again recovers', async ({ page }) => {
            let failing = true;
            await page.route(NOTICE_FILE, (route) => (failing ? route.abort('internetdisconnected') : route.continue()));
            await page.evaluate(watchSend);
            await gotoSection(page, 'Send');
            const card = page.getByRole('alert').filter({ hasText: "This screen couldn't be loaded" });
            await expect(card).toBeVisible();
            expect((await page.evaluate(() => window.__sendSeen)).drawn, 'drawn before the load error').toEqual([]);
            failing = false;
            // Try Again starts the app afresh, which reopens the demo wallet on Home.
            const served = page.waitForResponse(NOTICE_FILE);
            await Promise.all([page.waitForEvent('load'), card.getByRole('button', { name: 'Try Again' }).click()]);
            await expect(unlockedShell(page)).toBeVisible();
            await gotoSection(page, 'Send');
            expect((await served).ok(), 'the notice file is served').toBe(true);
            await expect(page.getByRole('main').getByRole('textbox', { name: /^Amount/ })).toBeVisible();
            await expect(card).toHaveCount(0);
        });
    });
}

// A sidebar-linked screen has no Back button, and a screen opened from a
// control that unmounts must still take focus on its heading, never the page body.
test.describe('keyboard focus on wide layouts at 1440x900', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await enterDemoWallet(page, { dismissIntroCarousel, expect, unlockedShell });
    });

    test('a sidebar-linked screen without Back keeps focus off the page body', async ({ page }) => {
        const sidebarButton = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'History', exact: true });
        await sidebarButton.focus();
        await page.keyboard.press('Enter');
        const heading = page.getByRole('heading', { level: 1, name: 'History', exact: true });
        await expect(heading).toBeVisible();
        await expect(page.getByRole('button', { name: 'Back to previous screen' }), 'no Back beside the sidebar').toHaveCount(0);
        expect(await page.evaluate(() => document.activeElement === document.body), 'focus is on a control').toBe(false);
    });

    test('the Receive address picker opened by keyboard puts focus on its heading', async ({ page }) => {
        await gotoSection(page, 'Receive');
        // By name: the field's 'About ...' help tip (U57) also mentions the address.
        const opener = page.getByRole('button', { name: 'Choose receive address', exact: true });
        await opener.focus();
        await page.keyboard.press('Enter');
        const heading = page.getByRole('heading', { level: 1, name: 'Choose a receive address' });
        await expect(heading).toBeVisible();
        await expect(heading, 'focus does not fall to the page body').toBeFocused();
    });

    test('the wallet menu finds Receive by name and opens it', async ({ page }) => {
        await page.keyboard.press('ControlOrMeta+k');
        const palette = page.getByRole('dialog', { name: 'Wallet menu' });
        await expect(palette).toBeVisible();
        await page.keyboard.type('Receive');
        await expect(palette.getByText('No matches')).toHaveCount(0);
        await expect(palette.getByRole('option', { name: /Receive/ }).first()).toBeVisible();
        await page.keyboard.press('Enter');
        const heading = page.getByRole('heading', { level: 1, name: 'Receive', exact: true });
        await expect(heading).toBeVisible();
        expect(await page.evaluate(() => document.activeElement === document.body), 'focus is not lost to the page body').toBe(false);
    });
});
