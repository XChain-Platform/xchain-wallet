// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for the PC-15 wallet-wide COINPAY scan (the pure half of
// useCoinpayObligations). Covers the payer-side filter, envelope
// tolerance, per-address failure isolation, and deadline sort: the
// nav badge count and the queue rows both come straight from this.

import { describe, it, expect } from 'vitest';
import { scanCoinpayObligations } from '../../../packages/core/src/shared/hooks/useCoinpayObligations.js';

const A1 = 'bc1qpayeraaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const A2 = 'ltc1qpayerbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function messagingWith({ byChain, obligations }) {
    return {
        getAddressesByChain: async () => byChain,
        getCoinpayObligationsForAddress: async ({ chainId, address }) => {
            const key = `${chainId}:${address}`;
            const entry = obligations[key];
            if (entry instanceof Error) throw entry;
            return entry ?? [];
        },
    };
}

function row(overrides = {}) {
    return {
        action_index: '900001',
        coinpay_status: 'pending_coinpay',
        payer_address: A1,
        payee_address: 'bc1qseller',
        coin_amount: '150000000',
        expiration: 1753387200,
        ...overrides,
    };
}

describe('hooks/scanCoinpayObligations', () => {
    it('returns pending obligations where the scanned address is the payer', async () => {
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }] },
            obligations: { [`btc-regtest:${A1}`]: [row()] },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.incomplete).toBe(false);
        expect(out.obligations).toHaveLength(1);
        expect(out.obligations[0]).toMatchObject({
            chainId: 'btc-regtest',
            address: A1,
            orderMatchActionIndex: '900001',
            payeeAddress: 'bc1qseller',
            coinAmount: '150000000',
            expiration: 1753387200,
        });
    });

    it('drops rows where the address is only the payee, and non-pending rows', async () => {
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }] },
            obligations: {
                [`btc-regtest:${A1}`]: [
                    row({ payer_address: 'bc1qsomeoneelse', payee_address: A1 }),
                    row({ action_index: '900002', coinpay_status: 'fulfilled' }),
                    row({ action_index: '900003', coinpay_status: 'expired' }),
                ],
            },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.obligations).toHaveLength(0);
    });

    it('marks only an owed payment whose watcher recorded a signing refusal', async () => {
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }] },
            obligations: {
                [`btc-regtest:${A1}`]: [
                    row({ action_index: '900001' }),
                    row({ action_index: '900002' }),
                    row({ action_index: '900003', coinpay_status: 'fulfilled' }),
                ],
            },
        });
        messaging.listAlertInbox = async () => [{
            id: 'payment-due:btc-regtest:900002',
            attention: 'autopay-cannot-sign',
        }, {
            id: 'payment-due:btc-regtest:900003',
            attention: 'autopay-cannot-sign',
        }];

        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.obligations).toEqual([
            expect.objectContaining({ orderMatchActionIndex: '900001' }),
            expect.objectContaining({ orderMatchActionIndex: '900002', attention: 'autopay-cannot-sign' }),
        ]);
        expect(out.obligations[0]).not.toHaveProperty('attention');
    });

    it('tolerates enveloped responses and isolates per-address failures', async () => {
        const messaging = messagingWith({
            byChain: {
                'btc-regtest': [{ address: A1 }],
                'ltc-regtest': [{ address: A2 }],
            },
            obligations: {
                // BTC lookup dies; the LTC obligation must still land.
                [`btc-regtest:${A1}`]: new Error('explorer down'),
                [`ltc-regtest:${A2}`]: {
                    coinpay_obligations: [row({ payer_address: A2, chainId: undefined })],
                },
            },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.obligations).toHaveLength(1);
        expect(out.obligations[0].chainId).toBe('ltc-regtest');
    });

    it('rejects when every address lookup fails instead of reporting an empty queue', async () => {
        const messaging = messagingWith({
            byChain: {
                'btc-regtest': [{ address: A1 }],
                'ltc-regtest': [{ address: A2 }],
            },
            obligations: {
                [`btc-regtest:${A1}`]: new Error('explorer down'),
                [`ltc-regtest:${A2}`]: new Error('explorer down'),
            },
        });

        await expect(scanCoinpayObligations({ messaging, walletId: 'w1' }))
            .rejects.toThrow('explorer down');
    });

    it('sorts by soonest deadline first, sinking rows with no usable expiration', async () => {
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }] },
            obligations: {
                [`btc-regtest:${A1}`]: [
                    row({ action_index: '1', expiration: 2000 }),
                    row({ action_index: '2', expiration: null }),
                    row({ action_index: '3', expiration: 1000 }),
                ],
            },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.obligations.map((o) => o.orderMatchActionIndex)).toEqual(['3', '1', '2']);
    });

    it('lists a match once when the explorer returns it twice', async () => {
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }] },
            obligations: {
                [`btc-regtest:${A1}`]: [
                    row({ action_index: '7' }),
                    row({ action_index: '7' }),
                    row({ action_index: '8' }),
                ],
            },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.obligations.map((o) => o.orderMatchActionIndex)).toEqual(['7', '8']);
    });

    it('returns [] when the messaging layer lacks the obligation methods', async () => {
        const out = await scanCoinpayObligations({ messaging: {}, walletId: 'w1' });
        expect(out).toEqual({ obligations: [], incomplete: false });
    });

    it('keeps rows from a capped read and marks the result incomplete', async () => {
        const messaging = messagingWith({
            byChain: {
                'btc-regtest': [{ address: A1 }],
                'ltc-regtest': [{ address: A2 }],
            },
            obligations: {
                [`btc-regtest:${A1}`]: { data: [row()], total: 500, truncated: true },
                [`ltc-regtest:${A2}`]: { data: [row({ action_index: '2', payer_address: A2 })], total: 1 },
            },
        });

        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.incomplete).toBe(true);
        expect(out.obligations.map((o) => o.orderMatchActionIndex)).toEqual(['900001', '2']);
    });

    it('says what became of each payment, by match, for every address read whole', async () => {
        const mine = { payer_address: 'bc1qbuyer', payee_address: A1 };
        const messaging = messagingWith({
            byChain: { 'btc-regtest': [{ address: A1 }], 'ltc-regtest': [{ address: A2 }] },
            obligations: {
                [`btc-regtest:${A1}`]: [
                    row({ action_index: '1', coinpay_status: 'expired', ...mine }),
                    row({ action_index: '2', coinpay_status: 'pending_coinpay', ...mine }),
                    row({ action_index: '3', coinpay_status: 'fulfilled', ...mine }),
                    row({ action_index: '4', coinpay_status: 'expired' }),
                    row({ action_index: '5' }),
                ],
                [`ltc-regtest:${A2}`]: {
                    data: [row({ action_index: '6', coinpay_status: 'expired', payer_address: 'x', payee_address: A2 })],
                    truncated: true,
                },
            },
        });
        const out = await scanCoinpayObligations({ messaging, walletId: 'w1' });
        expect(out.payments).toEqual({ [`btc-regtest:${A1}`]: { payee: { 1: 'missed', 2: 'owed', 3: 'paid' }, payer: { 4: 'missed', 5: 'owed' } } });
        expect(out.obligations.map((o) => o.orderMatchActionIndex)).toEqual(['5']);
    });
});
