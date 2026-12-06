// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import {
    startVisibleInterval,
    startVisiblePoll,
} from '../../../packages/core/src/shared/utils/visibleInterval.js';
import {
    clearTokenInfoCache,
    readTokenInfoCache,
    tokenInfoCacheKey,
    writeTokenInfoCache,
    TOKEN_INFO_CACHE_MAX,
} from '../../../packages/core/src/shared/utils/tokenInfoCache.js';
import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
    getTokenFiatRate,
    refreshTokenFiatRate,
    TOKEN_RATE_CACHE_MAX,
} from '../../../packages/core/src/flows/priceLookup.js';
import {
    ESCROW_READ_CACHE_MAX,
    useEscrowedBalances,
} from '../../../packages/core/src/shared/hooks/useEscrowedBalances.js';

class VisibilityTarget extends EventTarget {
    visibilityState = 'visible';

    setVisibility(state) {
        this.visibilityState = state;
        this.dispatchEvent(new Event('visibilitychange'));
    }
}

beforeEach(() => {
    vi.useFakeTimers();
    _resetPriceLookupForTests();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => {
    cleanup();
    clearTokenInfoCache();
    _resetPriceLookupForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('memory cache bounds', () => {
    it('evicts least-recently-used metadata and image-bearing records', () => {
        const chainId = 'bitcoin-regtest';
        for (let i = 0; i < TOKEN_INFO_CACHE_MAX; i += 1) {
            writeTokenInfoCache(tokenInfoCacheKey(chainId, `TICK${i}`), {
                images: [{ url: `https://images.test/${i}.png` }],
            });
        }
        expect(readTokenInfoCache(tokenInfoCacheKey(chainId, 'TICK0')).hit).toBe(true);

        writeTokenInfoCache(tokenInfoCacheKey(chainId, 'OVERFLOW'), { images: [] });

        expect(readTokenInfoCache(tokenInfoCacheKey(chainId, 'TICK0')).hit).toBe(true);
        expect(readTokenInfoCache(tokenInfoCacheKey(chainId, 'TICK1')).hit).toBe(false);
        expect(readTokenInfoCache(tokenInfoCacheKey(chainId, 'OVERFLOW')).hit).toBe(true);
    });

    it('evicts least-recently-used token prices', async () => {
        const now = Date.parse('2026-07-27T12:00:00Z');
        let currentTick = '';
        configureFiatRateSource({
            now: () => now,
            explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
            fetch: async () => ({
                ok: true,
                json: async () => ({
                    data: [{
                        coin_pair: `${currentTick}/USD`,
                        price: '1',
                        block_timestamp: Math.floor(now / 1000) - 60,
                        status: 'FINALIZED',
                    }],
                }),
            }),
        });
        for (let i = 0; i < TOKEN_RATE_CACHE_MAX; i += 1) {
            currentTick = `TICK${i}`;
            await refreshTokenFiatRate({ chainCoin: 'bitcoin', tick: currentTick, nativeTicker: 'BTC' });
        }
        expect(getTokenFiatRate({ chainCoin: 'bitcoin', tick: 'TICK0' })).not.toBeNull();

        currentTick = 'OVERFLOW';
        await refreshTokenFiatRate({ chainCoin: 'bitcoin', tick: currentTick, nativeTicker: 'BTC' });

        expect(getTokenFiatRate({ chainCoin: 'bitcoin', tick: 'TICK0' })).not.toBeNull();
        expect(getTokenFiatRate({ chainCoin: 'bitcoin', tick: 'TICK1' })).toBeNull();
    });

    it('caps completed history reads per host transport', async () => {
        const messaging = { getEscrowedTokens: vi.fn(async () => ({ rows: [] })) };
        const propsFor = (index) => {
            const address = `address-${index}`;
            return {
                balances: { 'litecoin-testnet': [{ address, balances: { tokens: [] } }] },
                activeByChain: { 'litecoin-testnet': { address } },
            };
        };
        const { rerender } = renderHook(
            ({ index }) => useEscrowedBalances({ ...propsFor(index), messaging }),
            { initialProps: { index: 0 } },
        );
        await act(async () => { await Promise.resolve(); });
        for (let index = 1; index <= ESCROW_READ_CACHE_MAX; index += 1) {
            rerender({ index });
            await act(async () => { await Promise.resolve(); });
        }
        const afterUniqueTargets = messaging.getEscrowedTokens.mock.calls.length;

        rerender({ index: 0 });
        await act(async () => { await Promise.resolve(); });

        expect(messaging.getEscrowedTokens).toHaveBeenCalledTimes(afterUniqueTargets + 1);
    });
});

describe('startVisibleInterval', () => {
    it('refreshes on every visible event even without a preceding hidden event', () => {
        const doc = new VisibilityTarget();
        const callback = vi.fn();
        const stop = startVisibleInterval(callback, 1000, { document: doc });

        doc.setVisibility('visible');
        doc.setVisibility('visible');

        expect(callback).toHaveBeenCalledTimes(2);
        stop();
    });

    it('supports a caller-owned resume action', () => {
        const doc = new VisibilityTarget();
        const callback = vi.fn();
        const stop = startVisibleInterval(callback, 1000, {
            document: doc,
            runOnVisible: false,
        });

        doc.setVisibility('hidden');
        doc.setVisibility('visible');
        expect(callback).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(1);
        stop();
    });

    it('drops hidden network calls from three to zero and catches up once', async () => {
        const beforeSdk = { fetchChainTip: vi.fn() };
        const raw = setInterval(() => beforeSdk.fetchChainTip(), 1000);
        await vi.advanceTimersByTimeAsync(3000);
        clearInterval(raw);
        expect(beforeSdk.fetchChainTip).toHaveBeenCalledTimes(3);

        const doc = new VisibilityTarget();
        const afterSdk = { fetchChainTip: vi.fn() };
        const stop = startVisibleInterval(() => afterSdk.fetchChainTip(), 1000, { document: doc });
        doc.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(3000);
        expect(afterSdk.fetchChainTip).not.toHaveBeenCalled();

        doc.setVisibility('visible');
        expect(afterSdk.fetchChainTip).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(afterSdk.fetchChainTip).toHaveBeenCalledTimes(2);
        stop();
    });

    it.each([1, 1000])('makes one request per tick for %i rows', async (rowCount) => {
        const doc = new VisibilityTarget();
        const rows = Array.from({ length: rowCount }, (_, index) => index);
        const request = vi.fn(() => rows.length);
        const stop = startVisibleInterval(request, 1000, { document: doc });

        await vi.advanceTimersByTimeAsync(1000);

        expect(request).toHaveBeenCalledOnce();
        stop();
    });

    it('handles native pause and resume', async () => {
        const doc = new VisibilityTarget();
        const request = vi.fn();
        const stop = startVisibleInterval(request, 1000, { document: doc });

        doc.dispatchEvent(new Event('pause'));
        doc.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(3000);
        expect(request).not.toHaveBeenCalled();

        doc.setVisibility('visible');
        expect(request).not.toHaveBeenCalled();
        doc.dispatchEvent(new Event('resume'));
        expect(request).toHaveBeenCalledOnce();
        stop();
    });
});

describe('startVisiblePoll', () => {
    it('serializes reads, pauses while hidden, and stops on false', async () => {
        const doc = new VisibilityTarget();
        let release;
        const pending = new Promise((resolve) => { release = resolve; });
        const request = vi.fn()
            .mockReturnValueOnce(pending)
            .mockResolvedValueOnce(false);
        const stop = startVisiblePoll(request, 1000, {
            document: doc,
            runImmediately: false,
        });

        await vi.advanceTimersByTimeAsync(1000);
        await vi.advanceTimersByTimeAsync(3000);
        expect(request).toHaveBeenCalledOnce();

        doc.setVisibility('hidden');
        release(true);
        await pending;
        await vi.advanceTimersByTimeAsync(3000);
        expect(request).toHaveBeenCalledOnce();

        doc.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(request).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(3000);
        expect(request).toHaveBeenCalledTimes(2);
        stop();
    });
});
