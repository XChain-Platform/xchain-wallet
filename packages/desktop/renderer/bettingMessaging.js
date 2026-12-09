// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's messaging client, re-exported by the desktop
// renderer's messaging.js (the web shell has its own copy over its own
// transport). The Mac App Store renderer (`apple-store`) swaps this module
// for `bettingMessaging.hidden.js`, which exports no method, so the messaging
// object the shared routes read has none of them there
// (packages/web/src/surfaces/registry.js).

import { sendMessage } from './bridgeMessaging.js';

// BET writes. Each format gets its own route: a resolve and a place-bet differ
// on the wire only by AMOUNT, so the version is never inferred at this boundary.
export function createMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.createMarket', opts));
}

export function createMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.createMarket.hw', opts));
}

export function placeBetAction(opts) {
    return /** @type {any} */ (sendMessage('action.placeBet', opts));
}

export function placeBetActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.placeBet.hw', opts));
}

export function resolveMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.resolveMarket', opts));
}

export function resolveMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.resolveMarket.hw', opts));
}

export function cancelMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.cancelMarket', opts));
}

export function cancelMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.cancelMarket.hw', opts));
}

export function editBetFeedListsAction(opts) {
    return /** @type {any} */ (sendMessage('action.editBetFeedLists', opts));
}

export function editBetFeedListsActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.editBetFeedLists.hw', opts));
}

/**
 * Compose a BET action through the allow-listed sdk.betting.*Params builder
 * host-side, so the confirm page previews the wire params the encoder will see.
 * Resolves with the same envelope as composeForConfirm plus those params.
 *
 * @param {object} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope & { betParams: object }>}
 */
export function composeBetForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.bet.composeForConfirm', opts));
}

export function buildBetActionPsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('action.bet.psbt', opts));
}

// BET reads (no signing): market list / one market with pools + timeline / placed
// bets / an oracle track record.
export function betFeeds(req) {
    return /** @type {any} */ (sendMessage('bet.feeds', req));
}

export function betFeed(req) {
    return /** @type {any} */ (sendMessage('bet.feed', req));
}

export function bets(req) {
    return /** @type {any} */ (sendMessage('bet.bets', req));
}

export function betOracle(req) {
    return /** @type {any} */ (sendMessage('bet.oracle', req));
}

export function betProjectPayout(req) {
    return /** @type {any} */ (sendMessage('bet.projectPayout', req));
}

export function betProjectFeedCreateFee(req) {
    return /** @type {any} */ (sendMessage('bet.projectFeedCreateFee', req));
}
