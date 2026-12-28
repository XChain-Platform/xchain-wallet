// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// NotificationService: the `incoming-pending` kind (§5 M3.1), its flag
// (M3.2) and the one-announcement-per-transaction rule (M3.3).
//
// The frames here are shaped the way the explorer actually sends them after
// M1.1/M1.4: a MEMPOOL_ACTION on the RECIPIENT's channel carries
// `destinations[]` with the subscribed literal, and so does the NEW_ACTION
// that confirms it. The retired singular `destination` never appears on a
// live frame any more, which is exactly why the confirmed-side branch had
// never fired before this work.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { NotificationService } from '../../../packages/core/src/notifications/NotificationService.js';
import { getActiveAddresses } from '../../../packages/core/src/notifications/getActiveAddresses.js';
import { PriceAlertWatcher } from '../../../packages/core/src/notifications/PriceAlertWatcher.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

const OURS = 'addrBTC';
const STRANGER = 'addrStranger';
const TX = 'AbCdEf0123456789';
const HOUR = 60 * 60_000;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-15T18:30:00.000Z'));
});

afterEach(() => {
    vi.useRealTimers();
});

function makeSdk() {
    const handlers = {};
    return {
        connectWs: vi.fn(async () => {}),
        disconnectWs: vi.fn(() => {}),
        onAddress: vi.fn((address, cb) => {
            (handlers[address] = handlers[address] || []).push(cb);
            return () => { handlers[address] = (handlers[address] || []).filter((h) => h !== cb); };
        }),
        emit(address, msg) { for (const cb of handlers[address] || []) cb(msg); },
    };
}

