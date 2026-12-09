// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface, ABSENT (`registry.js`).
//
// A build whose profile hides the surface (`apple-store`) swaps the real
// module for this file. It imports nothing, so no screen of the surface
// reaches the bundle; it hands the shell no state, no menu handler and no
// palette link, so no entry point renders; and it routes no view, so a
// surface view arriving from anywhere (a restored session, a deep link)
// falls through to Home. There is no flag here to flip.
//
// Keep the export list identical to `betting.jsx`; a unit test asserts it.

/** @see {@link ./betting.jsx} - false here is the entire mechanism. */
export const BETTING_SURFACE_ENABLED = false;

const ABSENT = Object.freeze({
    capture: () => ({}),
    restore: () => {},
    menuHandlers: Object.freeze({}),
    paletteHandlers: () => ({}),
    renderRoute: () => null,
});

/**
 * No state, no handlers, no routes. Calls no hooks, which is stable because
 * the twin is chosen when the bundle is built.
 */
export function useBettingSurface() {
    return ABSENT;
}
