// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Each chain numbers its own matches, so match 900 on Litecoin and match 900 on
// Bitcoin are two debts. A payment for one must not stop, or stand in for, the other.

import { describe, expect, it, vi } from 'vitest';
import { CoinpayAutopayWatcher } from '../../../packages/core/src/notifications/CoinpayAutopayWatcher.js';

const BTC = 'bitcoin-regtest';
const LTC = 'litecoin-regtest';
const NOW = 1_800_000_000_000;
const coinOf = (chainId) => chainId.split('-')[0];

const consent = (chainId) => ({
    schemaVersion: 1, id: `${chainId}::aa`, walletId: 'w1', chainId, sourceAddress: `payer-${chainId}`,
    txid: 'aa', orderActionIndex: '500', giveCoinAmount: '0.05', getTick: 'PEPE', getAmount: '1000',
    autopay: true, payments: [], createdAt: new Date(0).toISOString(),
});
const signedPayment = (chainId, over = {}) => ({
    id: 'p1', action: 'COINPAY', status: 'failed', txHex: '02ab', chain: coinOf(chainId), network: 'regtest',
    params: { ORDER_MATCH_ACTION_INDEX: '900' }, ...over,
});
const MATCH = {
    action_index: '900', give_action_index: '600', get_action_index: '500',
    give_amount: '0.005', get_amount: '100', settlement_type: 'coinpay', status: 'pending_coinpay',
};

/** One wallet with an armed order and an open match 900 on every chain in `chains`. */
function wallet({ chains = [BTC], pendingTxs = [], status = {}, coinpayAction } = {}) {
    const consents = new Map(chains.map((chainId) => [`${chainId}::aa`, consent(chainId)]));
    const leases = new Map();
    const held = new Map();
    const sdks = new Map([BTC, LTC].map((chainId) => [chainId, {
        getStatus: async () => ({ last_block: { [chainId]: 200 } }),
        explorer: { coin: chainId },
        getCoinpayObligations: async () => ({
            data: [{
                action_index: '900', payer_address: `payer-${chainId}`, payee_address: 'seller', coin_amount: '0.005',
                expiration: Math.floor(NOW / 1000) + 7000, block_index: 100, coinpay_status: status[chainId] ?? 'pending_coinpay',
            }],
        }),
        getOrderMatches: async () => ({ data: [MATCH] }),
        getTransaction: async () => null,
    }]));
    const pay = coinpayAction ?? vi.fn(async ({ onProgress }) => { onProgress?.('broadcast'); return { txid: 'paid' }; });
    const watcher = new CoinpayAutopayWatcher({
        vault: {
            autopayOrders: {
                get: async (id) => consents.get(id) ?? null,
                put: async (r) => { consents.set(r.id, r); },
                list: async () => [...consents.values()],
            },
            autopayLeases: { get: async (id) => leases.get(id) ?? null, put: async (r) => { leases.set(r.id, r); } },
            pendingTxs: { list: async () => pendingTxs },
            addresses: {
                list: async () => chains.map((chainId) => ({
                    id: chainId, chain: coinOf(chainId), network: 'regtest', address: `payer-${chainId}`,
                    publicKey: '02ab', derivationPath: "m/84'/1'/0'/0/0", source: 'hd', accountId: 'acct-w1',
                })),
            },
            accounts: { get: async (id) => ({ id, walletId: 'w1' }) },
            wallets: { get: async (id) => ({ id, importedKeys: [] }) },
        },
        sdkRegistry: { get: (chainId) => sdks.get(chainId) },
        chainRegistry: {
            get: (chainId) => ({ id: chainId, coin: coinOf(chainId), networkKind: 'regtest' }),
            chainIdFor: (coin, network) => [BTC, LTC].find((id) => id === `${coin}-${network}`) ?? null,
        },
        getSigner: () => ({ id: 'signer-1' }),
        getSettings: async () => ({ notifications: { incomingReceipts: true } }),
        reservationLedger: {
            reserve: async (entry) => { held.set(entry.id, entry); },
            release: async (id) => { held.delete(id); },
        },
        notify: async () => {},
        recordAlert: async () => {},
        shellKind: 'web',
        now: () => NOW,
        logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    watcher._coinpayAction = pay;
    return { watcher, held, status, paidOn: () => pay.mock.calls.map(([opts]) => opts.chainId) };
}

describe('a match number used on two chains', () => {
    it('is paid on one chain when a payment was signed for it on the other', async () => {
        const w = wallet({ pendingTxs: [signedPayment(LTC)] });
        await w.watcher.pollOnce();
        expect(w.paidOn()).toEqual([BTC]);
    });

    it('is paid once on each chain by the same watcher', async () => {
        const w = wallet({ chains: [LTC, BTC] });
        await w.watcher.pollOnce();
        await w.watcher.pollOnce();
        expect(w.paidOn()).toEqual([LTC, BTC]);
    });

    it.each([
        ['the same chain', signedPayment(BTC)],
        ['no recorded chain', signedPayment(BTC, { chain: undefined, network: undefined })],
        ['a chain this build does not know', signedPayment(BTC, { chain: 'other' })],
    ])('is not paid again when the signed payment names %s', async (_name, payment) => {
        const w = wallet({ pendingTxs: [payment] });
        await w.watcher.pollOnce();
        expect(w.paidOn()).toEqual([]);
    });

    it('keeps the coin held for one chain when the match on the other settles', async () => {
        const w = wallet({ chains: [LTC, BTC] });
        await w.watcher.pollOnce();
        expect([...w.held.keys()].sort()).toEqual([`autopay:${BTC}:900`, `autopay:${LTC}:900`]);
        w.status[LTC] = 'fulfilled';
        await w.watcher.pollOnce();
        expect([...w.held.keys()]).toEqual([`autopay:${BTC}:900`]);
    });
});
