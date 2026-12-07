// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, gotoSection } from './wallet.js';

export const LAUNCH_LANGUAGE_CODES = Object.freeze(['es', 'zh-CN', 'ja', 'ko', 'ru', 'pt-BR', 'ar']);

// Picks a launch language from an unlocked web shell that still shows English
// copy: Settings, Appearance, Language, then the choice, which saves and returns.
export async function switchWalletLanguage(page, code) {
    await gotoSection(page, 'Settings');
    const main = page.getByRole('main');
    await main.getByRole('button', { name: /^Appearance\b/ }).click();
    await main.getByRole('button', { name: /^Language\b/ }).click();

    const list = page.locator('[data-settings-choice-list]');
    await expect(list).toBeVisible();

    const choice = list.locator(`[data-settings-choice="${code}"]`);
    if (await choice.count() === 0) throw new Error(`Language choice ${code} is missing`);
    await choice.locator('button').click();
    await expect(list).toBeHidden();

    const dir = code === 'ar' ? 'rtl' : 'ltr';
    await expect.poll(
        () => page.evaluate(() => ({
            lang: document.documentElement.lang,
            dir: document.documentElement.dir,
        })),
        { message: `document lang and dir settle for ${code}` },
    ).toEqual({ lang: code, dir });
}
