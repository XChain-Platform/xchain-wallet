// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Waits out the encoder's UTXO_TRACKER_NOT_READY refusal, which clears by
// itself within a mempool refresh. The refusal comes before the encoder picks
// or holds any coin, so asking again can neither lose nor double anything.
//
// With `changeTimeoutMs` it also waits while every coin at the address left with
// this wallet's own last transaction and the change is not listed yet. The host
// refuses that before it asks for a build, so the same holds.
//
// UTXO_TRACKER_STALE is not waited for: it means missing blocks, and once those
// arrive the mempool still has to be read again, which takes minutes.
//
// Use it only where the person can end the wait and nothing is signed without
// them after it: a build that is signed at once gets one attempt instead. Never
// wrap a signature or a broadcast.

import { encoderErrorCode } from '../sdk/encoderErrorCode.js';
import { CHANGE_NOT_READY_CODE } from './inputLiveness.js';
import { abortError, assertNotAborted, wait } from './largeMultiSend/encoderPacing.js';

const NOT_READY = 'UTXO_TRACKER_NOT_READY';

export const TRACKER_READY_TIMEOUT_MS = 45_000;
// The tracker lists new change once a minute.
export const CHANGE_READY_TIMEOUT_MS = 75_000;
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
 * True when the host refused because the change of this wallet's last
 * transaction is not listed yet.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isChangeNotReadyError(error) {
    return /** @type {any} */ (error)?.code === CHANGE_NOT_READY_CODE;
}

/**
 * Run `request`; while it is refused as not ready, ask again, one request at a
 * time, until `timeoutMs` after the first one started, or `changeTimeoutMs`
 * once it was refused for missing change. Any other failure is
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
 * @param {number} [options.changeTimeoutMs]  0, the default, throws a refusal for missing change at once
 * @param {readonly number[]} [options.pollMs]
 * @param {(attempt: number, retryInMs: number, error: unknown) => void} [options.onRetry]
 * @returns {Promise<T>}
 */
export async function waitForTrackerReady(request, {
    signal,
    timeoutMs = TRACKER_READY_TIMEOUT_MS,
    changeTimeoutMs = 0,
    pollMs = TRACKER_READY_POLL_MS,
    onRetry,
} = {}) {
    const startedAt = Date.now();
    let limit = timeoutMs;
    for (let attempt = 1; ; attempt += 1) {
        assertNotAborted(signal);
        try {
            return await request();
        } catch (error) {
            const changeMissing = changeTimeoutMs > 0 && isChangeNotReadyError(error);
            if (!changeMissing && !isTrackerNotReadyError(error)) throw error;
            if (changeMissing) limit = Math.max(limit, changeTimeoutMs);
            const deadline = startedAt + limit;
            if (signal?.aborted) throw abortError(signal);
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw error;
            const pause = Math.min(pollMs[Math.min(attempt, pollMs.length) - 1], remaining);
            onRetry?.(attempt, pause, error);
            await wait(pause, signal);
            // A device that slept through the limit builds nothing on waking.
            if (Date.now() > deadline + WAKE_SLACK_MS) throw error;
        }
    }
}
