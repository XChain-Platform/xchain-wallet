// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createSignThrottle } from '../../../../packages/core/src/flows/signThrottle.js';
import { validateConnectedSite } from '../../../../packages/core/src/schemas/connectedSite.js';
import { MessageHost } from '../../../../packages/extension/src/background/MessageHost.js';
import { registerBridgeHandlers } from '../../../../packages/extension/src/bridge/handlers.js';

const ORIGIN = 'https://dapp.example';
const OTHER_ORIGIN = 'https://other.example';
const CHAIN = 'bitcoin-regtest';

function fakeVault() {
    const sites = new Map();
    return {
        _sites: sites,
        settings: { get: async () => ({ developerMode: false, blockedOrigins: [], fees: {} }) },
        accounts: { list: async () => [{ id: 'acct-1', name: 'Account 1' }] },
        connectedSites: {
            findBy: async (field, value) => [...sites.values()].filter((site) => site[field] === value),
            put: async (site) => {
                const validation = validateConnectedSite(site);
                if (!validation.ok) throw new TypeError(validation.errors.join('; '));
                sites.set(site.id, site);
                return site;
            },
            update: async (id, decide) => {
                const next = decide(sites.get(id) ?? null);
                if (next == null) return false;
                sites.set(next.id, next);
                return true;
            },
            delete: async (id) => { sites.delete(id); },
        },
    };
}

function harness({ decision, connectPromptThrottle } = {}) {
    const calls = [];
    const vault = fakeVault();
    const chainRegistry = {
        get: (id) => (id === CHAIN ? { id: CHAIN, networkKind: 'regtest' } : null),
        supportedChains: () => [{ id: CHAIN, networkKind: 'regtest' }],
    };
    const host = new MessageHost({ vault, chainRegistry, sdkRegistry: {} });
    registerBridgeHandlers(host, {
        connectPromptThrottle,
        approvals: {
            connect: async (request) => {
                calls.push(request);
                return decision ?? {
                    approved: true,
                    chains: [CHAIN],
                    accounts: ['acct-1'],
                };
            },
        },
    });
    const connect = (origin = ORIGIN, request = {}) => host.handle({
        type: 'bridge.connect',
        request: { origin, appName: 'dApp', ...request },
    });
    return { calls, connect, vault };
}

describe('bridge.connect input guards', () => {
    it('normalizes invalid app identities before prompting and storing', async () => {
        for (const appName of ['', '   ', '\u200B', 123, {}, null]) {
            const { calls, connect, vault } = harness();
            const response = await connect(ORIGIN, { appName, appIcon: 42 });
            expect(response.ok, JSON.stringify(appName)).toBe(true);
            expect(calls[0].appName).toBe(ORIGIN);
            expect(calls[0].appIcon).toBe('');
            const [stored] = [...vault._sites.values()];
            expect(stored.appName).toBe(ORIGIN);
            expect(stored.appIcon).toBe('');
        }
    });

    it('shows and stores the same trimmed, capped app name', async () => {
        const { calls, connect, vault } = harness();
        expect((await connect(ORIGIN, { appName: `  ${'a'.repeat(500)}  ` })).ok).toBe(true);
        const [stored] = [...vault._sites.values()];
        expect(calls[0].appName).toHaveLength(120);
        expect(stored.appName).toBe(calls[0].appName);
        expect(stored.appName.endsWith('…')).toBe(true);
    });

    it('caps a long origin used as the fallback app name', async () => {
        const longOrigin = `https://${'a'.repeat(60)}.${'b'.repeat(60)}.example`;
        for (const appName of [undefined, '', '\u200B', 123]) {
            const { calls, connect, vault } = harness();
            expect((await connect(longOrigin, { appName })).ok).toBe(true);
            const [stored] = [...vault._sites.values()];
            expect(calls[0].appName, String(appName)).toHaveLength(120);
            expect(stored.appName).toBe(calls[0].appName);
            expect(stored.appName.endsWith('…')).toBe(true);
        }
    });

    it('limits prompt openings per origin and recovers after the window', async () => {
        let clock = 1_000_000;
        const throttle = createSignThrottle({ burst: 3, windowMs: 60_000, now: () => clock });
        const { calls, connect } = harness({
            decision: { approved: false },
            connectPromptThrottle: throttle,
        });
        for (let i = 0; i < 3; i += 1) expect((await connect()).error.code).toBe('USER_REJECTED');
        const blocked = await connect();
        expect(blocked.error.code).toBe('THROTTLED');
        expect(blocked.error.retryAfterMs).toBeGreaterThan(0);
        expect(calls).toHaveLength(3);
        expect((await connect(OTHER_ORIGIN)).error.code).toBe('USER_REJECTED');
        clock += 60_001;
        expect((await connect()).error.code).toBe('USER_REJECTED');
        expect(calls).toHaveLength(5);
    });

    it('does not spend prompt allowance when an existing grant reconnects', async () => {
        const throttle = createSignThrottle({ burst: 1, windowMs: 60_000 });
        const { calls, connect } = harness({ connectPromptThrottle: throttle });
        expect((await connect()).ok).toBe(true);
        for (let i = 0; i < 10; i += 1) expect((await connect()).ok).toBe(true);
        expect(calls).toHaveLength(1);
    });
});
