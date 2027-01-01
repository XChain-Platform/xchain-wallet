// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The web, extension, desktop and mobile shells all send alertInbox.markRead to
// this one host. A notification the wallet works out itself is not stored until
// it is read, so the host has to hand the inbox the item, not only its id.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { ALERT_INBOX_STORAGE_KEY, createAlertInbox } from '../../../packages/core/src/shared/alertInbox.js';
import { buildWalletAlerts } from '../../../packages/core/src/shared/walletAlerts.js';

const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages');

const store = vi.hoisted(() => {
    const values = new Map();
    const storage = {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => { values.set(key, String(value)); },
        removeItem: (key) => { values.delete(key); },
    };
    globalThis.localStorage = storage;
    return { values, storage };
});

function makeHost() {
    return createBackgroundHost({
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        vault: { settings: { get: async () => ({}) }, wallets: { list: async () => [] } },
        chainRegistry: { get: () => null, list: () => [] },
        sdkRegistry: { for: () => ({}) },
    });
}

const offer = () => {
    const [{ action: _action, ...alert }] = buildWalletAlerts(
        { activeWallet: { id: 'wallet-1', format: 'counterwallet-legacy' }, at: 100 },
        { onMigrateToBip39: () => {} },
    );
    return alert;
};

describe('alertInbox.markRead on the background host', () => {
    beforeEach(() => { store.values.set(ALERT_INBOX_STORAGE_KEY, '[]'); });

    it('stores the read state of the older recovery phrase notification, also after a reload', async () => {
        const host = makeHost();
        const alert = offer();
        expect(alert.id).toBe('legacy-format');

        const response = await host.handle({
            type: 'alertInbox.markRead',
            request: { id: alert.id, walletId: 'wallet-1', alert: { ...alert, read: true } },
        });
        expect(response.ok, JSON.stringify(response.error || {})).toBe(true);

        const listed = await host.handle({ type: 'alertInbox.list', request: {} });
        expect(listed.result).toEqual([expect.objectContaining({ id: 'legacy-format', read: true })]);
        // A fresh inbox over the same storage is what a reload builds.
        expect(await createAlertInbox(store.storage).list()).toEqual([
            expect.objectContaining({ id: 'legacy-format', read: true }),
        ]);
    });

    it('still marks a stored row read by its id alone', async () => {
        await createAlertInbox(store.storage).record({ id: 'price-1', type: 'price', title: 'Price alert', message: 'm', at: 1 });
        await makeHost().handle({ type: 'alertInbox.markRead', request: { id: 'price-1' } });
        expect(await createAlertInbox(store.storage).list()).toEqual([expect.objectContaining({ id: 'price-1', read: true })]);
    });

    it('is sent the whole request by every shell client', () => {
        for (const file of ['web/src/messaging.js', 'extension/src/popup/messaging.js', 'desktop/renderer/messaging.js']) {
            const source = readFileSync(join(PACKAGES, file), 'utf8');
            expect(source, file).toContain("markAlertRead(req) { return /** @type {any} */ (sendMessage('alertInbox.markRead', req)); }");
        }
    });
});
