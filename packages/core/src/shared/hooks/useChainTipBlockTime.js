// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useState } from 'react';

/** Read the latest chain block time, failing closed to null. */
export function useChainTipBlockTime(messaging, chainId, enabled = true) {
    const [blockTime, setBlockTime] = useState(/** @type {number | null} */ (null));
    useEffect(() => {
        let cancelled = false;
        setBlockTime(null);
        if (!enabled) return undefined;
        if (typeof messaging?.getChainTipBlockTime !== 'function') return undefined;
        messaging.getChainTipBlockTime({ chainId })
            .then((result) => {
                if (!cancelled) setBlockTime(Number.isFinite(result?.blockTime) ? result.blockTime : null);
            })
            .catch(() => { if (!cancelled) setBlockTime(null); });
        return () => { cancelled = true; };
    }, [chainId, enabled, messaging]);
    return blockTime;
}
