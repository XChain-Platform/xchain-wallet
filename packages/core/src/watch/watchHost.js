// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isNativeShell } from '../shared/nativeShell.js';
import { buildWatchSnapshot } from './buildWatchSnapshot.js';
import { createWatchBridge } from './watchBridge.js';
import { createWatchSync } from './watchSync.js';

export function createPendingRequestSlot({
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    onChange,
}) {
    let request = null;
    let timer;

    const disarm = () => {
        if (timer === undefined) return;
        clearTimer(timer);
        timer = undefined;
    };

    const clear = (id) => {
        if (request === null || (id !== undefined && id !== request.id)) return;
        disarm();
        request = null;
        onChange(null);
    };

    const set = (nextRequest) => {
        const hasExpiry = Object.hasOwn(nextRequest, 'expiresAt');
        let delay;
        if (hasExpiry) {
            const currentTime = now();
            if (!(nextRequest.expiresAt > currentTime)) return;
            delay = nextRequest.expiresAt - currentTime;
        }

        disarm();
        request = nextRequest;

        if (hasExpiry) {
            const armedRequest = nextRequest;
            timer = setTimer(() => {
                if (request !== armedRequest) return;
                timer = undefined;
                request = null;
                onChange(null);
            }, delay);
        }

        onChange(nextRequest);
    };

    return {
        set,
        clear,
        get: () => request,
        dispose() {
            disarm();
            request = null;
        },
    };
}

let activeHost = null;
let pendingHomeState;
const TEST_ALERT_TTL_MS = 15 * 60 * 1000;

export function publishHomeState(state) {
    if (activeHost) activeHost.publish(state);
    else pendingHomeState = state;
}

export function setPendingRequest(request) {
    activeHost?.requests.set(request);
}

export function clearPendingRequest(id) {
    activeHost?.requests.clear(id);
}

export function sendWatchTestAlert(entry) {
    return activeHost?.sendTestAlert(entry) ?? false;
}

function stopActiveHost() {
    if (!activeHost) return;
    activeHost.sync.cancel();
    activeHost.requests.dispose();
    activeHost = null;
}

export function stopWatchHost() {
    stopActiveHost();
    pendingHomeState = undefined;
}

export async function startWatchHost({
    target = globalThis,
    bridge = createWatchBridge(),
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
} = {}) {
    stopActiveHost();
    try {
        if (!isNativeShell(target) || !await bridge.isAvailable()) return false;
    } catch {
        return false;
    }

    const sync = createWatchSync({ bridge, now, setTimer, clearTimer });
    let homeState;
    let testAlert;
    const send = (options) => {
        if (!homeState) return false;
        const currentTime = now();
        if (testAlert && currentTime - testAlert.at >= TEST_ALERT_TTL_MS) {
            testAlert = undefined;
        }
        const inbox = testAlert
            ? [testAlert, ...(homeState.inbox ?? [])].slice(0, 20)
            : homeState.inbox;
        sync.sendSnapshot(buildWatchSnapshot({
            ...homeState,
            balancesAt: homeState.balancesAt ?? homeState.balancesFetchedAt,
            session: homeState.session ?? 'unlocked',
            activeAccountId: homeState.activeAccountId ?? homeState.accountId,
            request: requests.get() ?? undefined,
            inbox,
        }, { now: currentTime }), options);
        return true;
    };
    const requests = createPendingRequestSlot({
        now,
        setTimer,
        clearTimer,
        onChange: () => send(),
    });
    activeHost = {
        sync,
        requests,
        sendTestAlert(entry) {
            if (!homeState) return false;
            testAlert = entry;
            send({ force: true, requestChanged: true });
            return true;
        },
        publish(state) {
            homeState = state;
            if (state?.session === 'locked' || state?.lockReason === 'auto-lock') {
                if (requests.get()) {
                    requests.clear();
                    return;
                }
            }
            send();
        },
    };
    if (pendingHomeState !== undefined) {
        const state = pendingHomeState;
        pendingHomeState = undefined;
        activeHost.publish(state);
    }
    return true;
}
