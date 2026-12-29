// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Shell integration: the background message host (G164).
//
// `createBackgroundHost` is the single message-routing surface behind ALL
// THREE shells: the extension service worker (packages/extension/background.js),
// the web in-page host (packages/web/src/hostBridge.js) and the Electron main
// process (packages/desktop/main/messageHost.js). Every privileged operation the
// UI can ask for -- unlock, sign, broadcast, dApp connect -- arrives as a message
// here.
//
// Until this file, it was referenced by 85 smoke files and EXECUTED BY NONE of
// them: every one of those smokes reads its SOURCE TEXT and greps for strings.
// That is how two of them ended up asserting inside a fixed 2400-CHARACTER
// window of the file and "failing" when a comment pushed the code past the
// cutoff, while the invariant they guarded was perfectly intact. Source-scanning
// cannot tell you whether a route dispatches, and it rots on contact with a
// refactor.
//
// So this drives the real host object. It is transport-agnostic by design
// (`handle(message)` in, `{ok}`/`{ok:false,error}` out), which is exactly what
// makes it testable without a browser, a service worker, or Electron.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { PRE_HOST_MESSAGE_TYPES } from '../../../packages/extension/src/background/sessionMeta.js';
import { RELEASE_ENCODER_INPUTS_TYPE } from '../../../packages/extension/src/background/MessageHost.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * The host needs a vault, a chain registry and an SDK registry. Everything else
 * (the persistence adapters) is explicitly opted out: passing `null` selects the
 * in-memory path, which is what we want when asserting routing rather than
 * storage.
 */
function makeHost(overrides = {}) {
    return createBackgroundHost({
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        vault: {
            settings: { get: async () => ({}) },
            wallets: { list: async () => [{ id: 'w1', name: 'Main' }] },
        },
        chainRegistry: { get: () => null, list: () => [] },
        sdkRegistry: { for: () => ({}) },
        ...overrides,
    });
}

// A route disappearing is a feature silently vanishing from every shell at once,
// so the security-relevant ones are named explicitly. These are not a wishlist:
// each is a privileged operation or a trust boundary this codebase has already
// had a real bug in.
const CRITICAL_ROUTES = [
    // Vault lifecycle. (There is no `wallet.unlock`: the session is gated by
    // `wallet.checkPassword` plus the auto-lock timer, per "password only at
    // unlock". `wallet.create` / `wallet.import` are pre-host fresh-install
    // types, not host routes; the in-session add lane is `wallet.add.import`.)
    'wallet.add.import',
    'wallet.checkPassword',
    'session.autolock',
    // Signing paths. `action.coinpay.psbt` is the encode-only watcher route
    // added, when the air-gapped COINPAY build was found bypassing the
    // sign-time obligation check by going through the generic PSBT
    // builder. If it stops being registered, that hole reopens.
    'action.coinpay',
    'action.coinpay.hw',
    'action.coinpay.psbt',
    'psbt.parse',
    // dApp bridge: the per-origin trust boundary hardened.
    'bridge.connect',
    'bridge.getAccounts',
    'bridge.getAddresses',
    'bridge.signAction',
];

