// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Mirrors two traits of the real SDK client: connectWs() during a handshake
// resolves at once, and a socket that cannot reconnect emits 'connection_lost'.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationService } from '../../../packages/core/src/notifications/NotificationService.js';

const COINS = ['bitcoin', 'litecoin', 'dogecoin'];
const HANDSHAKE_MS = 100;

function makeExplorer(cap = 5) {
    const explorer = {
        cap,
        open: 0,
        peak: 0,
        refused: 0,
        admit() {
            if (explorer.open >= explorer.cap) {
                explorer.refused += 1;
                return false;
            }
            explorer.open += 1;
            explorer.peak = Math.max(explorer.peak, explorer.open);
            return true;
        },
    };
    return explorer;
}

function makeSdk(explorer) {
    let state = 'closed';
    let epoch = 0;
    const lostHandlers = new Set();
    const live = new Set();
    const tracked = new Set();
    const sdk = {
        dials: [],
        live,
        connectWs: vi.fn(async () => {
            if (state !== 'closed') return null;
            state = 'connecting';
            sdk.dials.push(Date.now());
            const mine = ++epoch;
            await new Promise((resolve) => { setTimeout(resolve, HANDSHAKE_MS); });
            if (mine !== epoch) throw new Error('closed while connecting');
            if (!explorer.admit()) {
                state = 'closed';
                throw new Error('refused');
            }
            state = 'open';
            return {};
        }),
        disconnectWs: vi.fn(() => {
            if (state === 'open') explorer.open -= 1;
            state = 'closed';
            epoch += 1;
            live.clear();
        }),
        onAddress: vi.fn((address) => {
            tracked.add(address);
            if (state === 'open') live.add(address);
            return () => {
                tracked.delete(address);
                live.delete(address);
            };
        }),
        ws: {
            on: (type, cb) => { if (type === 'connection_lost') lostHandlers.add(cb); },
            off: (type, cb) => { if (type === 'connection_lost') lostHandlers.delete(cb); },
            resubscribe: vi.fn(() => { for (const address of tracked) live.add(address); }),
        },
        lose() {
            explorer.open -= 1;
            state = 'closed';
            live.clear();
            for (const cb of [...lostHandlers]) cb({ type: 'connection_lost' });
        },
        lostHandlerCount: () => lostHandlers.size,
    };
    return sdk;
}

function makeSession(explorer, network = 'testnet', coins = COINS) {
    const sdks = new Map();
    const session = {
        network,
        logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
        sdk: (coin, kind = session.network) => {
            const chainId = `${coin}-${kind}`;
            if (!sdks.has(chainId)) sdks.set(chainId, makeSdk(explorer));
            return sdks.get(chainId);
        },
    };
    session.service = new NotificationService({
        getActiveAddresses: async () => coins.map((coin) => ({
            address: `${coin}-address`,
            chainId: `${coin}-${session.network}`,
            label: coin,
            network: session.network,
        })),
        getSdkForChain: (chainId) => {
            const [coin, kind] = chainId.split('-');
            return session.sdk(coin, kind);
        },
        getSettings: async () => ({ activeNetwork: session.network, notifications: {} }),
        notify: vi.fn(async () => true),
        now: () => Date.now(),
        logger: session.logger,
    });
    return session;
}

const isLive = (session, coin) => session.sdk(coin).live.has(`${coin}-address`);

/** Drive an async call that waits on handshake timers. */
async function settle(promise, ms = 1_000) {
    await vi.advanceTimersByTimeAsync(ms);
    await promise;
}

