// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { createHook } from 'node:async_hooks';
import { Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
    getTokenFiatRate,
    refreshTokenFiatRate,
} from '../../packages/core/src/flows/priceLookup.js';
import {
    GUARD_ENV,
    installNetworkGuard,
    REFUSAL_CODE,
} from '../../packages/desktop/main/networkGuard.js';
import {
    createRecordedExplorerPriceFetch,
    RECORDED_PRICE_READ_TIME,
} from './fixtures/explorerPriceReads.js';
import { UnitTestNetworkBlocked } from './setup.js';

const installedGuards = [];

afterEach(() => {
    for (const guard of installedGuards.splice(0)) guard.uninstall();
    _resetPriceLookupForTests();
    vi.restoreAllMocks();
});

describe('unit test network guard', () => {
    it('blocks the live Explorer before a socket connection starts', async () => {
        let socketConnects = 0;
        const hook = createHook({
            init(_id, type) {
                if (type === 'TCPCONNECTWRAP') socketConnects += 1;
            },
        });
        hook.enable();
        try {
            const blocked = globalThis.fetch(
                'https://explorer.xchain.io/BTC/api/market/XCHAIN/BTC',
            );
            await expect(blocked).rejects.toBeInstanceOf(UnitTestNetworkBlocked);
            await expect(blocked).rejects.toMatchObject({
                name: 'UnitTestNetworkBlocked',
                code: 'ERR_UNIT_TEST_NETWORK_BLOCKED',
                hostname: 'explorer.xchain.io',
            });
            expect(socketConnects).toBe(0);
        } finally {
            hook.disable();
        }
    });

    it('uses recorded snapshot and market responses for price reads', async () => {
        const recorded = createRecordedExplorerPriceFetch();
        configureFiatRateSource({
            now: () => RECORDED_PRICE_READ_TIME,
            fetch: recorded.fetch,
            explorerUrlByCoin: { bitcoin: 'https://explorer.fixture' },
        });

        await expect(refreshTokenFiatRate({
            chainCoin: 'bitcoin',
            tick: 'XCHAIN',
            nativeTicker: 'BTC',
            allowCoingeckoFallback: false,
        })).resolves.toEqual({ updated: true });
        expect(getTokenFiatRate({ chainCoin: 'bitcoin', tick: 'XCHAIN' })).toMatchObject({
            rate: 0.09,
            source: 'market',
            change24hPct: 2.5,
        });
        expect(recorded.calls).toEqual([
            'https://explorer.fixture/BTC/api/price_snapshots/FINALIZED/status?limit=100',
            'https://explorer.fixture/BTC/api/price_snapshots/FINALIZED/status?limit=100',
            'https://explorer.fixture/BTC/api/market/XCHAIN/BTC',
        ]);
    });

    it('delegates to an installed desktop guard on every fetch call', async () => {
        const app = { on: vi.fn() };
        const guard = installNetworkGuard({
            app,
            Socket,
            env: { [GUARD_ENV]: '1' },
            argv: [],
            log: () => {},
        });
        installedGuards.push(guard);

        const error = await globalThis.fetch(
            'https://explorer.xchain.io/BTC/api/market/XCHAIN/BTC',
        ).then(() => null, (reason) => reason);

        expect(error).not.toBeInstanceOf(UnitTestNetworkBlocked);
        expect(error?.cause?.code).toBe(REFUSAL_CODE);
        expect(guard.refusals).toContainEqual({
            kind: 'node',
            target: 'explorer.xchain.io:443',
        });
    });
});