describe('background message host (all three shells)', () => {
    it('registers the full route table', () => {
        const host = makeHost();
        // Not pinned to an exact count: routes get added legitimately. The point
        // is that construction actually WIRES the table rather than silently
        // producing an empty host.
        expect(host.types().length).toBeGreaterThan(200);
    });

    it('registers every security-critical route', () => {
        const host = makeHost();
        const registered = new Set(host.types());
        const missing = CRITICAL_ROUTES.filter((route) => !registered.has(route));
        expect(missing, `route(s) no longer registered: ${missing.join(', ')}`).toEqual([]);
    });

    it('rejects an unknown message type instead of hanging or throwing', async () => {
        const host = makeHost();
        // A caller that can silently drop an unroutable message is a UI that
        // spins forever. The host must always answer.
        const res = await host.handle({ type: 'nope.not.a.route' });

        expect(res.ok).toBe(false);
        expect(res.error.name).toBe('UnknownMessageTypeError');
    });

    it('rejects a malformed message instead of throwing', async () => {
        const host = makeHost();

        for (const bad of [null, undefined, 'string', 42, {}, { type: '' }]) {
            const res = await host.handle(bad);
            expect(res.ok, `handle(${JSON.stringify(bad)}) should not succeed`).toBe(false);
            expect(res.error.name).toBe('InvalidMessageError');
        }
    });

    it('serializes a handler failure into an error response, never a rejection', async () => {
        // A throwing handler must not escape as an unhandled rejection: in the
        // extension that is the service worker dying, taking every other pending
        // message with it. The caller gets {ok:false} and the worker lives.
        const host = makeHost({
            vault: {
                settings: { get: async () => ({}) },
                wallets: { list: async () => { throw new Error('vault exploded'); } },
            },
        });

        const res = await host.handle({ type: 'wallet.list' });

        expect(res.ok).toBe(false);
        expect(res.error.message).toMatch(/vault exploded/);
    });

    it('dispatches a route to its handler and returns the result', async () => {
        const host = makeHost();

        const res = await host.handle({ type: 'wallet.list' });

        expect(res.ok).toBe(true);
        expect(Array.isArray(res.result)).toBe(true);
        expect(res.result[0].id).toBe('w1');
    });

    it('does not register retired confirm-session routes', async () => {
        const host = makeHost();

        for (const type of [
            'action.confirmSession.put',
            'action.confirmSession.list',
            'action.confirmSession.clear',
        ]) {
            const response = await host.handle({ type, request: { id: 'confirm-1' } });
            expect(response.ok).toBe(false);
            expect(response.error.name).toBe('UnknownMessageTypeError');
        }
    });

    it('answers the list tick-coin probe from the chain SDK, false when it cannot', async () => {
        // The create-list form offers coin-qualified ticker items only when
        // this route says the chain is past the activation.
        const withProbe = makeHost({
            sdkRegistry: { get: () => ({ isListTickCoinActive: async () => true }) },
        });
        const active = await withProbe.handle({
            type: 'sdk.isListTickCoinActive',
            request: { chainId: 'bitcoin-regtest' },
        });
        expect(active).toEqual({ ok: true, result: true });

        const withoutProbe = makeHost({ sdkRegistry: { get: () => ({}) } });
        const inactive = await withoutProbe.handle({
            type: 'sdk.isListTickCoinActive',
            request: { chainId: 'bitcoin-regtest' },
        });
        expect(inactive).toEqual({ ok: true, result: false });
    });

    it('answers whether a list can drop a member by address id, per chain', async () => {
        const host = makeHost({ sdkRegistry: { get: () => ({}) } });
        const ask = (chainId) => host.handle({ type: 'sdk.isListRemoveByAddressIdActive', request: { chainId } });
        expect(await ask('bitcoin-regtest')).toEqual({ ok: true, result: true });
        expect(await ask('bitcoin-mainnet')).toEqual({ ok: true, result: false });
    });

    it('applies the per-chain gate to actions nested in a composed batch', async () => {
        // The host must hand its chain registry to the batch builder, or the
        // nested gate is skipped and a fee-burning batch reaches signing.
        const builder = {
            add() { return builder; },
            build: async () => ({ actionString: 'BATCH|0|SEND|0|a|1|;COLLECT|0|x' }),
        };
        const host = makeHost({
            chainRegistry: { get: (id) => ({ coin: id.split('-')[0] }), list: () => [] },
            sdkRegistry: { get: () => ({ batch: () => builder }) },
        });
        const request = { chainId: 'litecoin-mainnet', subActions: [{ action: 'SEND', params: {} }] };
        const refused = await host.handle({ type: 'batch.buildCommand', request });
        expect(refused.ok).toBe(false);
        expect(JSON.stringify(refused)).toMatch(/accepted on Bitcoin only/);

        const allowed = await host.handle({
            type: 'batch.buildCommand', request: { ...request, chainId: 'bitcoin-mainnet' },
        });
        expect(allowed.ok).toBe(true);
        expect(allowed.result.subStrings).toHaveLength(2);
    });

    it('refuses to register the same route twice', () => {
        // Two shells (or a merge) quietly clobbering a privileged route with a
        // second handler is a trust-boundary bug, so the host fails loudly.
        const host = makeHost();

        expect(() => host.register('wallet.list', async () => 'shadowed')).toThrow(
            /already registered/i,
        );
    });
});

