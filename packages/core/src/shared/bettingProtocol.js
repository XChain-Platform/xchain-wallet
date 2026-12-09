// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.


// The betting surface's protocol-level parts: the BET action name in the
// sign and authoring lists, its host broadcast routes, its warning cards and
// its confirm card (its decoder lives in decoder/bettingDecoder.js and its
// history labels in bettingSurface.js). Each consumer spreads or calls its part from
// here instead of carrying it inline.
//
// This module exists to be REPLACED. A build whose profile hides `betting`
// (`apple-store`, the iOS app and the Mac App Store app) swaps it for
// `bettingProtocol.hidden.js`, so that build signs no BET (alone or as a BATCH
// leg), offers none, and reads a past one as a generic action
// (packages/web/src/surfaces/registry.js).
//
// No imports: helpers come from the caller, the twin imports nothing, and the
// two export the same names (a unit test holds both).

/** Protocol actions this surface authors and signs. Empty in the twin. */
export const BETTING_ACTIONS = Object.freeze(['BET']);

// The Mac App Store app's main process loads this file unbundled, so no
// build swap reaches it there. `process.mas` is fixed by the Mac App Store
// Electron binary itself, so that host refuses BET exactly as the swapped
// renderer does; everywhere else (browsers have no `process`) it is false.
const MAC_APP_STORE_MAIN = globalThis.process?.mas === true;

/**
 * Protocol actions a build without the surface refuses to sign, alone or as
 * a BATCH leg, and labels generically in history. Empty here, except in the
 * Mac App Store app's main process.
 */
export const BETTING_REFUSED_ACTIONS = Object.freeze(MAC_APP_STORE_MAIN ? ['BET'] : []);

/** Whether this host registers the surface's routes. `false` in the twin. */
export const BETTING_HOST_ROUTES_ENABLED = !MAC_APP_STORE_MAIN;

/** Host routes that broadcast, for broadcastRoutes.js. */
export const BETTING_BROADCAST_ROUTES = Object.freeze([
    'action.createMarket',
    'action.placeBet',
    'action.resolveMarket',
    'action.cancelMarket',
    'action.editBetFeedLists',
]);

/** contractConsentLabels: the verb a contract grant names. */
// BET is the whole market lifecycle, not just one purchase: v0 opens a
// market, v2 buys a position, v3 resolves one to an outcome, v4 cancels and
// refunds, so the line covers the whole grant.
export const BETTING_CONSENT_VERBS = Object.freeze({ BET: 'open prediction markets and buy positions' });

/** ConfirmSummary: verbs that move value out. */
export const BETTING_OUT_VERBS = Object.freeze(['bet']);

/** actionWarnings: the card ids a BET carries, by wire version. */
export function bettingWarningIds(action, version) {
    if (action !== 'BET') return [];
    if (version === '0') return ['MARKET_CREATE'];
    if (version === '3') return ['MARKET_RESOLVE'];
    if (version === '1') return ['MARKET_CANCEL'];
    return [];
}

/** actionWarnings: the decoder lines each card already states. */
export const BETTING_WARNING_MATCHERS = Object.freeze({
    MARKET_CREATE: [/^Market terms cannot be edited after this\./, /^You are the oracle: /],
    MARKET_RESOLVE: [/^This pays out the market\./, /^Resolving cannot be undone/],
    MARKET_CANCEL: [/^Every open (?:position|bet) is refunded in full and the market is over\./],
});

/** confirmStandardModel: action name to confirm kind. */
export const BETTING_CONFIRM_KIND_BY_ACTION = Object.freeze({ BET: 'bet' });

/**
 * confirmStandardModel: the confirm kind. Helpers come from the caller so
 * this module stays import-free.
 */
export function bettingConfirmKinds({ detailOf, neutralizeControlText, formatDisplayAmount }) {
    return {
        // A new market's label is the creator's own words and can be long.
        bet: {
            icon: 'target',
            address: 'source',
            name: ({ decoded }) => (/^open a prediction market\b/i.test(String(decoded?.summary || '')) ? detailOf(decoded, /^market$/i) : ''),
            sentence: ({ decoded, summary }) => {
                const stake = detailOf(decoded, /^stake$/i);
                const rawOutcome = detailOf(decoded, /^outcome$/i);
                const annotated = /^(\d+)\s+\("([\s\S]+)"\)$/.exec(rawOutcome);
                const outcome = annotated
                    ? `${neutralizeControlText(annotated[2], { maxLength: 60 })} (outcome ${annotated[1]})`
                    : rawOutcome ? `outcome ${neutralizeControlText(rawOutcome, { maxLength: 60 })}` : '';
                const tick = String(summary.ticker || '').trim().toUpperCase();
                const figure = [formatDisplayAmount(stake), tick].filter(Boolean).join(' ');
                return figure && outcome ? `Buy ${figure} of ${outcome}` : null;
            },
        },
    };
}
