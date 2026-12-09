// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The protocol-level parts of a hidden surface. Swapped in for
// `bettingProtocol.js` by a build whose profile hides it: the action is in no
// sign or authoring list, it is refused alone and as a BATCH leg through the
// generic unsupported-action path, and a past one reads as a generic action.
// Imports nothing; exports the same names as the real module (a unit test
// holds it).

export const BETTING_ACTIONS = Object.freeze([]);
// The one protocol name the refusal has to know.
export const BETTING_REFUSED_ACTIONS = Object.freeze(['BET']);
export const BETTING_HOST_ROUTES_ENABLED = false;
export const BETTING_BROADCAST_ROUTES = Object.freeze([]);
export const BETTING_CONSENT_VERBS = Object.freeze({});
export const BETTING_OUT_VERBS = Object.freeze([]);
export function bettingWarningIds() {
    return [];
}
export const BETTING_WARNING_MATCHERS = Object.freeze({});
export const BETTING_CONFIRM_KIND_BY_ACTION = Object.freeze({});
export function bettingConfirmKinds() {
    return {};
}