// Shell files that send literal types, with `preHost` when the transport diverts
// PRE_HOST_MESSAGE_TYPES (extension, desktop) and a `floor` refusing an empty parse.
const CLIENT_MODULES = [
    { file: 'packages/extension/src/popup/messaging.js', preHost: true, floor: 250 },
    { file: 'packages/desktop/renderer/messaging.js', preHost: true, floor: 250 },
    { file: 'packages/web/src/messaging.js', preHost: false, floor: 250 },
    // The betting wrappers each shell's messaging.js re-exports (empty twins
    // in the apple-store build), on the same transport as their shell.
    { file: 'packages/desktop/renderer/bettingMessaging.js', preHost: true, floor: 15 },
    { file: 'packages/web/src/bettingMessaging.js', preHost: false, floor: 15 },
    { file: 'packages/web/src/hostBridge.js', preHost: false, floor: 0 },
    { file: 'packages/web/src/startupMessaging.js', preHost: false, floor: 0 },
    { file: 'packages/extension/src/approval/messaging.js', preHost: true, floor: 5 },
    { file: 'packages/desktop/renderer/fiatRateSource.js', preHost: true, floor: 0 },
    { file: 'packages/desktop/renderer/releaseFeedSource.js', preHost: true, floor: 0 },
];
// Shared core runs under web too, so it is scanned with no pre-host lane.
const SHARED_CORE = 'packages/core/src';
const LITERAL_SEND = /sendMessage\(\s*['"]/;
// Build output, installed deps and native shells hold copies, not senders.
const NOT_SOURCE = new Set(['node_modules', 'dist', 'build', 'www', 'android', 'ios']);

/** Repo-relative source files under `dir` (.js/.mjs/.cjs/.jsx), build output skipped. */
function sourceFiles(dir) {
    const out = [];
    for (const entry of readdirSync(join(REPO_ROOT, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || NOT_SOURCE.has(entry.name)) continue;
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) out.push(...sourceFiles(rel));
        else if (/\.(m?js|cjs|jsx)$/.test(entry.name)) out.push(rel);
    }
    return out;
}

/**
 * Every message type a messaging module sends, read from source because each
 * module binds its shell's transport at import. `computed` lists sends whose
 * type is not a string literal, which this check cannot follow.
 */
function parseSentTypes(src) {
    const literal = [...src.matchAll(/sendMessage\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const computed = [...src.matchAll(/sendMessage\(\s*[^'"\s)]/g)]
        // Declarations and // examples name sendMessage without invoking the transport.
        .filter((m) => {
            const lineStart = src.lastIndexOf('\n', m.index) + 1;
            const before = src.slice(lineStart, m.index);
            return !/\bfunction\s*$/.test(before) && !/^\s*\/\//.test(before);
        })
        .map((m) => m[0]);
    return { literal, computed };
}

function sentTypes(file) {
    return parseSentTypes(readFileSync(join(REPO_ROOT, file), 'utf8'));
}

/** A host as the extension builds it, approval window routes included. */
function makeFullHost() {
    return makeHost({
        approvals: {
            request: async () => ({ approved: true }),
            fetch: () => null,
            resolve: async () => false,
        },
    });
}

describe('client message types against the host route table', () => {
    it('detects a real computed send while ignoring declarations and // comments', () => {
        const { computed } = parseSentTypes([
            'export async function sendMessage(type, request) {}',
            '// `sendMessage(type, request)` documents the transport',
            'sendMessage(type, req);',
        ].join('\n'));

        expect(computed).toEqual(['sendMessage(t']);
    });

    it('claims no type on both the host and the pre-host lane', () => {
        // Both transports divert the pre-host set before the host sees it, so
        // a host handler for one of those types can never run. Give the host
        // lane its own name instead, as wallet.importBackup vs
        // wallet.importBackup.fresh does.
        const registered = new Set(makeFullHost().types());
        const shadowed = [...PRE_HOST_MESSAGE_TYPES].filter((t) => registered.has(t));
        expect(shadowed, `host handlers no shell can reach: ${shadowed.join(', ')}`).toEqual([]);
    });

    it('routes every type a client module sends to a handler', () => {
        // The shell parity smoke compares the shells to EACH OTHER; this binds
        // them to the router, so a host-side rename fails here rather than as
        // UnknownMessageTypeError on every shell at once.
        const registered = new Set(makeFullHost().types());
        expect(registered.size).toBeGreaterThan(200);
        const unrouted = [];
        for (const { file, preHost, floor } of CLIENT_MODULES) {
            const { literal, computed } = sentTypes(file);
            expect(literal.length, `${file} parsed as ${literal.length} sends`).toBeGreaterThan(floor);
            expect(computed, `${file} sends a computed type this check cannot follow`).toEqual([]);
            for (const type of new Set(literal)) {
                // MessageHost.handle answers the encoder-input release itself, ahead of the route table.
                if (type === RELEASE_ENCODER_INPUTS_TYPE) continue;
                if (registered.has(type) || (preHost && PRE_HOST_MESSAGE_TYPES.has(type))) continue;
                unrouted.push(`${file} -> '${type}'`);
            }
        }
        expect(unrouted, `no handler answers: ${unrouted.join(' | ')}`).toEqual([]);
    });

    it('routes every type shared core sends to a handler', () => {
        // Core runs under the web shell, whose transport has no pre-host lane.
        const registered = new Set(makeFullHost().types());
        const unrouted = [];
        let sends = 0;
        for (const file of sourceFiles(SHARED_CORE)) {
            const { literal, computed } = sentTypes(file);
            if (literal.length === 0 && computed.length === 0) continue;
            expect(computed, `${file} sends a computed type this check cannot follow`).toEqual([]);
            sends += literal.length;
            for (const type of new Set(literal)) {
                if (!registered.has(type)) unrouted.push(`${file} -> '${type}'`);
            }
        }
        expect(sends, 'shared core parsed as no literal sends').toBeGreaterThan(0);
        expect(unrouted, `no handler answers: ${unrouted.join(' | ')}`).toEqual([]);
    });

    it('covers every source file that sends a literal message type', () => {
        // A shell file that imports a raw transport and sends a hard-coded type
        // is otherwise invisible to both routing checks above.
        const covered = new Set(CLIENT_MODULES.map((m) => m.file));
        const senders = sourceFiles('packages').filter((file) =>
            LITERAL_SEND.test(readFileSync(join(REPO_ROOT, file), 'utf8')));
        expect(senders.length, 'the scan found no senders at all').toBeGreaterThanOrEqual(covered.size);
        const uncovered = senders.filter((file) => !covered.has(file) && !file.startsWith(`${SHARED_CORE}/`));
        expect(uncovered, `add to CLIENT_MODULES with the right preHost: ${uncovered.join(', ')}`).toEqual([]);
    });
});
