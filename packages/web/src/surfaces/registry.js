// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Which SURFACES a build profile carries (§2.3, §7).
//
// The 2026-10-09 review decision is to ship every product surface in every
// profile, including every store build. A store profile still differs in CSP,
// sourcemaps, packaging, and its signed profile stamp; it does not mean a
// reduced product.
//
// The compile-out mechanism stays available for a future reviewed decision.
// If a surface is listed below, this file is data read at BUILD time by
// vite.config.js, and the hiding mechanism is module-graph surgery, not a
// boolean the app evaluates:
//
//   vite aliases `surfaces/<name>.jsx` -> `surfaces/<name>.hidden.jsx`, whose
//   twin imports NOTHING. The route components of a hidden surface never enter
//   the bundle, so there is nothing left to switch on. That is checkable in the
//   artifact rather than asserted in prose, which is the whole point: a `store`
// label in a signed manifest  has to be earned.
//
// WHAT IS IN THE DEX SURFACE, and what deliberately is not. Everything below
// is a judgment about one App Review question ("is this an exchange?"), so it
// is written down rather than inferred from which files happened to move:
//
//   IN:  the order book and the pair views (markets, market, markets-picker,
//        market-activity), order authoring and management (create-order,
//        my-orders, cross-chain-order), and the swap lane (swap, my-swaps,
//        cross-chain-swap).
//        These are the screens a reviewer reads as a trading venue.
//   OUT: `coinpay` / `obligations`. They SETTLE an order that already matched.
//        A user holds one seed across shells, so a match made on web can come
//        due while they hold the phone; removing the ability to pay it would
//        strand a real obligation, which is a harm, not a compliance win.
//   OUT: `dispensers`. A dispenser is the user's own vending address, not a
//        venue with counterparties and an order book.
//   OUT: `sell-name`, an ownership transfer priced in coin, reached only from
//        a token you already own.
//   OUT: `bet-markets` and the betting lane. That is the `betting` surface
//        below, a separate decision.
//
// THE BETTING SURFACE (operator ruling 2026-12-09, after Apple rejected iOS
// 0.343.1 under guideline 2.5.19 for "sports betting functionality"). It is
// hidden in `apple-store`, the profile the iPhone/iPad app and the Mac App
// Store app build with, and nowhere else: Google Play, the web wallet, the
// extension and the direct-download desktop builds keep it. It replaces the
// 2026-09-09 ruling that betting ships in every build.
//
// It is wider than one route module, because the betting lane reaches the
// shell in several places: its routes and view state (`surfaces/betting.jsx`),
// the palette, menu, title and navigation entries (core `bettingSurface.js`),
// the messaging client (`bettingMessaging.js` in the web and desktop shells),
// the host routes (`bettingHostRoutes.js`) and the flows barrel
// (`flows/bettingFlows.js`). Each has a `.hidden` twin listed in
// SURFACE_TWINS, and the copy it renders is dropped from every locale by
// `surfaceBuild.js` using SURFACE_LOCALE_KEYS.
//
/** Profile names are owned by `src/csp.js`; imported so the two cannot drift. */
import { BUILD_PROFILES, DEFAULT_BUILD_PROFILE } from '../csp.js';

export { BUILD_PROFILES, DEFAULT_BUILD_PROFILE };

/** Every surface that CAN be hidden. A name with no twin pair is a build error. */
export const SURFACES = Object.freeze(['dex', 'betting']);

/**
 * Surfaces each profile compiles OUT. Subtractive, like the CSP beside it: a
 * profile can only ever hold less than the full app, never more, so nothing
 * here can add a surface to a build nobody reviews as closely as the web one.
 *
 * @type {Record<string, readonly string[]>}
 */
export const HIDDEN_SURFACES = Object.freeze({
    default: Object.freeze([]),
    store: Object.freeze([]),
    'apple-store': Object.freeze(['betting']),
});

/**
 * The views a surface owns. Not used to route (the surface module owns its own
 * routing); used by tests to assert that no hidden view still resolves, and by
 * anyone reading this file to see the blast radius without opening the module.
 *
 * @type {Record<string, readonly string[]>}
 */
export const SURFACE_VIEWS = Object.freeze({
    dex: Object.freeze([
        'markets',
        'markets-picker',
        'market',
        // The Trade page a market opens.
        'market-trade',
        'market-activity',
        'swap',
        'my-swaps',
        // One swap, opened from its My Swaps row.
        'swap-detail',
        // Swap Details' Edit and Cancel forms.
        'edit-swap',
        'cancel-swap',
        'create-order',
        'my-orders',
        // One order, opened from its My Orders row.
        'order-detail',
        // Order detail's Edit and Cancel forms.
        'edit-order',
        'cancel-order',
        'cross-chain-swap',
        'cross-chain-order',
    ]),
    betting: Object.freeze([
        'bet-markets',
        'bet-market-detail',
        'bet-oracle-record',
        'bet-create',
    ]),
});