function harness({ settings: settingsOverride, now = 1_000_000, addresses, notifyResult } = {}) {
    const settings = {
        notifications: { txConfirmations: true, incomingReceipts: true, messages: true, dispenserFills: true, orderFills: true, priceAlerts: true },
        ...settingsOverride,
    };
    const sdk = makeSdk();
    const notify = vi.fn(async () => notifyResult);
    let clock = now;
    const svc = new NotificationService({
        getActiveAddresses: async () => addresses || [{ address: OURS, chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet' }],
        getSdkForChain: () => sdk,
        getSettings: async () => settings,
        notify,
        now: () => clock,
    });
    return { svc, sdk, notify, settings, advance: (ms) => { clock += ms; } };
}

/** A MEMPOOL_ACTION as the explorer frames it on the recipient's channel. */
function pendingFrame(over = {}) {
    return {
        type: 'MEMPOOL_ACTION',
        timestamp: Date.now(),
        data: { tx_hash: TX, source: STRANGER, action: 'SEND', data: `SEND|0|XCHAIN|5|${OURS}|`, first_seen: 1_700_000_000, destinations: [OURS], ...over },
    };
}

/** The NEW_ACTION that confirms the same transaction, M1.4 shape (no singular `destination`). */
function confirmedFrame(over = {}) {
    return {
        type: 'NEW_ACTION',
        timestamp: Date.now(),
        data: { action_index: 77, tx_hash: TX, source: STRANGER, action: 'SEND', data: `SEND|0|XCHAIN|5|${OURS}|`, destinations: [OURS], ...over },
    };
}

async function started(opts) {
    const h = harness(opts);
    await h.svc.start();
    return h;
}

describe('NotificationService: incoming-pending', () => {
    it('raises exactly one incoming-pending for a mempool payment to a watched address', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        const n = h.notify.mock.calls[0][0];
        expect(n.kind).toBe('incoming-pending');
        expect(n.data).toMatchObject({ address: OURS, type: 'MEMPOOL_ACTION', txHash: TX.toLowerCase() });
        expect(n.title).toBe('5 XCHAIN pending');
        expect(n.body).toBe('Payment to your Bitcoin address is waiting for confirmation.');
        expect(`${n.title} ${n.body}`).not.toMatch(/addrStranger/);
    });

    it('names the amount when the empty memo is left off, as the SDK writes it', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({ data: `SEND|0|XCHAIN|5|${OURS}` }));
        await flush();
        expect(h.notify.mock.calls[0][0].title).toBe('5 XCHAIN pending');
    });

    it('names no amount beside a SEND it cannot read', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({ data: `SEND|0|XCHAIN|5|${OURS}|a|b`, amount: '9', tick: 'OTHER' }));
        await flush();
        expect(h.notify.mock.calls[0][0].title).toBe('Payment pending');
    });

    it('does not raise it for our OWN send, even when our address is among the destinations', async () => {
        const h = await started();
        // A self-send or a change output: the frame reaches us as the SOURCE.
        h.sdk.emit(OURS, pendingFrame({ source: OURS, destinations: [OURS] }));
        await flush();
        expect(h.notify).not.toHaveBeenCalled();
    });

    it('ignores a mempool frame that names neither side as us', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({ destinations: ['addrElse'] }));
        await flush();
        expect(h.notify).not.toHaveBeenCalled();
    });

    it('is silent with the flag off, and ON when the flag is absent from an older settings record', async () => {
        const off = await started({ settings: { notifications: { incomingReceipts: true, incomingPending: false } } });
        off.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(off.notify).not.toHaveBeenCalled();

        const absent = await started();
        expect(absent.settings.notifications.incomingPending).toBeUndefined();
        absent.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(absent.notify).toHaveBeenCalledTimes(1);
    });

    it('never notifies on a catch_up replay, but still only once when the live frame follows', async () => {
        const h = await started();
        h.sdk.emit(OURS, { ...pendingFrame(), catch_up: true });
        await flush();
        expect(h.notify).not.toHaveBeenCalled();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
    });

    it('dedups a repeated mempool frame by tx_hash, not by its broadcast-stamped timestamp', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({}));
        await flush();
        // Same transaction, a later poll's frame with a fresh timestamp and a
        // different letter case on the hash: still the same event.
        h.sdk.emit(OURS, { ...pendingFrame({ tx_hash: TX.toUpperCase() }), timestamp: Date.now() + 5_000 });
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
    });

    it('pairs the amount and asset with the output that pays the watched address', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({
            data: `SEND|2|OTHER|99|addrElse|OURSCOIN|7|${OURS}|`,
        }));
        await flush();
        const copy = `${h.notify.mock.calls[0][0].title} ${h.notify.mock.calls[0][0].body}`;
        expect(copy).toMatch(/7 OURSCOIN/);
        expect(copy).not.toMatch(/99 OTHER/);
    });

    it('quiet hours suppress the pending notice without marking it announced, so the confirmation still speaks', async () => {
        // A fixed 24h window that always contains "now" would be zero-width and
        // never suppress, so build a window around the current local minute.
        const d = new Date();
        const hh = (n) => String(((n % 24) + 24) % 24).padStart(2, '0');
        const quiet = { enabled: true, start: `${hh(d.getHours() - 1)}:00`, end: `${hh(d.getHours() + 2)}:00` };
        const h = await started({ settings: { notifications: { incomingReceipts: true }, quietHours: quiet } });
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(h.notify).not.toHaveBeenCalled();

        h.settings.quietHours.enabled = false;
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        expect(h.notify.mock.calls[0][0].kind).toBe('incoming-receipt');
    });
});

