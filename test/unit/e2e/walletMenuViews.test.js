// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';

import { WALLET_MENU_GROUPS, WALLET_TAB_BAR_IDS } from '../../../packages/core/src/shared/walletMenu.js';
import webAppSource from '../../../packages/web/src/App.jsx?raw';
import webDexSource from '../../../packages/web/src/surfaces/dex.jsx?raw';
import webBettingSource from '../../../packages/web/src/surfaces/betting.jsx?raw';
import { MENU_WALK_SKIP, walletMenuViewIds } from '../../e2e/fixtures/walletMenuViews.js';
import { webShellViews } from '../../e2e/fixtures/webShellViews.js';

it('answers row ids in catalogue order without duplicates or group ids', () => {
    const groups = [
        { id: 'a', rows: [{ id: 'send' }, { id: 'receive' }] },
        { id: 'b', rows: [{ id: 'send' }, { id: 'lists' }] },
    ];

    expect(walletMenuViewIds(groups)).toEqual(['send', 'receive', 'lists']);
});

it('answers the landed catalogue ids with the tab bar views and no group id', () => {
    const ids = walletMenuViewIds(WALLET_MENU_GROUPS);

    expect(ids.length).toBeGreaterThanOrEqual(40);
    expect(ids).toEqual(expect.arrayContaining([...WALLET_TAB_BAR_IDS]));
    const rowIds = new Set(WALLET_MENU_GROUPS.flatMap((group) => group.rows.map((row) => row.id)));
    expect(new Set(ids)).toEqual(rowIds);
    for (const group of WALLET_MENU_GROUPS) {
        if (!rowIds.has(group.id)) expect(ids).not.toContain(group.id);
    }
});

it('finds every catalogue id among the web shell views', () => {
    // The default web build mounts the betting surface, whose renderRoute(view)
    // opens each block with `view === 'x'`; read it in the shell's own form.
    const bettingRoutes = webBettingSource.replace(/\bview\s*===/g, 'unlockedView ===');
    const shellViews = new Set(webShellViews([webAppSource, webDexSource, bettingRoutes]));
    const missing = walletMenuViewIds(WALLET_MENU_GROUPS).filter((id) => !shellViews.has(id));

    expect(missing).toEqual([]);
});

it('skips only the scanner overlay row', () => {
    expect(MENU_WALK_SKIP).toEqual(['scan']);
});
