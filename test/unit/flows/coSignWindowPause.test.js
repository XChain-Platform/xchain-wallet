// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: a rolling limit whose first full window is still filling reaches the
// approval screen and the waiting list as a wait with an end time, never as a
// request that could not be decoded.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewCoSignRequest } from '../../../packages/core/src/flows/previewCoSignRequest.js';
import { updateCoSignerAccount } from '../../../packages/core/src/flows/updateCoSignerAccount.js';
import { createCoSignerAccount } from '../../../packages/core/src/schemas/coSignerAccount.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

const HOUR = 3600 * 1000;
const T0 = 500_000 * HOUR;
const AGENT = '02' + 'a'.repeat(64);
const DAEMON = '02' + 'b'.repeat(64);
const capped = (hours) => ({ allowedActions: ['SEND'], maxPerWindow: { hours, maxActions: 5 } });
const DECODED = { ok: true, action: 'SEND', params: { TICK: 'XCHAIN', AMOUNT: '5' } };
const ALLOWED = { ok: true, violation: null, evaluation: { amount: '5', tick: 'XCHAIN', destinations: [] } };

function registry(verdict = ALLOWED) {
    const evaluatePolicy = vi.fn(() => verdict);
    const wallet = { decomposePsbt: () => ({ inputs: [{ value: 10000 }], outputs: [{ value: 9000 }] }) };
    return { get: () => ({ wallet, coSigner: { decodeActionFromPsbt: () => DECODED, evaluatePolicy } }), evaluatePolicy };
}

describe('co-sign requests while the first full window fills', () => {
    let vault;
    let account;
    beforeEach(async () => {
        vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(4) });
        await vault.open();
        account = createCoSignerAccount({
            walletId: 'wallet-1', chainId: 'bitcoin-regtest', name: 'Agent', aggregateAddress: 'bcrt1pagg',
            agentPubkey: AGENT, daemonPubkey: DAEMON, daemonDerivationPath: "m/86'/0'/0'/0/0",
            publicKeyOrder: [AGENT, DAEMON], policy: { allowedActions: ['SEND'] },
        });
        await vault.coSignerAccounts.put(account);
    });
    afterEach(() => vi.useRealTimers());

    const setPolicy = (policy, at) => updateCoSignerAccount({ vault, id: account.id, patch: { policy }, now: () => at });
    const preview = (at, sdkRegistry = registry()) => previewCoSignRequest({
        vault, sdkRegistry, accountId: account.id, request: { psbt: 'aabb' }, now: at,
    });

    it('shows the decoded request with the time approvals start again', async () => {
        await setPolicy(capped(24), T0);
        expect(await preview(T0 + HOUR)).toMatchObject({
            decodeOk: true, decodeReason: null, action: 'SEND', amount: '5', tick: 'XCHAIN',
            policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: T0 + 24 * HOUR,
        });
    });

    it('stays paused one millisecond before the window is full and allows at the exact moment', async () => {
        await setPolicy(capped(24), T0);
        expect((await preview(T0 + 24 * HOUR - 1)).policyReason).toBe('WINDOW_HISTORY_PENDING');
        expect(await preview(T0 + 24 * HOUR)).toMatchObject({ policyOk: true, policyReason: null, windowReadyAt: null });
    });

    it('stays paused, with the later end time, after the clock moves backwards', async () => {
        await setPolicy(capped(24), T0);
        expect(await preview(T0 - 10 * HOUR)).toMatchObject({
            policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: T0 + 24 * HOUR,
        });
    });

    it('pauses a widened window for one full longer window from the edit', async () => {
        await setPolicy(capped(24), T0);
        await setPolicy(capped(48), T0 + 30 * HOUR);
        expect(await preview(T0 + 30 * HOUR)).toMatchObject({
            policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: T0 + 78 * HOUR,
        });
        expect((await preview(T0 + 78 * HOUR - 1)).policyOk).toBe(false);
        expect((await preview(T0 + 78 * HOUR)).policyOk).toBe(true);
    });

    it('pauses a widened window on an account that has approved nothing yet', async () => {
        await vault.coSignerAccounts.put({ ...account, policy: { ...account.policy, ...capped(24) }, window: null });
        await setPolicy(capped(48), T0);
        expect(await preview(T0)).toMatchObject({
            policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: T0 + 48 * HOUR,
        });
    });

    it('names a rule the request breaks instead of promising a later approval', async () => {
        await setPolicy(capped(24), T0);
        const denied = registry({ ok: false, violation: { code: 'POLICY_ACTION_DENIED' }, evaluation: {} });
        expect(await preview(T0, denied)).toMatchObject({
            policyOk: false, policyReason: 'POLICY_ACTION_DENIED', windowReadyAt: null,
        });
        expect(denied.evaluatePolicy.mock.calls[0][2]).toEqual({ count: 0, perTick: {} });
    });

    it('still reports an unreadable window as a fault', async () => {
        await setPolicy(capped(24), T0);
        const stored = await vault.coSignerAccounts.get(account.id);
        const get = vault.coSignerAccounts.get.bind(vault.coSignerAccounts);
        vi.spyOn(vault.coSignerAccounts, 'get').mockImplementation(async (id) => (
            { ...(await get(id)), window: { ...stored.window, coverageStart: null } }));
        await expect(preview(T0 + 48 * HOUR)).rejects.toMatchObject({ code: 'WINDOW_STATE_CORRUPT' });
    });

    it.each([
        ['an unsupported version', { version: 2, entries: [] }],
        ['a negative amount', { version: 1, entries: [{ t: T0 - HOUR, amount: '-5' }] }],
        ['a bad last-seen time', { version: 1, entries: [], lastSeen: 'x' }],
    ])('reports a record with %s as a fault while the window is still filling', async (_label, window) => {
        await vault.coSignerAccounts.put({ ...account, window });
        await setPolicy(capped(24), T0);
        await expect(preview(T0 + HOUR)).rejects.toMatchObject({ code: 'WINDOW_STATE_CORRUPT' });
    });

    async function listPending() {
        const host = createBackgroundHost({
            vault,
            chainRegistry: { has: () => true, get: () => null, supportedChains: () => [] },
            sdkRegistry: registry(),
            signerPool: { get: () => null, has: () => false },
            approvals: {
                listPending: () => [{
                    id: 'req-1', kind: 'coSign',
                    payload: { origin: 'https://agent.example', payload: { accountId: account.id, psbtHex: 'aabb' } },
                }],
            },
            broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
        });
        const response = await host.handle({ type: 'coSign.pending', request: { accountId: account.id } });
        expect(response.ok).toBe(true);
        return response.result;
    }

    it('lists a waiting request as paused, not as a decoding failure', async () => {
        const start = Date.now();
        await setPolicy(capped(24), start);
        const [entry] = await listPending();
        expect(entry).toMatchObject({
            id: 'req-1', decodeOk: true, decodeReason: null, action: 'SEND',
            policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: start + 24 * HOUR,
        });
    });

    it('lists an unreadable window under its own reason, not as a decoding failure', async () => {
        await setPolicy(capped(24), Date.now());
        const get = vault.coSignerAccounts.get.bind(vault.coSignerAccounts);
        vi.spyOn(vault.coSignerAccounts, 'get').mockImplementation(async (id) => (
            { ...(await get(id)), window: { version: 1, entries: [], coverageStart: null } }));
        const [entry] = await listPending();
        expect(entry).toMatchObject({ decodeReason: null, policyOk: false, policyReason: 'WINDOW_STATE_CORRUPT' });
    });
});