describe('NotificationService: one "received" announcement per transaction', () => {
    it('the confirmation of an already-announced pending payment raises no incoming-receipt', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.advance(5 * 60_000); // well past the 30s replay dedup
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        expect(h.notify.mock.calls[0][0].kind).toBe('incoming-pending');
    });

    it('a late mempool sighting of an already-confirmed payment raises no incoming-pending', async () => {
        const h = await started();
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        h.advance(60_000);
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        expect(h.notify.mock.calls[0][0].kind).toBe('incoming-receipt');
    });

    it('a different transaction to the same address is announced on its own', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.sdk.emit(OURS, pendingFrame({ tx_hash: 'ffff0000' }));
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(2);
    });

    it('deduplicates the same transaction across two watched addresses', async () => {
        const second = 'addrBTC2';
        const h = await started({ addresses: [
            { address: OURS, chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet' },
            { address: second, chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet' },
        ] });
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.advance(60_000);
        h.sdk.emit(second, confirmedFrame({
            data: `SEND|0|XCHAIN|5|${second}|`,
            destinations: [second],
        }));
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
    });

    it('does not mark a permission-refused delivery as announced', async () => {
        const h = await started({ notifyResult: false });
        h.notify.mockResolvedValueOnce(false).mockResolvedValue(true);
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify.mock.calls.map((call) => call[0].kind)).toEqual([
            'incoming-pending',
            'incoming-receipt',
        ]);
    });

    it('forgets an announcement after an hour, so a very late confirmation is not swallowed forever', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.advance(HOUR + 1);
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(2);
    });

    it('a MESSAGE keeps its own confirmed notification: the pending notice does not stand in for the content', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame({ action: 'MESSAGE' }));
        await flush();
        h.advance(60_000);
        h.sdk.emit(OURS, confirmedFrame({ action: 'MESSAGE' }));
        await flush();
        expect(h.notify.mock.calls.map((c) => c[0].kind)).toEqual(['incoming-pending', 'incoming-message']);
    });

    it('stop() forgets announcements along with everything else', async () => {
        const h = await started();
        h.sdk.emit(OURS, pendingFrame());
        await flush();
        h.svc.stop();
        await h.svc.start();
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(2);
    });
});

describe('NotificationService: confirmed-side recipients read destinations[]', () => {
    it('fires incoming-receipt for a NEW_ACTION whose destinations[] names us and which carries no singular destination', async () => {
        const h = await started();
        h.sdk.emit(OURS, confirmedFrame());
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        expect(h.notify.mock.calls[0][0]).toMatchObject({
            kind: 'incoming-receipt',
            title: '5 XCHAIN received',
            body: 'Payment arrived at your Bitcoin address.',
            data: { txHash: TX.toLowerCase() },
        });
    });

    it('still honours the retired singular field from an older explorer', async () => {
        const h = await started();
        h.sdk.emit(OURS, { type: 'NEW_ACTION', data: { action_index: 3, tx_hash: 'aa11', source: STRANGER, destination: OURS } });
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        expect(h.notify.mock.calls[0][0].kind).toBe('incoming-receipt');
    });

    it('a multi-output send that also pays someone else still reaches us', async () => {
        const h = await started();
        h.sdk.emit(OURS, confirmedFrame({ destinations: ['addrElse', OURS, 'addrThird'] }));
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
    });
});