/**
 * Modules the Mac App Store renderer alone swaps for a `.hidden` twin, as
 * paths under `packages/`. Apple review ruled the camera unneeded there
 * (guideline 2.4.5(i)), so camera QR scanning is compiled out of that build.
 * It cannot ride on the `apple-store` profile, which the iOS app shares and
 * which keeps the camera. Swapped by `surfaceTwinPlugin` when the desktop
 * config passes `{ macAppStore: true }` (XCHAIN_BUILD_MAS=1); the one flag
 * module is read by every scan entry point.
 */
export const MAC_APP_STORE_TWINS = Object.freeze([
    'core/src/shared/cameraScan.js',
]);

/**
 * Route components a hidden surface must not drag into the bundle.
 *
 * The alias swap is what removes them; this list is what PROVES it removed
 * them. `vite.config.js` refuses a build in which any of these modules
 * resolves while the surface is hidden, so a second importer appearing
 * somewhere (the one way the mechanism can silently fail) breaks the build
 * instead of quietly shipping a hidden-profile artifact with a DEX in it.
 *
 * Shared components a hidden surface merely USES are not listed: ReceivePicker
 * is a thin wrapper over the shared TokenPicker, so its presence proves nothing.
 *
 * @type {Record<string, readonly string[]>}
 */
export const SURFACE_MODULES = Object.freeze({
    dex: Object.freeze([
        'shared/routes/MarketsList.jsx',
        'shared/routes/MarketView.jsx',
        // The Trade page (also drawn in place by MarketView).
        'shared/routes/MarketTrade.jsx',
        'shared/routes/MarketActivity.jsx',
        'shared/routes/CreateOrderForm.jsx',
        'shared/routes/MyOrdersView.jsx',
        'shared/routes/OrderDetail.jsx',
        'shared/routes/EditOrderForm.jsx',
        'shared/routes/CancelOrderForm.jsx',
        'shared/routes/MySwapsView.jsx',
        'shared/routes/SwapDetail.jsx',
        'shared/routes/EditSwapForm.jsx',
        'shared/routes/CancelSwapForm.jsx',
        'shared/routes/SwapForm.jsx',
        'shared/routes/CrossChainSwapForm.jsx',
        'shared/routes/CrossChainOrderForm.jsx',
    ]),
    // Every betting screen and the flows behind them. Shared pieces the
    // governance polls reuse (BetMarketCard.jsx's QuestionCard, the card and
    // list stylesheets, the outcome layout, betOutcomeLabels.js for confirm
    // text) are not listed; tree-shaking drops their betting-only exports.
    betting: Object.freeze([
        'shared/routes/BetFeedsList.jsx',
        'shared/routes/BetFeedDetail.jsx',
        'shared/routes/CreateBetFeedForm.jsx',
        'shared/routes/BetMarketHero.jsx',
        'shared/routes/betMarketSeries.js',
        'shared/routes/OracleRecord.jsx',
        'shared/routes/OracleRecordHero.jsx',
        'shared/routes/oracleRecordSeries.js',
        'shared/routes/OracleConsole.jsx',
        'shared/components/BetMyBetsPanel.jsx',
        'flows/betActions.js',
        'flows/betQueries.js',
    ]),
});

/**
 * The modules each surface swaps for a `.hidden` twin when it is hidden,
 * as paths under `packages/`. The twin sits beside the module with `.hidden`
 * before the extension, exports the same names, and imports none of the
 * surface. `surfaceBuild.js` swaps them by RESOLVED path, so every importer,
 * whatever specifier it uses, gets the twin.
 *
 * @type {Record<string, readonly string[]>}
 */
export const SURFACE_TWINS = Object.freeze({
    dex: Object.freeze(['web/src/surfaces/dex.jsx']),
    betting: Object.freeze([
        'web/src/surfaces/betting.jsx',
        'core/src/shared/bettingSurface.js',
        'core/src/shared/bettingProtocol.js',
        'core/src/decoder/bettingDecoder.js',
        'core/src/flows/bettingFlows.js',
        'extension/src/background/bettingHostRoutes.js',
        'web/src/bettingMessaging.js',
        'desktop/renderer/bettingMessaging.js',
    ]),
});

/**
 * The copy a hidden surface takes out of every locale.
 *
 * `prefixes` and `keys` name the surface's own strings; a build that hides
 * the surface drops those entries from each locale module. `shared` names
 * keys under those prefixes that screens OUTSIDE the surface also render
 * (the list pickers on the trade forms reuse the market form's "Choose
 * Allow-List"); they are kept. `rename` moves a kept key out of a namespace
 * whose name is itself surface vocabulary, in the locale entry and at every
 * call site alike, so the shared copy survives without the old name.
 *
 * `modules` names locale modules that are wholly the surface's, dropped from
 * every locale index.
 *
 * @type {Record<string, { prefixes: readonly string[], keys: readonly string[], shared: readonly string[], rename: Readonly<Record<string, string>>, modules: readonly string[] }>}
 */
