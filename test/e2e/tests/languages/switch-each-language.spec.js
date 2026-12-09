// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dismissIntroCarousel, expect, test, unlockedShell } from '../../fixtures/wallet.js';
import { enterDemoWallet } from '../../fixtures/responsive.js';
import { LAUNCH_LANGUAGE_CODES, switchWalletLanguage } from '../../fixtures/walletLanguage.js';

test.use({ viewport: { width: 360, height: 800 } });

for (const code of LAUNCH_LANGUAGE_CODES) {
    test(`the web shell switches to ${code}`, async ({ page }) => {
        await enterDemoWallet(page, { dismissIntroCarousel, expect, unlockedShell });
        await switchWalletLanguage(page, code);

        await expect.poll(() => page.evaluate(() => localStorage.getItem('xc:language'))).toBe(code);
        await expect(page.locator('html')).toHaveAttribute('lang', code);
        await expect(page.locator('html')).toHaveAttribute('dir', code === 'ar' ? 'rtl' : 'ltr');
    });
}
