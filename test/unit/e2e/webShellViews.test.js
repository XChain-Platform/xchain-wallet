// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';

import { RESUMABLE_VIEWS } from '../../../packages/core/src/shared/utils/lastViewMemory.js';
import webAppSource from '../../../packages/web/src/App.jsx?raw';
import webDexSource from '../../../packages/web/src/surfaces/dex.jsx?raw';
import { webShellViews } from '../../e2e/fixtures/webShellViews.js';

it('returns sorted, duplicate-free equality views', () => {
    const sources = [
        "unlockedView === 'send'",
        'unlockedView==="receive"',
        "unlockedView === 'send'",
    ];

    expect(webShellViews(sources)).toEqual(['receive', 'send']);
});

it('adds home for the shell fallback comparison', () => {
    expect(webShellViews(["unlockedView !== 'home'"])).toEqual(['home']);
});

it('returns an empty array for no sources', () => {
    expect(webShellViews([])).toEqual([]);
});

it('collects the complete landed web shell view table', () => {
    const views = webShellViews([webAppSource, webDexSource]);

    expect(views.length).toBeGreaterThanOrEqual(100);
    expect(views).toEqual([...views].sort());
    expect(new Set(views).size).toBe(views.length);
    expect(views).toEqual(expect.arrayContaining([
        'send',
        'receive',
        'settings',
        ...RESUMABLE_VIEWS,
    ]));
});
