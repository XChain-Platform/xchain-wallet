// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export const EXTENSION_ICON_SIZES = Object.freeze([16, 32, 48, 128]);

// Extension-only toolbar art (option 5 tile). Pre-sized PNGs live here and are
// copied verbatim per size, so the shared favicon used by the other shells is untouched.
export const EXTENSION_ICON_SOURCE_DIR = './icons-src/';

// Largest pre-sized file; the manifest audit checks it covers every size.
export const EXTENSION_ICON_SOURCE = './icons-src/icon-128.png';

export function extensionIconPath(size) {
    return `icons/icon-${size}.png`;
}
