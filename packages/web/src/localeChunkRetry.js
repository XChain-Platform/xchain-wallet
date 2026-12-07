// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The in-page retry for a locale chunk on the dev server. A browser remembers
// a module URL whose dynamic import failed, so a second pick of the same
// locale replays the failure without a request; importing the chunk under a
// fresh query is the only way to request it again without a reload.
//
// A built page pins every chunk by its exact URL in the import map, and a
// fresh query has no entry there, so the browser would run its bytes unpinned.
// A built page therefore never registers this importer, and the importer
// refuses on any page that carries an import map. A built page recovers a
// failed locale chunk through the pinned check in chunkRecovery.js instead.

/** True when the page carries an import map, which a built page uses for pins. */
function pageHasImportMap() {
    return typeof document !== 'undefined'
        && document.querySelector('script[type="importmap"]') !== null;
}

/**
 * Import a locale chunk under its fresh retry URL. Only the dev server, where
 * no chunk carries a pin, may do this; anywhere else it rejects without a
 * request.
 *
 * @param {string} url a same-origin .js URL that core's failedChunkUrl accepted
 * @returns {Promise<unknown>}
 */
export function importDevLocaleChunk(url) {
    if (!import.meta.env.DEV || pageHasImportMap()) {
        return Promise.reject(new Error('Refusing to import a locale chunk under a URL the page does not pin'));
    }
    return import(/* @vite-ignore */ url);
}
