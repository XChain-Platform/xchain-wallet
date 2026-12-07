// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export function watchOpenTarget(parsed, registry) {
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.kind === 'alert') return { view: 'alerts' };
    if (parsed.kind === 'request') return null;
    if (parsed.kind !== 'asset' || typeof parsed.id !== 'string') return null;

    const separator = parsed.id.indexOf(':');
    if (separator <= 0 || separator === parsed.id.length - 1) return null;

    const chainId = parsed.id.slice(0, separator);
    const tick = parsed.id.slice(separator + 1);
    const coin = registry?.get?.(chainId)?.coin;
    const kind = typeof coin === 'string' && coin.toUpperCase() === tick
        ? 'native'
        : 'token';

    return {
        view: 'token-detail',
        tokenRef: { chainId, tick, kind },
    };
}
