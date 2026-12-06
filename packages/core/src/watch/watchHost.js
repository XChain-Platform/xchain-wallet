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
            const icon = watchIconSource(row);
            if (icon) {
                let pending = images.get(icon.url);
                if (!pending) {
                    pending = Promise.resolve(fetchImage({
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
        }));
        if (run !== detailRun || homeState !== state || activeHost?.sync !== sync) return;
        const hashByImageUrl = new Map();
        for (const item of prepared) {
            if (item.image) {
                hashByImageUrl.set(item.imageUrl, item.image.hash);
                sync.sendImage(item.image);
            }
            if (item.detail) sync.sendDetail(item.detail);
        }
        homeState = { ...state, hashByImageUrl };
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
    };
    if (pendingHomeState !== undefined) {
        const state = pendingHomeState;
        pendingHomeState = undefined;
        activeHost.publish(state);
    }
    return true;
}