export const SURFACE_LOCALE_KEYS = Object.freeze({
    dex: Object.freeze({ prefixes: Object.freeze([]), keys: Object.freeze([]), shared: Object.freeze([]), rename: Object.freeze({}), modules: Object.freeze([]) }),
    betting: Object.freeze({
        prefixes: Object.freeze([
            'actionWarnings.marketCancel.',
            'actionWarnings.marketCreate.',
            'actionWarnings.marketResolve.',
            'betCreate.',
            'components.betMarketCard.',
            'palette.navBetOracleConsole.',
            'palette.navBetting.',
            'palette.navMyBets.',
            'screen.actionDisplayLabel.BET',
            'screen.BetFeedDetail.',
            'screen.BetFeedsList.',
            'screen.BetMarketCard.',
            'screen.BetMarketHero.',
            'screen.BetMyBetsPanel.',
            'screen.betOutcomeLabels.',
            'screen.CreateBetFeedForm.',
            'screen.OracleConsole.',
            'screen.OracleRecord.',
            'screen.OracleRecordHero.',
        ]),
        keys: Object.freeze([
            'actionsMenu.betMarketsDescription',
            'components.confirmSummary.verbPlaceBet',
            'components.leftNav.bettingMarkets',
            'screen.pinned22.predictionMarketsLoadFailed',
            'screen.pinned23.predictionMarketsUnavailable',
            'walletMenu.row.betting',
        ]),
        shared: Object.freeze([
            // The governance polls' QuestionCard donut falls back to these.
            'components.betMarketCard.noBets',
            'components.betMarketCard.oddsInside',
            'screen.betOutcomeLabels.namedOutcome',
            'screen.betOutcomeLabels.outcome',
            'screen.betOutcomeLabels.outcomeValue',
            'screen.CreateBetFeedForm.chooseAllowList',
            'screen.CreateBetFeedForm.chooseBlockList',
            'screen.CreateBetFeedForm.clearAllowList',
            'screen.CreateBetFeedForm.clearBlockList',
            'screen.CreateBetFeedForm.customDays',
            'screen.CreateBetFeedForm.noTokenYet',
            'screen.CreateBetFeedForm.oracle',
            'screen.CreateBetFeedForm.preparingReview',
            'screen.CreateBetFeedForm.question',
            'screen.CreateBetFeedForm.you',
            'screen.OracleConsole.cancelNoun',
            'screen.OracleRecord.filterMarkets',
            'screen.OracleRecord.oracleAddress',
            'screen.OracleRecord.searchMarkets',
        ]),
        rename: Object.freeze({
            'components.betMarketCard.noBets': 'components.questionCardCopy.empty',
            'components.betMarketCard.oddsInside': 'components.questionCardCopy.inside',
            'screen.betOutcomeLabels.': 'screen.outcomeLabelCopy.',
            'screen.CreateBetFeedForm.': 'screen.sharedFormCopy.',
        }),
        // Locale modules that hold nothing but the surface's copy, dropped
        // from every locale index whole.
        modules: Object.freeze(['betCreate']),
    }),
});

/**
 * Is `surface` compiled into a build of `profile`?
 *
 * Throws on an unknown profile or surface rather than answering, on the same
 * reasoning as `resolveBuildProfile`: a typo that quietly answers either way
 * makes the built surface set disagree with the reviewed registry. That is not
 * reliably discoverable by looking at the running app.
 *
 * @param {string} surface
 * @param {string} [profile]
 * @returns {boolean}
 */
export function isSurfaceEnabled(surface, profile = DEFAULT_BUILD_PROFILE) {
    if (!SURFACES.includes(surface)) {
        throw new Error(
            `surfaces: unknown surface ${JSON.stringify(surface)};`
            + ` expected one of ${SURFACES.join(', ')}`,
        );
    }
    if (!BUILD_PROFILES.includes(profile)) {
        throw new Error(
            `surfaces: unknown build profile ${JSON.stringify(profile)};`
            + ` expected one of ${BUILD_PROFILES.join(', ')}`,
        );
    }
    return !(HIDDEN_SURFACES[profile] ?? []).includes(surface);
}

/**
 * The surfaces a profile hides, in SURFACES order.
 * @param {string} [profile]
 * @returns {string[]}
 */
export function hiddenSurfacesFor(profile = DEFAULT_BUILD_PROFILE) {
    return SURFACES.filter((s) => !isSurfaceEnabled(s, profile));
}