describe('NotificationService: confirmation wording', () => {
    it('names the amount and asset in an outgoing SEND confirmation', async () => {
        const h = await started();
        h.sdk.emit(OURS, {
            type: 'NEW_ACTION',
            data: {
                action_index: 88,
                tx_hash: 'sent123',
                source: OURS,
                action: 'SEND',
                data: 'SEND|0|PEPE|12.5|addrElse|',
            },
        });
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        const notification = h.notify.mock.calls[0][0];
        expect(notification.kind).toBe('tx-confirmed');
        expect(`${notification.title} ${notification.body}`).toMatch(/12\.5 PEPE/);
    });

    it('names the amount in that confirmation when the empty memo is left off', async () => {
        const h = await started();
        h.sdk.emit(OURS, {
            type: 'NEW_ACTION',
            data: { action_index: 88, tx_hash: 'sent124', source: OURS, action: 'SEND', data: 'SEND|0|PEPE|12.5|addrElse' },
        });
        await flush();
        expect(h.notify.mock.calls[0][0].title).toBe('12.5 PEPE confirmed');
    });

    it('announces only once when one transaction confirms multiple action rows', async () => {
        const h = await started();
        const frame = (actionIndex, data) => ({
            type: 'NEW_ACTION',
            data: {
                action_index: actionIndex,
                tx_hash: 'multi-action-tx',
                source: OURS,
                action: 'SEND',
                data,
            },
        });
        h.sdk.emit(OURS, frame(88, 'SEND|0|PEPE|12.5|addrElse|'));
        await flush();
        h.sdk.emit(OURS, frame(89, 'SEND|0|XCHAIN|2|addrThird|'));
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
    });

    it('reserves a transaction before concurrent address frames finish delivery', async () => {
        let releaseDelivery;
        const deliveryPending = new Promise((resolve) => { releaseDelivery = resolve; });
        const addresses = [
            { address: OURS, chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet' },
            { address: 'addrSecond', chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet' },
        ];
        const h = await started({ addresses });
        h.notify.mockImplementation(() => deliveryPending);
        const data = {
            action_index: 91,
            tx_hash: 'shared-payment',
            source: 'sender',
            destinations: [OURS, 'addrSecond'],
        };

        h.sdk.emit(OURS, { type: 'NEW_ACTION', data });
        h.sdk.emit('addrSecond', { type: 'NEW_ACTION', data: { ...data, action_index: 92 } });
        await flush();
        expect(h.notify).toHaveBeenCalledTimes(1);
        releaseDelivery(true);
        await flush();
    });

    it('names the owning wallet in a background payment notification', async () => {
        const addresses = [{
            address: OURS,
            chainId: 'bitcoin-mainnet',
            label: 'Bitcoin',
            network: 'mainnet',
            walletName: 'Savings',
        }];
        const h = await started({ addresses });
        h.sdk.emit(OURS, confirmedFrame());
        await flush();

        expect(h.notify.mock.calls[0][0].body).toContain("Savings wallet's Bitcoin address");
    });
});

describe('getActiveAddresses: demo wallet exclusion', () => {
    it('returns real-wallet addresses and excludes demo-owned addresses', async () => {
        const vault = {
            addresses: { list: async () => [
                { accountId: 'account-real', address: 'real', chain: 'bitcoin', network: 'mainnet' },
                { accountId: 'account-demo', address: 'demo', chain: 'bitcoin', network: 'mainnet' },
            ] },
            accounts: { list: async () => [
                { id: 'account-real', walletId: 'wallet-real' },
                { id: 'account-demo', walletId: 'wallet-demo' },
            ] },
            wallets: { list: async () => [
                { id: 'wallet-real', name: 'Savings', origin: 'created' },
                { id: 'wallet-demo', origin: 'demo' },
            ] },
        };
        const registry = {
            chainIdFor: () => 'bitcoin-mainnet',
            descriptorFor: () => ({ displayName: 'Bitcoin' }),
        };

        await expect(getActiveAddresses(vault, registry)).resolves.toEqual([
            { address: 'real', chainId: 'bitcoin-mainnet', label: 'Bitcoin', network: 'mainnet', walletId: 'wallet-real', walletName: 'Savings' },
        ]);
    });
});

describe('notification active-network scope', () => {
    it('does not fetch or deliver an armed price alert from an inactive network', async () => {
        const getNativePrices = vi.fn(async () => ({
            prices: { 'bitcoin-testnet': { priceFiat: 100_000 } },
        }));
        const notify = vi.fn();
        const watcher = new PriceAlertWatcher({
            getNativePrices,
            listArmedAlerts: async () => [{
                id: 'testnet-alert',
                chainId: 'bitcoin-testnet',
                fiatCurrency: 'usd',
                direction: 'above',
                targetFiat: 90_000,
                status: 'armed',
            }],
            getSettings: async () => ({
                activeNetwork: 'mainnet',
                privacy: { priceDataEnabled: true },
                notifications: { priceAlerts: true },
            }),
            notify,
            markTriggered: vi.fn(),
        });

        await watcher.pollOnce();

        expect(getNativePrices).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });
});
