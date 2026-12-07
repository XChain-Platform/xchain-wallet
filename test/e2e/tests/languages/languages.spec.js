// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dismissIntroCarousel, expect, test, unlockedShell } from '../../fixtures/wallet.js';
import { enterDemoWallet } from '../../fixtures/responsive.js';
import { collectVisibleTexts } from '../../fixtures/visibleTexts.js';
import {
    loadEnglishDictionary,
    loadLocaleDictionary,
} from '../../fixtures/localeDictionaries.js';
import { LAUNCH_LANGUAGE_CODES, switchWalletLanguage } from '../../fixtures/walletLanguage.js';
import {
    MENU_WALK_SKIP,
    openWalletMenuView,
    visibleWalletMenuViewIds,
} from '../../fixtures/walletMenuViews.js';
import { findEnglishFallbacks } from '../../../../tools/i18n/route-fallback-check.mjs';

test.use({ viewport: { width: 360, height: 800 } });

const requested = (process.env.LOCALES ?? '')
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean);
const codes = requested.length > 0 ? requested : [...LAUNCH_LANGUAGE_CODES];

async function visibleTexts(page) {
    return page.evaluate(
        `(${collectVisibleTexts.toString()})(document.body)`,
    );
}

const SETTLE_TIMEOUT_MS = 45_000;

async function isBusy(page, loadingTexts) {
    return page.evaluate((loading) => {
        const visible = (el) => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return rect.width > 0 && rect.height > 0
                && style.visibility !== 'hidden' && style.display !== 'none';
        };
        if (document.querySelector('[aria-busy="true"]')) return 'aria-busy element';
        // A progressbar that reports a value is a stock meter, not a pending load.
        for (const el of document.querySelectorAll('[role="progressbar"]:not([aria-valuenow])')) {
            if (visible(el)) return 'indeterminate progressbar';
        }
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.nodeValue.trim();
            if (text && loading.includes(text) && node.parentElement && visible(node.parentElement)) {
                return `loading text "${text}"`;
            }
        }
        return '';
    }, loadingTexts);
}

async function settleView(page, { id, code, loadingTexts }) {
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    let last = 'still loading';
    for (;;) {
        if (Date.now() > deadline) {
            throw new Error(`view "${id}" in ${code} never settled (${last}) within ${SETTLE_TIMEOUT_MS}ms`);
        }
        const busy = await isBusy(page, loadingTexts);
        if (busy) {
            last = busy;
            await page.waitForTimeout(150);
            continue;
        }
        const idle = await page
            .waitForLoadState('networkidle', { timeout: Math.max(1, deadline - Date.now()) })
            .then(() => true, () => false);
        if (!idle) {
            last = 'network not idle';
            continue;
        }
        const again = await isBusy(page, loadingTexts);
        if (!again) return;
        last = `${again} after network idle`;
    }
}

for (const code of codes) {
    test(`no English fallback in any wallet menu view in ${code}`, async ({ page }) => {
        test.setTimeout(300_000);
        const english = await loadEnglishDictionary();
        const translated = await loadLocaleDictionary(code);
        expect(translated, `locale ${code} exists`).not.toBeNull();
        const openMenuLabel = translated['walletMenu.openMenu'];
        expect(openMenuLabel).toBeTruthy();

        await enterDemoWallet(page, { dismissIntroCarousel, expect, unlockedShell });
        await switchWalletLanguage(page, code);

        const ids = (await visibleWalletMenuViewIds(page, { openMenuLabel }))
            .filter((id) => !MENU_WALK_SKIP.includes(id));
        const loadingTexts = [english['common.loading'], translated['common.loading']].filter(Boolean);
        const failures = [];

        for (const id of ids) {
            await openWalletMenuView(page, id, { openMenuLabel });
            await settleView(page, { id, code, loadingTexts });
            const found = findEnglishFallbacks({ texts: await visibleTexts(page), english, translated });
            for (const { text, keys } of found) {
                failures.push(`${code} / ${id}: "${text}" (${keys.join(', ')})`);
            }
        }

        expect(failures, failures.join('\n')).toEqual([]);
    });
}
