// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isNativeShell } from '../shared/nativeShell.js';
import { priceToleranceFor, tokenFiatSeries } from '../shared/utils/portfolioValueHistory.js';
import { buildWatchDetail } from './buildWatchDetail.js';
import { buildWatchSnapshot } from './buildWatchSnapshot.js';
import { watchIconSource } from './watchIconSource.js';
import { fetchWatchImage } from './watchImages.js';
import { watchChart } from './watchChart.js';
import { createWatchBridge } from './watchBridge.js';
import { rasterWatchIcon } from './watchRaster.js';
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
const RESEND_COALESCE_MS = 15 * 1000;

export function publishHomeState(state) {
    if (activeHost) activeHost.publish(state);
    else pendingHomeState = state;
}

export function publishWatchEnabled(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError();
    if (activeHost) return activeHost.publishEnabled(enabled);
    if (pendingHomeState === undefined) return false;
    pendingHomeState = stateWithWatchEnabled(pendingHomeState, enabled);
    return true;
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

/** Send the watch its icons, details and snapshot again, as for a watch that has none. */
export function resendWatchArtwork() {
    return activeHost?.resendArtwork() ?? false;
}

function stopActiveHost() {
    if (!activeHost) return;
    activeHost.sync.cancel();
    activeHost.requests.dispose();
    activeHost = null;
}

function stateWithWatchEnabled(state, enabled) {
    return {
        ...state,
        settings: {
            ...state?.settings,
            watch: {
                ...state?.settings?.watch,
                enabled,
            },
        },
    };
}

export function stopWatchHost() {
    stopActiveHost();
    pendingHomeState = undefined;
}

export async function startWatchHost({
    target = globalThis,
    bridge = createWatchBridge(),
    fetchImage = fetchWatchImage,
    rasterIcon = rasterWatchIcon,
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
    let detailRun = 0;
    // Icon hashes from the newest finished icon pass, kept across publishes so a balance
    // refresh does not send the watch rows without icons while the next pass runs.
    let iconHashes = new Map();
    let iconRun = 0;
    let lastResendAt;
    const priceHistory = (row, state) => {
        if (row.kind === 'native') return state.nativePriceMap?.[row.chainId]?.sparkline;
        const prices = state.tokenPrices?.get?.(`${row.chainId}|hour`);
        const series = tokenFiatSeries(prices?.byTick?.get?.(String(row.tick).toUpperCase()), {
            coinOracle: prices?.coinOracle,
            toleranceMs: priceToleranceFor({ source: 'hourly' }),
        });
        return series?.map((point) => point[1]);
    };
    const sendDetails = async (state) => {
        const run = ++detailRun;
        if (state.settings?.watch?.enabled === false) return;
        const images = new Map();
        const prepared = await Promise.all((state.rows ?? []).slice(0, 50).map(async (row) => {
            let image;
            let icon;
            // Each row stands alone: a row that throws keeps its own icon and detail back,
            // never every other row's.
            try {
                icon = watchIconSource(row);
                if (icon) {
                    let pending = images.get(icon.url);
                    if (!pending) {
                        pending = Promise.resolve()
                            .then(() => fetchImage({
                                source: icon.url,
                                settings: state.settings,
                                bundled: icon.bundled,
                            }))
                            .then((source) => rasterIcon(source))
                            .catch(() => null);
                        images.set(icon.url, pending);
                    }
                    const candidate = await pending;
                    if (candidate?.kind === 'image' && candidate.hash) image = candidate;
                }
                const tokenId = `${row.chainId}:${row.tick}`;
                const chart = watchChart(priceHistory(row, state));
                const cached = buildWatchDetail({ ...row, id: tokenId }, {
                    ...state,
                    artworkHash: image?.hash,
                });
                const detail = cached || chart || image ? {
                    ...(cached || { v: 1, tokenId }),
                    ...(image ? { artworkHash: image.hash } : {}),
                    ...(chart ? { chart } : {}),
                } : null;
                return { detail, image, imageUrl: icon?.url };
            } catch {
                return { detail: null, image, imageUrl: icon?.url };
            }
        }));
        if (activeHost?.sync !== sync) return;
        // A newer publish no longer throws this pass's images away: the phone republishes on
        // every render that changes its inputs, and on a slow phone a pass that had to finish
        // before the next publish never sent an icon at all. An image is named by its content,
        // so a late one is never wrong. Details and hashes are kept only from a pass no newer
        // pass has already finished, so older prices never overwrite newer ones on the watch.
        const stale = run < iconRun;
        const hashByImageUrl = new Map();
        for (const item of prepared) {
            if (item.image) {
                hashByImageUrl.set(item.imageUrl, item.image.hash);
                sync.sendImage(item.image);
            }
            if (item.detail && !stale) sync.sendDetail(item.detail);
        }
        if (stale) return;
        iconRun = run;
        iconHashes = hashByImageUrl;
        send();
    };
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
            hashByImageUrl: iconHashes,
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
        publishEnabled(enabled) {
            if (!homeState) return false;
            this.publish(stateWithWatchEnabled(homeState, enabled));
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
            void sendDetails(state);
        },
        resendArtwork() {
            if (!homeState) return false;
            // The watch reports in when its app opens. Its image store may be empty (a reinstall,
            // a cleared cache, or a send made while it was out of reach, which the phone cannot
            // see), so the icons and details go again rather than once per phone session. The
            // watch reports twice a few seconds apart as it starts; one resend serves both.
            const currentTime = now();
            if (lastResendAt !== undefined && currentTime - lastResendAt < RESEND_COALESCE_MS) return true;
            lastResendAt = currentTime;
            sync.refresh();
            void sendDetails(homeState);
            return true;
        },
    };
    if (pendingHomeState !== undefined) {
        const state = pendingHomeState;
        pendingHomeState = undefined;
        activeHost.publish(state);
    }
    return true;
}
