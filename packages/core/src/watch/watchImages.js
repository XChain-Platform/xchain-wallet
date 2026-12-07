// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isAssetImageSourceAllowed } from '../shared/components/BalanceList.jsx';

export const WATCH_IMAGE_GLYPH = Symbol('watch-image-glyph');

const DATA_IMAGE_URI = /^data:(image\/[a-z0-9.+-]+)((?:;[^,;]*)*?)(;base64)?,(.*)$/is;

/**
 * The bytes of an inline `data:image/...` URI, or null when it is not one. Read here rather
 * than fetched: the page's connect-src refuses `data:` (img-src alone allows it), so a fetch
 * of a token's inline image always failed and the watch drew a letter instead.
 * @param {string} source
 * @returns {Blob | null}
 */
export function inlineImageBlob(source) {
    const match = typeof source === 'string' ? DATA_IMAGE_URI.exec(source) : null;
    if (!match) return null;
    const [, type, , base64, body] = match;
    try {
        const bytes = base64
            ? Uint8Array.from(atob(body), (character) => character.charCodeAt(0))
            : new TextEncoder().encode(decodeURIComponent(body));
        return bytes.length > 0 ? new Blob([bytes], { type: type.toLowerCase() }) : null;
    } catch {
        return null;
    }
}

export async function fetchWatchImage({
    source,
    settings,
    bundled = false,
    fetchImpl = globalThis.fetch,
}) {
    const privacy = settings?.privacy;

    // Inline artwork is already in the row, so showing it makes no request and the metadata
    // gate does not apply, as on the phone's own balance list (isAssetImageSourceAllowed).
    if (typeof source === 'string' && /^data:/i.test(source)) {
        return inlineImageBlob(source) ?? WATCH_IMAGE_GLYPH;
    }

    // Artwork shipped inside the app loads from the app itself, so the metadata privacy gate,
    // which guards requests to token image hosts, does not apply to it.
    if (bundled && typeof source === 'string' && source && typeof fetchImpl === 'function') {
        try {
            const response = await fetchImpl(source);
            if (!response.ok) return WATCH_IMAGE_GLYPH;
            return await response.blob();
        } catch {
            return WATCH_IMAGE_GLYPH;
        }
    }

    if (privacy?.metadataFetchEnabled !== true
        || privacy.torRouting
        || !isAssetImageSourceAllowed(source, true)
        || typeof fetchImpl !== 'function') {
        return WATCH_IMAGE_GLYPH;
    }

    try {
        const response = await fetchImpl(source, { mode: 'cors' });
        if (!response.ok) return WATCH_IMAGE_GLYPH;
        return await response.blob();
    } catch {
        return WATCH_IMAGE_GLYPH;
    }
}
