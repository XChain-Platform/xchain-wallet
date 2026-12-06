// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { chainIconSmallUrl, platformTokenIconUrl } from '../branding/branding.js';

/**
 * The icon the phone itself shows for a balance row (the AssetMark rule), so the watch draws the
 * same artwork: a native coin uses its chain icon, a token its own image, and the platform token
 * its bundled icon. `bundled` marks artwork shipped inside the app, which loads without any
 * network request and so is not held back by the metadata privacy setting.
 * @param {{ kind?: string, chainId?: string, tick?: string, imageUrl?: string | null } | null | undefined} row
 * @returns {{ url: string, bundled: boolean } | null}
 */
export function watchIconSource(row) {
    if (!row) return null;
    if (row.kind === 'native') {
        const url = chainIconSmallUrl(row.chainId);
        return url ? { url, bundled: true } : null;
    }
    if (typeof row.imageUrl === 'string' && row.imageUrl) {
        return { url: row.imageUrl, bundled: false };
    }
    const platformUrl = platformTokenIconUrl(row.tick);
    return platformUrl ? { url: platformUrl, bundled: true } : null;
}
