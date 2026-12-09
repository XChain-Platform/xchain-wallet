// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dismissIntroCarousel, expect, test, unlockedShell } from '../../fixtures/wallet.js';
import { enterDemoWallet } from '../../fixtures/responsive.js';
import { loadLocaleDictionary } from '../../fixtures/localeDictionaries.js';
import { switchWalletLanguage } from '../../fixtures/walletLanguage.js';
import {
    MENU_WALK_SKIP,
    openWalletMenuView,
    visibleWalletMenuViewIds,
} from '../../fixtures/walletMenuViews.js';
import { WALLET_TAB_BAR_IDS } from '../../../../packages/core/src/shared/walletMenu.js';

test.use({ viewport: { width: 360, height: 800 } });

for (const code of ['es', 'ar']) {
    test(`every wallet menu view opens in ${code}`, async ({ page }) => {
        test.setTimeout(240_000);
        const dictionary = await loadLocaleDictionary(code);
        const openMenuLabel = dictionary['walletMenu.openMenu'];
        expect(openMenuLabel).toBeTruthy();

        await enterDemoWallet(page, { dismissIntroCarousel, expect, unlockedShell });
        await switchWalletLanguage(page, code);

        const ids = await visibleWalletMenuViewIds(page, { openMenuLabel });
        expect(ids).toEqual(expect.arrayContaining([...WALLET_TAB_BAR_IDS]));
        expect(ids.length).toBeGreaterThanOrEqual(10);

        for (const id of ids.filter((value) => !MENU_WALK_SKIP.includes(value))) {
            await test.step(id, async () => {
                await openWalletMenuView(page, id, { openMenuLabel });
                await expect(page.locator('html')).toHaveAttribute('lang', code);
            });
        }
    });
}
