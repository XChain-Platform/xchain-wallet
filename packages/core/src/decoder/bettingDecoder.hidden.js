// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting decoder, ABSENT (packages/web/src/surfaces/registry.js).
//
// A build whose profile hides `betting` (`apple-store`) swaps the real module
// for this file. It describes nothing, so a BET reads as a generic action.
// It imports nothing and exports the same names as `bettingDecoder.js`; a
// unit test asserts both.

/** No describer: the decoder falls through to its generic reading. */
export function decodeBettingAction() {
    return null;
}
