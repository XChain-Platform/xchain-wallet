// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    ROUTE_NAV_GROUPS,
    SIDEBAR_PRIMARY_DESTINATIONS,
    SIDEBAR_NAV_GROUPS,
    SIDEBAR_SECONDARY_DESTINATIONS,
} from '../../../packages/core/src/shared/routeRegistry.js';
import { walletLockAction, walletMenuRow } from '../../../packages/core/src/shared/walletMenu.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const navPath = join(core, 'src', 'shared', 'components', 'LeftNav.jsx');
const cssPath = join(core, 'src', 'shared', 'components', 'LeftNav.module.css');

assert.ok(existsSync(navPath), 'LeftNav.jsx exists');
assert.ok(existsSync(cssPath), 'LeftNav.module.css exists');

const navSrc = readFileSync(navPath, 'utf8');
const cssSrc = readFileSync(cssPath, 'utf8');

assert.ok(/export function LeftNav\b/.test(navSrc), 'LeftNav is exported');
assert.ok(/export function FullLayoutWithNav\b/.test(navSrc), 'FullLayoutWithNav is exported');

for (const id of [...SIDEBAR_PRIMARY_DESTINATIONS, ...SIDEBAR_SECONDARY_DESTINATIONS]) {
    assert.ok(walletMenuRow(id), `LeftNav destination ${id} exists in the catalogue`);
}
// Icons come from the startup icon set (ui/icons/startup.jsx) rather than the
// full Icon barrel, to keep the barrel out of first load; the lookup is still
// keyed by the catalogue row, and every row the nav can show (each group's
// destinations, Settings and Lock) must have its icon in the set.
const navIconKeys = (/const NAV_ICONS = \{([^}]*)\}/.exec(navSrc)?.[1] || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
const navIconIds = [...SIDEBAR_NAV_GROUPS.flatMap((group) => group.destinations), 'settings'];
assert.ok(/walletMenuRow\(id\)/.test(navSrc) && /Icon:\s*NAV_ICONS\[row\.icon\]/.test(navSrc)
    && navIconIds.every((id) => navIconKeys.includes(walletMenuRow(id).icon))
    && navIconKeys.includes(walletLockAction().icon),
    'LeftNav resolves labels and icons from walletMenuRow');
assert.ok(/walletMenuRowVisible\(item, gates\)/.test(navSrc),
    'LeftNav applies catalogue visibility gates');
assert.ok(!/LEFT_NAV_ITEMS|formatBadgeCount|styles\.badge|badges\s*=/.test(navSrc),
    'LeftNav has no duplicate catalogue or unread badge state');
assert.ok(/navItem\('settings'\)/.test(navSrc) && /navItem\('lock'\)/.test(navSrc),
    'Settings and Lock use catalogue rows');
assert.ok(/aria-current=\{active \? 'page' : undefined\}/.test(navSrc),
    'active destination rows expose aria-current');

assert.ok(['token-detail', 'addresses'].every((route) => ROUTE_NAV_GROUPS.home.includes(route)),
    'Home drilldowns retain their section');
assert.ok(ROUTE_NAV_GROUPS.messaging.includes('compose-message'),
    'Messaging drilldowns retain their section');
assert.ok(ROUTE_NAV_GROUPS['contracts-list'].includes('staking-dashboard'),
    'staking remains under the Contracts section');

// G100: the full side menu is as wide as its widest row (max-content), plus
// a dragged extra of at most 300px; no fixed 220px.
assert.ok(/\n\.sidebar\s*\{[^}]*flex:\s*0 0 auto/.test(cssSrc),
    'the side menu takes its own width, not a fixed basis');
assert.ok(!/flex:\s*0 0 220px|width:\s*220px/.test(cssSrc),
    'no fixed 220px side menu width remains');
assert.ok(/\.layout\[data-xc-side-menu='full'\]\s*>\s*\.sidebar\s*\{[^}]*width:\s*max-content/.test(cssSrc),
    'the full side menu defaults to the width its widest row needs');
assert.ok(/\.layout\[data-xc-side-menu='full'\]\s+\.nav\s+\.item\s*\{[^}]*var\(--xc-side-menu-extra\)/.test(cssSrc),
    'a dragged extra widens the full side menu');
assert.ok(/\.layout\[data-xc-rail='shown'\]\[data-xc-side-menu='collapsed'\]\s*>\s*\.sidebar\s*\{[^}]*width:\s*0;[^}]*border:\s*0;/.test(cssSrc),
    'the collapsed side menu has zero width and no border');
assert.ok(/\.layout\[data-xc-side-menu='icons'\]\s+\.sidebar,\s*\n\.layout\[data-xc-tier='rail'\]\s+\.sidebar\s*\{/.test(cssSrc),
    'the Icons state draws the same 64px rail as the rail tier');
// The collapsed state ties the rail tier's 64px width on specificity, so it
// must come later in the sheet or the rail tier shows a blank 64px column.
const railWidthAt = cssSrc.indexOf("[data-xc-tier='rail'] > .sidebar {\n    width: 64px;");
const collapsedWidthAt = cssSrc.indexOf("[data-xc-side-menu='collapsed'] > .sidebar {\n    width: 0;");
assert.ok(railWidthAt > 0 && collapsedWidthAt > railWidthAt,
    'the collapsed side menu rule follows the 64px rail width rule');
assert.ok(/\.layout\[data-xc-tier='compact'\]\s+\.sidebar\s*\{[\s\S]*?display:\s*none/.test(cssSrc),
    'the sidebar hides in compact mode');
assert.ok(/\.layout\[data-xc-tier='rail'\]\s+\.sidebar\s*\{[\s\S]*?flex:\s*0 0 64px/.test(cssSrc),
    'the rail reserves 64px');
assert.ok(!/\.badge\s*\{/.test(cssSrc), 'unread badge styles are absent');

// Every shell hands FullLayoutWithNav both surfaces and lets its measured
// width choose: the extension's toolbar popup and a narrow side panel get the
// bottom tab bar, its full-screen tab the side menu.
for (const appPath of [
    join(wsRoot, 'packages', 'web', 'src', 'App.jsx'),
    join(wsRoot, 'packages', 'desktop', 'renderer', 'App.jsx'),
    join(wsRoot, 'packages', 'extension', 'src', 'popup', 'App.jsx'),
]) {
    const source = readFileSync(appPath, 'utf8');
    assert.ok(/FullLayoutWithNav/.test(source), `${appPath} uses FullLayoutWithNav`);
    assert.ok(/nav=\{\(?\s*<LeftNav[\s>/]/.test(source), `${appPath} hands FullLayoutWithNav a LeftNav`);
    assert.ok(/bottomBar=\{\(?\s*<BottomTabBar[\s>/]/.test(source), `${appPath} hands FullLayoutWithNav a BottomTabBar`);
    assert.ok(/currentView=\{unlockedView\}/.test(source), `${appPath} supplies the active view`);
}

console.log('OK: left-nav smoke (catalogue rows, no unread badges, active route state, responsive rail and sidebar)');
