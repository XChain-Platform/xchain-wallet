// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The host routes of a hidden surface: none. A build whose profile hides it
// swaps `bettingHostRoutes.js` for this file, so its host registers no route
// for the surface and a request naming one gets the host's unknown-route
// answer. Imports nothing; exports the same names (a unit test holds it).

export const BETTING_SPENDING_ACTION_NAMES = Object.freeze([]);

export function registerBettingHostRoutes() {}
