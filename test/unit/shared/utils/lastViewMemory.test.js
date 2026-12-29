// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeRouteParams } from '../../../../packages/core/src/shared/utils/lastViewMemory.js';

describe('shared/utils/lastViewMemory normalizeRouteParams', () => {
    it.each([
        ['token detail', 'token-detail', {
            chainId: 'bitcoin-mainnet',
            tick: 'XCP',
            divisibility: 8,
            quantity: '100000000',
            balance: '1',
            privateKey: 'not-route-state',
            password: 'not-route-state',
            psbt: 'not-route-state',
            seed: 'not-route-state',
            ignored: 'value',
        }, { chainId: 'bitcoin-mainnet', tick: 'XCP', divisibility: 8 }],
        ['market', 'market', {
            chainId: 'bitcoin-mainnet', tick1: 'XCP', tick2: 'BTC', ignored: true,
        }, { chainId: 'bitcoin-mainnet', tick1: 'XCP', tick2: 'BTC' }],
        ['list detail', 'list-detail', {
            chainId: 'bitcoin-mainnet', actionIndex: '12', origin: 'wallet', ignored: true,
        }, { chainId: 'bitcoin-mainnet', actionIndex: '12', origin: 'wallet' }],
        ['dispenser detail', 'dispenser-detail', {
            chainId: 'bitcoin-mainnet', actionIndex: '34', directoryChainId: 'litecoin-mainnet',
        }, { chainId: 'bitcoin-mainnet', actionIndex: '34', directoryChainId: 'litecoin-mainnet' }],
        ['non-contextual view', 'home', { chainId: 'bitcoin-mainnet' }, null],
        ['array params', 'market', [], null],
        ['missing chain', 'market', { tick1: 'XCP', tick2: 'BTC' }, null],
        ['incomplete market', 'market', { chainId: 'bitcoin-mainnet', tick1: 'XCP' }, null],
        ['oversized tick', 'token-detail', { chainId: 'bitcoin-mainnet', tick: 'x'.repeat(513) }, null],
    ])('normalizes %s params', (_label, view, params, expected) => {
        expect(normalizeRouteParams(view, params)).toEqual(expected);
    });
});

describe('shared/utils/lastViewMemory interrupted transaction note', () => {
    const WALLET = 'wallet-note';
    const MODULE = '../../../../packages/core/src/shared/utils/lastViewMemory.js';

    beforeEach(() => {
        localStorage.clear();
        vi.resetModules();
    });

    // A fresh module stands in for the next page load: storage stays, live submits go.
    const reload = () => {
        vi.resetModules();
        return import(MODULE);
    };

    it('leaves no note when a transaction view was only open', async () => {
        const memory = await import(MODULE);
        memory.writeLastView(WALLET, 'history');
        memory.writeLastView(WALLET, 'send', null, { markInterrupted: true });
        expect(memory.readLastViewRoute(WALLET)).toBeNull();
        const next = await reload();
        expect(next.takeInterruptedView(WALLET)).toBeNull();
        next.writeLastView(WALLET, 'cross-chain-swap', null, { markInterrupted: true });
        expect((await reload()).takeInterruptedView(WALLET)).toBeNull();
    });

    it('notes a submit the page lost mid-flight, once', async () => {
        const memory = await import(MODULE);
        memory.beginTransactionSubmit(WALLET, 'send');
        const next = await reload();
        expect(next.takeInterruptedView(WALLET)).toBe('send');
        expect(next.takeInterruptedView(WALLET)).toBeNull();
    });

    it('clears the note once the submit settles', async () => {
        const memory = await import(MODULE);
        const settle = memory.beginTransactionSubmit(WALLET, 'swap');
        settle();
        settle();
        expect((await reload()).takeInterruptedView(WALLET)).toBeNull();
    });

    it('holds the note while the submit is still live in this page', async () => {
        const memory = await import(MODULE);
        const settle = memory.beginTransactionSubmit(WALLET, 'send');
        expect(memory.takeInterruptedView(WALLET)).toBeNull();
        settle();
        expect((await reload()).takeInterruptedView(WALLET)).toBeNull();
    });

    it('keeps a route saved while the submit was in flight', async () => {
        const memory = await import(MODULE);
        const settle = memory.beginTransactionSubmit(WALLET, 'send');
        memory.writeLastView(WALLET, 'history');
        settle();
        expect(memory.readLastViewRoute(WALLET)).toEqual({ view: 'history', params: null });
    });

    it('drops a note left by an older build for an open view without showing it', async () => {
        localStorage.setItem(`xc:lastView:${WALLET}`, JSON.stringify({ interrupted: 'send' }));
        const memory = await import(MODULE);
        expect(memory.takeInterruptedView(WALLET)).toBeNull();
        expect(localStorage.getItem(`xc:lastView:${WALLET}`)).toBeNull();
    });

    it('forgets the note with the wallet', async () => {
        const memory = await import(MODULE);
        memory.beginTransactionSubmit(WALLET, 'send');
        memory.clearLastView(WALLET);
        expect((await reload()).takeInterruptedView(WALLET)).toBeNull();
    });
});
