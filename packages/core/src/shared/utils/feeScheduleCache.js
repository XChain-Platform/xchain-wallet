// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// One window's copy of each chain's published fee schedule, read once per
// chain and reused for ten minutes. A failed read is not remembered. Readers
// that ask while a read is under way share its answer.

const MAX_AGE_MS = 10 * 60 * 1000;
const cache = new Map(); // chainId -> { at, schedule }
const inFlight = new Map(); // chainId -> Promise<object | null>

/** The schedule read in the last ten minutes, or null. */
export function cachedFeeSchedule(chainId) {
    const hit = chainId ? cache.get(chainId) : null;
    return hit && Date.now() - hit.at < MAX_AGE_MS ? hit.schedule : null;
}

/** Test seam: forget every cached schedule. */
export function clearFeeScheduleCache() {
    cache.clear();
    inFlight.clear();
}

/**
 * Read a chain's schedule, from the copy when it is fresh. Never rejects.
 *
 * @param {(req: { chainId: string }) => Promise<object | null>} read
 * @param {string} chainId
 * @returns {Promise<object | null>}  null when the chain published none
 */
export function readFeeSchedule(read, chainId) {
    const hit = cachedFeeSchedule(chainId);
    if (hit) return Promise.resolve(hit);
    const running = inFlight.get(chainId);
    if (running) return running;
    const pending = new Promise((resolve) => { resolve(read({ chainId })); })
        .then((answer) => {
            const usable = answer && typeof answer === 'object' && !Array.isArray(answer)
                && answer.gasSchedule ? answer : null;
            if (usable && inFlight.get(chainId) === pending) cache.set(chainId, { at: Date.now(), schedule: usable });
            return usable;
        })
        .catch(() => null)
        .finally(() => { if (inFlight.get(chainId) === pending) inFlight.delete(chainId); });
    inFlight.set(chainId, pending);
    return pending;
}

/**
 * True when the chain's servers said that a protocol fee may be paid from an
 * XCHAIN balance. An older server says nothing, which is not a yes.
 *
 * @param {object | null | undefined} schedule
 */
export function acceptsXchainFee(schedule) {
    return schedule?.xchainFeeAccepted === true;
}

/** The same answer from the last schedule this window read, however old. */
export function xchainFeeKnownAccepted(chainId) {
    return acceptsXchainFee(chainId ? cache.get(chainId)?.schedule : null);
}