describe('NotificationService socket budget', () => {
    const sessions = [];
    const open = (...args) => {
        const session = makeSession(...args);
        sessions.push(session);
        return session;
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(1_000);
        vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    afterEach(() => {
        for (const session of sessions.splice(0)) session.service.stop();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('holds one socket per chain and none for the network it left', async () => {
        const explorer = makeExplorer(5);
        const session = open(explorer, 'mainnet');
        await settle(session.service.start());
        expect(explorer.open).toBe(3);

        session.network = 'testnet';
        await settle(session.service.refresh());

        expect(explorer.peak).toBe(3);
        expect(explorer.refused).toBe(0);
        expect(explorer.open).toBe(3);
        expect(COINS.every((coin) => isLive(session, coin))).toBe(true);
    });

    it('connects a refused chain once another session frees its slots', async () => {
        const explorer = makeExplorer(5);
        const first = open(explorer);
        const second = open(explorer);
        await settle(first.service.start());
        await settle(second.service.start());
        expect(explorer.refused).toBeGreaterThan(0);

        // Long past the quick attempts, the refused chain is still waiting.
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(isLive(second, 'dogecoin')).toBe(false);

        first.service.stop();
        await vi.advanceTimersByTimeAsync(61_000);
        expect(COINS.every((coin) => isLive(second, coin))).toBe(true);
        expect(explorer.open).toBe(3);
    });

    it('spaces refused attempts up to a one minute cap and warns once', async () => {
        const explorer = makeExplorer(0);
        const session = open(explorer, 'testnet', ['litecoin']);
        await settle(session.service.start(), HANDSHAKE_MS);
        await vi.advanceTimersByTimeAsync(10 * 60_000);

        const { dials } = session.sdk('litecoin');
        const gaps = dials.slice(1).map((at, i) => at - dials[i] - HANDSHAKE_MS);
        expect(gaps.slice(0, 8)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]);
        expect(Math.max(...gaps)).toBe(60_000);
        expect(session.logger.warn).toHaveBeenCalledTimes(1);
    });

    it('recovers every chain when several are refused at once', async () => {
        const explorer = makeExplorer(0);
        const session = open(explorer);
        await settle(session.service.start(), 350);
        explorer.cap = 5;

        await vi.advanceTimersByTimeAsync(3 * 60_000);
        expect(COINS.filter((coin) => isLive(session, coin))).toEqual(COINS);
        expect(explorer.open).toBe(3);
    });

    it('keeps one dial per chain when a refresh lands during the handshake', async () => {
        const explorer = makeExplorer(5);
        const session = open(explorer, 'testnet', ['litecoin']);
        const starting = session.service.start();
        await vi.advanceTimersByTimeAsync(HANDSHAKE_MS / 2);
        const refreshing = session.service.refresh();
        await settle(Promise.all([starting, refreshing]));

        expect(session.sdk('litecoin').dials).toHaveLength(1);
        expect(isLive(session, 'litecoin')).toBe(true);
    });

    it('reconnects a live socket the client gave up on and replays its subscriptions', async () => {
        const explorer = makeExplorer(5);
        const session = open(explorer, 'testnet', ['litecoin']);
        await settle(session.service.start());
        const sdk = session.sdk('litecoin');

        explorer.cap = 0;
        sdk.lose();
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(isLive(session, 'litecoin')).toBe(false);

        explorer.cap = 5;
        await vi.advanceTimersByTimeAsync(61_000);
        expect(isLive(session, 'litecoin')).toBe(true);
        expect(sdk.ws.resubscribe).toHaveBeenCalledTimes(1);
        expect(sdk.onAddress).toHaveBeenCalledTimes(1);
        expect(sdk.lostHandlerCount()).toBe(1);

        session.service.stop();
        expect(sdk.lostHandlerCount()).toBe(0);
    });

    it('closes a socket still in its handshake when the network changes or the service stops', async () => {
        const explorer = makeExplorer(5);
        const session = open(explorer, 'mainnet', ['litecoin']);
        const starting = session.service.start();
        await vi.advanceTimersByTimeAsync(HANDSHAKE_MS / 2);
        session.network = 'testnet';
        const refreshing = session.service.refresh();
        await settle(Promise.all([starting, refreshing]));
        expect(explorer.open).toBe(1);
        expect(isLive(session, 'litecoin')).toBe(true);

        session.network = 'mainnet';
        const switching = session.service.refresh();
        await vi.advanceTimersByTimeAsync(HANDSHAKE_MS / 2);
        session.service.stop();
        await settle(switching);
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(explorer.open).toBe(0);
    });
});
