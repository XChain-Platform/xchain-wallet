// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The chain's published fee schedule (gas table, gas price, oracle prices),
// read once per chain and reused for ten minutes. The gas table and gas price
// are consensus constants that move only with a node upgrade; the oracle
// prices behind the native-coin estimate do move, hence the expiry. A failed
// read is not remembered and is tried again next time.

import { useEffect, useRef, useState } from 'react';
import { cachedFeeSchedule, clearFeeScheduleCache, readFeeSchedule } from '../utils/feeScheduleCache.js';

/** Test seam: forget every cached schedule. */
export function __clearFeeScheduleCache() {
    clearFeeScheduleCache();
}

export function useFeeSchedule({ messaging, chainId } = {}) {
    return useFeeScheduleState({ messaging, chainId }).schedule;
}

/**
 * The schedule plus whether a read is still in flight, so a form can say
 * Calculating while it loads and fall back to review pricing only once the
 * read has failed.
 *
 * @returns {{ schedule: object | null, loading: boolean }}
 */
export function useFeeScheduleState({ messaging, chainId } = {}) {
    const read = messaging?.getFeeSchedule;
    const canRead = typeof read === 'function';
    // The read is keyed on the chain alone: a host that hands out a new
    // function on every property read must not trigger a second read.
    const readRef = useRef(read);
    readRef.current = read;
    const initial = () => {
        const hit = cachedFeeSchedule(chainId);
        return { chainId, schedule: hit, loading: !hit && Boolean(chainId) && canRead };
    };
    const [state, setState] = useState(initial);

    useEffect(() => {
        let active = true;
        // An equal state keeps its object, so a re-run never re-renders.
        const put = (schedule, loading) => setState((prev) => (
            prev.chainId === chainId && prev.schedule === schedule && prev.loading === loading
                ? prev : { chainId, schedule, loading }
        ));
        if (!chainId || !canRead) {
            put(null, false);
            return () => { active = false; };
        }
        const hit = cachedFeeSchedule(chainId);
        if (hit) {
            put(hit, false);
            return () => { active = false; };
        }
        put(null, true);
        readFeeSchedule((req) => readRef.current(req), chainId)
            .then((schedule) => { if (active) put(schedule, false); });
        return () => { active = false; };
    }, [chainId, canRead]);

    // Right after a chain switch the state still holds the other chain's schedule.
    return state.chainId === chainId ? state : initial();
}
