// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { createSendThrottle } from './watchSendThrottle.js';
import { createWatchSentSet } from './watchSentSet.js';

const SNAPSHOT_RETRY_DELAYS_MS = [250, 1000, 3000];

function canonicalize(value, omitKeys, topLevel = false) {
    if (Array.isArray(value)) return value.map((entry) => canonicalize(entry, omitKeys));
    if (!value || typeof value !== 'object') return value;

    const entries = Object.keys(value)
        .filter((key) => !topLevel || !omitKeys.has(key))
        .sort()
        .map((key) => [key, canonicalize(value[key], omitKeys)]);
    return Object.fromEntries(entries);
}

/**
 * Hash JSON-compatible content with stable object-key ordering.
 *
 * @param {unknown} value
 * @param {string[]} [omitKeys]
 * @returns {string}
 */
export function watchContentHash(value, omitKeys = []) {
    const canonicalJson = JSON.stringify(canonicalize(value, new Set(omitKeys), true));
    return bytesToHex(sha256(new TextEncoder().encode(canonicalJson)));
}

export function createWatchSync({
    bridge,
    intervalMs = 30000,
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
}) {
    const sent = createWatchSentSet();
    let latestSnapshot;
    let latestSnapshotHash;
    let lastSnapshotHash;
    let lastSnapshotAttempt;
    let reachable;
    let activated;
    let previousSettingsHash;
    let previousRequestHash;
    let pendingSnapshot;
    let pendingSnapshotHash;
    let retryAttempt = 0;
    let retryTimer = null;
    let generation = 0;
    let nextSnapshotAttemptId = 0;
    let lastSuccessfulSnapshotAttemptId = 0;

    function clearSnapshotRetry() {
        if (retryTimer !== null) {
            clearTimer(retryTimer);
            retryTimer = null;
        }
        pendingSnapshot = undefined;
        pendingSnapshotHash = undefined;
        retryAttempt = 0;
    }

    function scheduleSnapshotRetry() {
        if (retryTimer !== null || pendingSnapshot === undefined
            || retryAttempt >= SNAPSHOT_RETRY_DELAYS_MS.length) return;
        const delay = SNAPSHOT_RETRY_DELAYS_MS[retryAttempt];
        retryAttempt += 1;
        retryTimer = setTimer(() => {
            retryTimer = null;
            if (pendingSnapshot === undefined || pendingSnapshotHash === lastSnapshotHash) return;
            throttle.offer({ snapshot: pendingSnapshot, hash: pendingSnapshotHash }, { urgent: true });
        }, delay);
    }

    function settleSnapshotSend(attempt, succeeded) {
        attempt.settled = true;
        if (attempt.generation !== generation) return;
        if (!succeeded) {
            if (attempt.id < lastSuccessfulSnapshotAttemptId
                || (lastSnapshotAttempt?.id > attempt.id && !lastSnapshotAttempt.settled)) return;
            pendingSnapshot = latestSnapshot;
            pendingSnapshotHash = latestSnapshotHash;
            scheduleSnapshotRetry();
            return;
        }
        if (attempt.id >= lastSuccessfulSnapshotAttemptId) {
            lastSuccessfulSnapshotAttemptId = attempt.id;
            lastSnapshotHash = attempt.hash;
        }
        if (attempt.hash === pendingSnapshotHash) clearSnapshotRetry();
    }

    const throttle = createSendThrottle({
        intervalMs,
        now,
        setTimer,
        clearTimer,
        send({ snapshot, hash }) {
            const attempt = {
                generation,
                hash,
                id: nextSnapshotAttemptId += 1,
                settled: false,
            };
            lastSnapshotAttempt = attempt;
            try {
                return Promise.resolve(bridge.sendSnapshot(snapshot)).then(
                    (result) => settleSnapshotSend(attempt, result !== false),
                    () => settleSnapshotSend(attempt, false),
                );
            } catch {
                settleSnapshotSend(attempt, false);
                return undefined;
            }
        },
    });

    function sendSnapshot(snapshot, options = {}) {
        latestSnapshot = snapshot;
        const hash = watchContentHash(snapshot, ['builtAt']);
        latestSnapshotHash = hash;
        if (pendingSnapshot !== undefined) {
            pendingSnapshot = snapshot;
            pendingSnapshotHash = hash;
        }
        const settingsHash = watchContentHash({ settings: snapshot?.settings });
        const requestHash = watchContentHash({ request: snapshot?.request });
        const settingsChanged = previousSettingsHash !== undefined
            && settingsHash !== previousSettingsHash;
        const requestChanged = previousRequestHash !== undefined
            && requestHash !== previousRequestHash;
        previousSettingsHash = settingsHash;
        previousRequestHash = requestHash;
        if (!options.force && hash === lastSnapshotHash) {
            throttle.cancel();
            clearSnapshotRetry();
            return false;
        }
        if (!options.force && lastSnapshotAttempt?.generation === generation
            && lastSnapshotAttempt.hash === hash && !lastSnapshotAttempt.settled) {
            throttle.cancel();
            return false;
        }
        throttle.offer({ snapshot, hash }, {
            urgent: settingsChanged || requestChanged
                || options.settingsChanged === true || options.requestChanged === true,
        });
        return true;
    }

    function sendOnce(kind, value, send) {
        const hash = kind === 'image' ? value?.hash : watchContentHash(value);
        if (typeof hash !== 'string' || !hash || sent.has(kind, hash)) return false;
        sent.add(kind, hash);
        try {
            Promise.resolve(send(value)).catch(() => {});
        } catch {}
        return true;
    }

    function resend() {
        if (latestSnapshot !== undefined) sendSnapshot(latestSnapshot, { force: true });
    }

    function retryPendingSnapshot() {
        if (pendingSnapshot === undefined || pendingSnapshotHash === lastSnapshotHash) return;
        if (lastSnapshotAttempt?.generation === generation
            && lastSnapshotAttempt.hash === pendingSnapshotHash && !lastSnapshotAttempt.settled) return;
        if (retryTimer !== null) {
            clearTimer(retryTimer);
            retryTimer = null;
        }
        retryAttempt = 0;
        throttle.offer({ snapshot: pendingSnapshot, hash: pendingSnapshotHash }, { urgent: true });
    }

    function cancel() {
        generation += 1;
        throttle.cancel();
        clearSnapshotRetry();
    }

    return {
        sendSnapshot,
        sendImage: (image) => sendOnce('image', image, bridge.sendImage.bind(bridge)),
        sendDetail: (detail) => sendOnce('detail', detail, bridge.sendDetail.bind(bridge)),
        refresh() {
            sent.clear();
            resend();
        },
        watchState(state) {
            const changed = sent.noteAppVersion(state?.appVersion);
            if (changed) retryPendingSnapshot();
            return changed;
        },
        setReachable(nextReachable) {
            const returned = reachable === false && nextReachable === true;
            reachable = nextReachable;
            if (returned) resend();
        },
        setActivated(nextActivated) {
            const becameActive = activated === false && nextActivated === true;
            activated = nextActivated;
            if (becameActive) retryPendingSnapshot();
        },
        removeWatchData() {
            sent.clear();
            cancel();
            lastSnapshotHash = undefined;
            try {
                return Promise.resolve(bridge.removeWatchData()).catch(() => false);
            } catch {
                return Promise.resolve(false);
            }
        },
        cancel,
    };
}
