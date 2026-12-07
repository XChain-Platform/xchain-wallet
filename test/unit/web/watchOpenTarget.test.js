// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { parseWatchRoute } from '../../../packages/web/src/watchOpenOnPhone.js';
import { watchOpenTarget } from '../../../packages/web/src/watchOpenTarget.js';

const registry = {
    get(chainId) {
        if (chainId === 'bitcoin-mainnet') return { coin: 'btc' };
        if (chainId === 'dogecoin-testnet') return { coin: 'doge' };
        return undefined;
    },
};

describe('watchOpenTarget', () => {
    it.each([
        [
            { kind: 'asset', id: 'bitcoin-mainnet:XCHAIN' },
            { view: 'token-detail', tokenRef: { chainId: 'bitcoin-mainnet', tick: 'XCHAIN', kind: 'token' } },
        ],
        [
            { kind: 'asset', id: 'bitcoin-mainnet:BTC' },
            { view: 'token-detail', tokenRef: { chainId: 'bitcoin-mainnet', tick: 'BTC', kind: 'native' } },
        ],
        [
            { kind: 'asset', id: 'dogecoin-testnet:XCHAIN.SUB' },
            { view: 'token-detail', tokenRef: { chainId: 'dogecoin-testnet', tick: 'XCHAIN.SUB', kind: 'token' } },
        ],
        [
            { kind: 'asset', id: 'bitcoin-mainnet:A:B' },
            { view: 'token-detail', tokenRef: { chainId: 'bitcoin-mainnet', tick: 'A:B', kind: 'token' } },
        ],
        [
            { kind: 'asset', id: 'unknown-mainnet:COIN' },
            { view: 'token-detail', tokenRef: { chainId: 'unknown-mainnet', tick: 'COIN', kind: 'token' } },
        ],
    ])('maps $0.id to a token detail target', (parsed, expected) => {
        expect(watchOpenTarget(parsed, registry)).toEqual(expected);
    });

    it('maps an alert to the alerts page', () => {
        expect(watchOpenTarget(
            { kind: 'alert', id: 'notification:tx-confirmed:send-01' },
            registry,
        )).toEqual({ view: 'alerts' });
    });

    it.each([
        { kind: 'request', id: 'request-01' },
        null,
        42,
        { kind: 'settings', id: 'x' },
        { kind: 'asset', id: 'bitcoin-mainnet' },
        { kind: 'asset', id: ':XCHAIN' },
        { kind: 'asset', id: 'bitcoin-mainnet:' },
    ])('rejects %j', (parsed) => {
        expect(watchOpenTarget(parsed, registry)).toBeNull();
    });

    it('accepts a parsed watch route', () => {
        expect(watchOpenTarget(
            parseWatchRoute('/asset/bitcoin-mainnet:XCHAIN'),
            registry,
        )).toEqual({
            view: 'token-detail',
            tokenRef: { chainId: 'bitcoin-mainnet', tick: 'XCHAIN', kind: 'token' },
        });
    });
});

describe('web shell watch opening', () => {
    const source = readFileSync(resolve(process.cwd(), 'packages/web/src/App.jsx'), 'utf8');

    it('imports the watch listener and target mapper', () => {
        expect(source).toContain(
            "import { listenWatchOpenOnPhone } from './watchOpenOnPhone.js';",
        );
        expect(source).toContain(
            "import { watchOpenTarget } from './watchOpenTarget.js';",
        );
    });

    it('subscribes with cleanup and performs immediate or deferred navigation', () => {
        const effect = source.match(
            /useEffect\(\(\) => \{\s+const onOpen = \(parsed\) => \{[\s\S]*?return listenWatchOpenOnPhone\(globalThis, onOpen\);\s+\}, \[\]\);/,
        )?.[0];

        expect(effect).toBeDefined();
        expect(effect).toContain('const target = watchOpenTarget(parsed, APP_CHAIN_REGISTRY);');
        expect(effect).toContain('if (!target) return;');
        expect(effect).toContain('if (target.tokenRef) setTokenDetailRef(target.tokenRef);');
        expect(effect).toContain(
            'launchRouteState.current.remember(target.view, statusStateRef.current);',
        );
        expect(effect).toContain(
            'if (canApplyNativeIntent(statusStateRef.current, nativeSuspendedRef.current)) {',
        );
        expect(effect).toContain('setGlobalScannerOpen(false);');
        expect(effect).toContain('setUnlockedView(target.view);');
        expect(effect).toContain("} else if (statusStateRef.current === 'unlocked') {");
        expect(effect).toContain(
            "launchRouteState.current.remember(target.view, 'suspended');",
        );
    });
});
