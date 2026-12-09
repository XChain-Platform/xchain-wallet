// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's entries in the shared shell tables: the palette
// commands, the wallet menu and actions menu rows, the side navigation, the
// window titles, the route table and the history restore rules. Each table
// spreads its betting part from here instead of listing it inline.
//
// This module exists to be REPLACED. A build whose profile hides `betting`
// (`apple-store`, the iOS app and the Mac App Store app) swaps it for
// `bettingSurface.hidden.js`, whose tables are empty, so no betting entry
// point exists in those bundles (packages/web/src/surfaces/registry.js).
//
// Data only. Its one kind of import is the English namespaces whose keys its
// rows name; the twin imports nothing, and the two export the same names (a
// unit test holds both).

import '../i18n/locales/en/actionsMenu.js';
import '../i18n/locales/en/palette.js';
import '../i18n/locales/en/walletMenu.js';
import '../i18n/locales/en/screens/g16.js';

/** actionDisplayLabel: the curated history labels. Empty in the twin. */
export function bettingActionLabels(t) {
    return {
        BET: t("screen.actionDisplayLabel.BET", {}, "Buy prediction"),
        BET_EXPIRE: t("screen.actionDisplayLabel.BETEXPIRE", {}, "Prediction refunded"),
        BET_EDIT: t("screen.actionDisplayLabel.BETEDIT", {}, "Prediction updated"),
    };
}

/** Whether this build carries the betting surface. `false` in the twin. */
export const BETTING_SURFACE_ENABLED = true;

/** Every view the surface routes. */
export const BETTING_VIEWS = Object.freeze(['bet-markets', 'bet-market-detail', 'bet-oracle-record', 'bet-create']);

/** The hub a menu row, sidebar entry or palette command opens. */
export const BETTING_HUB_VIEW = 'bet-markets';

/** commandRegistry: catalogue row subtitle and search words. */
export const BETTING_CATALOGUE_META = Object.freeze({
    'bet-markets': Object.freeze({ subtitleKey: 'palette.navBetting.subtitle', keywords: Object.freeze(['bet', 'betting', 'market', 'odds', 'oracle', 'parimutuel']) }),
});

/** commandRegistry: the palette command a catalogue row replaces. */
export const BETTING_CATALOGUE_COMMAND_IDS = Object.freeze({ 'bet-markets': 'nav-betting' });

/** commandRegistry and LeftNav: the sidebar's own title for the hub. */
export const BETTING_SIDEBAR_TITLE_KEYS = Object.freeze({ 'bet-markets': 'components.leftNav.bettingMarkets' });

/**
 * The palette's Navigate commands: the browse hub plus the two views a user
 * comes back to rather than browses to. Ungated, because the hub itself
 * reports when no chain in this wallet supports BET; gating here would make
 * the destination silently unfindable instead of explaining itself. My bets
 * and My markets are hub tabs, so a shell without a tab opener lands on the
 * hub.
 *
 * @param {{ t: Function, go: (view: string) => () => void, ctx: { openBetTab?: (tab: string) => void }, Icon: Record<string, any> }} deps
 */
export function bettingPaletteCommands({ t, go, ctx, Icon }) {
    const betTab = (tab) => (typeof ctx.openBetTab === 'function'
        ? () => ctx.openBetTab(tab)
        : go('bet-markets'));
    return [
        { id: 'nav-betting', category: 'Navigate', title: t('palette.navBetting.title'), subtitle: t('palette.navBetting.subtitle'), keywords: ['bet', 'betting', 'market', 'odds', 'oracle', 'parimutuel'], Icon: Icon.DollarIcon, run: go('bet-markets') },
        { id: 'nav-my-bets', category: 'Navigate', title: t('palette.navMyBets.title'), subtitle: t('palette.navMyBets.subtitle'), keywords: ['bet', 'betting', 'prediction', 'position', 'stake', 'payout', 'winnings'], Icon: Icon.DollarIcon, run: betTab('bets') },
        { id: 'nav-bet-oracle-console', category: 'Navigate', title: t('palette.navBetOracleConsole.title'), subtitle: t('palette.navBetOracleConsole.subtitle'), keywords: ['bet', 'oracle', 'resolve', 'market', 'settle', 'publish'], Icon: Icon.DollarIcon, run: betTab('markets') },
    ];
}

/** actionEntries: the actions menu row. */
export const BETTING_ACTION_ENTRIES = Object.freeze([
    Object.freeze({
        id: 'bet-markets',
        handler: 'onBetting',
        labelKey: 'walletMenu.row.betting',
        descriptionKey: 'actionsMenu.betMarketsDescription',
    }),
]);

/** actionEntries: the row ids in the actions menu's shared-control group. */
export const BETTING_ACTION_ENTRY_IDS = Object.freeze(['bet-markets']);

/** ActionsMenu: the row icon, by Icon name. */
export const BETTING_ACTION_ICON_NAMES = Object.freeze({ 'bet-markets': 'LineChartIcon' });

/** walletMenu: the Trade group's row. */
export const BETTING_WALLET_MENU_ROWS = Object.freeze([
    Object.freeze({ id: 'bet-markets', labelKey: 'walletMenu.row.betting', icon: 'HandshakeIcon' }),
]);

/** routeRegistry: [view, route component] rows. */
export const BETTING_ROUTE_COMPONENTS = Object.freeze([
    Object.freeze(['bet-markets', 'BetFeedsList']),
    Object.freeze(['bet-market-detail', 'BetFeedDetail']),
    Object.freeze(['bet-oracle-record', 'OracleRecord']),
    Object.freeze(['bet-create', 'CreateBetFeedForm']),
]);

/** routeRegistry: the side-navigation section each view lights. */
export const BETTING_NAV_SECTIONS = Object.freeze({
    'bet-markets': 'bet-markets',
    'bet-market-detail': 'bet-markets',
    'bet-oracle-record': 'bet-markets',
    'bet-create': 'bet-markets',
});

/** routeRegistry: the sidebar Trade group's destination. */
export const BETTING_TRADE_DESTINATIONS = Object.freeze(['bet-markets']);

/** navHistory: which view context a restored entry needs. */
export const BETTING_RESTORE_RULES = Object.freeze({
    'bet-market-detail': Object.freeze(['betRef', Object.freeze(['chainId', 'feedIndex'])]),
});

/** useDocumentTitle: the window title of the hub. */
export function bettingViewTitles(t) {
    return { 'bet-markets': t('components.leftNav.bettingMarkets', {}, 'Prediction markets') };
}
