// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The shell-table entries of a hidden surface: none. A build whose profile
// hides it swaps `bettingSurface.js` for this file, so every palette, menu,
// sidebar, title, route and restore table spreads an empty part. Imports
// nothing; exports the same names as the real module (a unit test holds it).

export const BETTING_SURFACE_ENABLED = false;
export const BETTING_VIEWS = Object.freeze([]);
export const BETTING_HUB_VIEW = null;
export const BETTING_CATALOGUE_META = Object.freeze({});
export const BETTING_CATALOGUE_COMMAND_IDS = Object.freeze({});
export const BETTING_SIDEBAR_TITLE_KEYS = Object.freeze({});
export function bettingPaletteCommands() {
    return [];
}
export const BETTING_ACTION_ENTRIES = Object.freeze([]);
export const BETTING_ACTION_ENTRY_IDS = Object.freeze([]);
export const BETTING_ACTION_ICON_NAMES = Object.freeze({});
export const BETTING_WALLET_MENU_ROWS = Object.freeze([]);
export const BETTING_ROUTE_COMPONENTS = Object.freeze([]);
export const BETTING_NAV_SECTIONS = Object.freeze({});
export const BETTING_TRADE_DESTINATIONS = Object.freeze([]);
export const BETTING_RESTORE_RULES = Object.freeze({});
export function bettingViewTitles() {
    return {};
}
export function bettingActionLabels() {
    return {};
}
