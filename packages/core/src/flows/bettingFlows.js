// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's flows, re-exported by the flows barrel. A build
// whose profile hides the surface swaps this module for
// `bettingFlows.hidden.js`, which exports nothing, so neither the barrel nor
// a host that reads flows by name can reach them there
// (packages/web/src/surfaces/registry.js).

export {
    createMarketAction,
    placeBetAction,
    resolveMarketAction,
    cancelMarketAction,
    buildBetActionPsbt,
} from './betActions.js';
export {
    betFeedsForChain,
    betFeedDetail,
    betsForQuery,
    oracleStats,
    projectBetPayout,
    projectBetFeedCreateFee,
    betPoolAmounts,
} from './betQueries.js';
