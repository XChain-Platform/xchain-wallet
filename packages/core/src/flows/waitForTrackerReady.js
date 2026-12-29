// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Waits out the encoder's UTXO_TRACKER_NOT_READY refusal, which clears by
// itself within a mempool refresh. The refusal comes before the encoder picks
// or holds any coin, so asking again can neither lose nor double anything.
//
// UTXO_TRACKER_STALE is not waited for: it means missing blocks, and once those
// arrive the mempool still has to be read again, which takes minutes.
//
// Use it only where the person can end the wait and nothing is signed without
// them after it: a build that is signed at once gets one attempt instead. Never
// wrap a signature or a broadcast.

import { encoderErrorCode } from '../sdk/encoderErrorCode.js';
import { abortError, assertNotAborted, wait } from './largeMultiSend/encoderPacing.js';

const NOT_READY = 'UTXO_TRACKER_NOT_READY';

export const TRACKER_READY_TIMEOUT_MS = 45_000;
export const TRACKER_READY_POLL_MS = Object.freeze([5_000, 5_000, 10_000]);

// The last try is due at the limit itself, and a timer fires a little late.
const WAKE_SLACK_MS = 1_000;

/**
 * True for the refusal that clears by itself: the code wherever the SDK, the
 * host or a shell message carries it, or the encoder's own line at the start of
 * the message when only the text is left.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isTrackerNotReadyError(error) {
    if (!error || typeof error !== 'object') return false;
    const e = /** @type {any} */ (error);
    if (encoderErrorCode(e) === NOT_READY) return true;
    return [e.details?.context, e.details?.rpcError?.data, e.data]
        .some((data) => data?.reason === NOT_READY);
}

/**
 * Run `request`; while it is refused as not ready, ask again, one request at a
 * time, until `timeoutMs` after the first one started. Any other failure is
 * thrown at once, and so is the refusal once the time is up.
 *
 * An abort ends a pause at once. A request already under way is never cut off:
 * its answer is returned even after an abort, so the caller can hand back the
 * coins it holds.
 *
 * @template T
 * @param {() => Promise<T>} request
 * @param {object} [options]
 * @param {AbortSignal} [options.signal]
 * @param {number} [options.timeoutMs]
 * @param {readonly number[]} [options.pollMs]
 * @param {(attempt: number, retryInMs: number) => void} [options.onRetry]
 * @returns {Promise<T>}
 */
export async function waitForTrackerReady(request, {
    signal,
    timeoutMs = TRACKER_READY_TIMEOUT_MS,
    pollMs = TRACKER_READY_POLL_MS,
    onRetry,
} = {}) {
    const deadline = Date.now() + timeoutMs;
    for (let attempt = 1; ; attempt += 1) {
        assertNotAborted(signal);
        try {
            return await request();
        } catch (error) {
            if (!isTrackerNotReadyError(error)) throw error;
            if (signal?.aborted) throw abortError(signal);
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw error;
            const pause = Math.min(pollMs[Math.min(attempt, pollMs.length) - 1], remaining);
            onRetry?.(attempt, pause);
            await wait(pause, signal);
            // A device that slept through the limit builds nothing on waking.
            if (Date.now() > deadline + WAKE_SLACK_MS) throw error;
        }
    }
}
