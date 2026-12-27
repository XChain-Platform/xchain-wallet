// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The Send review copy for a destination that runs open dispensers: the
// arithmetic (whole fills, capped at the escrow left) and the refusal
// warnings, without mounting Send.

import { describe, it, expect, vi } from 'vitest';
import {
    dispenserDestinationNotice,
    dispenserNoticeSignature,
    readDispenserDestination,
} from '../../../packages/core/src/shared/hooks/useDispenserDestination.js';

const PAY_TO = 'bc1qpaytopaytopaytopaytopaytopaytopaytopa';
const PAYER = 'bc1qpayerpayerpayerpayerpayerpayerpayerpa';

function entry(row = {}, extra = {}) {
    return {
        row: {
            action_index: '9001', address: PAY_TO, give_tick: 'DOGI', give_amount: '5',
            get_coin: 'BTC', get_amount: '0.01', current_status: 'open', escrow_remaining: '500',
            ...row,
        },
        allowMembers: null,
        blockMembers: null,
        oracle: null,
        ...extra,
    };
}

describe('dispenserDestinationNotice', () => {
    it('is null when the destination runs no open dispenser', () => {
        expect(dispenserDestinationNotice({ dispensers: [], payer: PAYER, amount: '1' })).toBeNull();
    });

    it('reads past 200 rows and suppresses terminal conclusions at the 1,000-row cap', async () => {
        const closedRow = (actionIndex) => ({
            ...entry({ action_index: String(actionIndex), current_status: 'cancelled' }).row,
        });
        const getDispensersForAddress = vi.fn(async ({ opts }) => {
            const page = opts?.page || 1;
            const start = (page - 1) * 100;
            const data = Array.from({ length: page === 3 ? 50 : 100 }, (_, i) => closedRow(start + i + 1));
            if (page === 3) data[49] = entry({ action_index: '250' }).row;
            return { data, total: 250 };
        });
        const rows = await readDispenserDestination({
            messaging: {
                getDispensersForAddress,
                getDispenserByActionIndex: vi.fn().mockResolvedValue(entry({ action_index: '250' }).row),
            }, chainId: 'btc', dest: PAY_TO,
            sentTick: 'BTC', isNativePayment: true,
        });
        expect(getDispensersForAddress).toHaveBeenCalledTimes(3);
        expect(dispenserDestinationNotice({
            dispensers: rows, payer: PAYER, amount: '0.01',
        })?.summary).toMatch(/This pays dispenser #250/);

        const cappedRead = vi.fn(async ({ opts }) => {
            const page = opts?.page || 1;
            return {
                data: Array.from({ length: 100 }, (_, i) => closedRow((page - 1) * 100 + i + 1)),
                total: 1001,
            };
        });
        const capped = await readDispenserDestination({
            messaging: { getDispensersForAddress: cappedRead }, chainId: 'btc', dest: PAY_TO,
            sentTick: 'BTC', isNativePayment: true,
        });
        expect(cappedRead).toHaveBeenCalledTimes(10);
        expect(capped.readComplete).toBe(false);
        expect(dispenserDestinationNotice({
            dispensers: capped, payer: PAYER, amount: '0.01',
        })).toBeNull();
    });

    it('keeps a known open warning when unread rows make the address snapshot partial', async () => {
        const open = entry({
            action_index: '9999', state: { status: 'open', allow_list: '77' },
        }).row;
        const closed = Array.from({ length: 1100 }, (_, index) => ({
            ...entry({
                action_index: String(5000 - index), current_status: 'cancelled',
            }).row,
        }));
        const all = [open, ...closed];
        const rows = await readDispenserDestination({
            messaging: {
                getDispensersForAddress: vi.fn(async ({ opts }) => {
                    const page = opts?.page || 1;
                    return {
                        data: all.slice((page - 1) * 100, page * 100),
                        total: all.length,
                    };
                }),
                getDispenserByActionIndex: vi.fn().mockResolvedValue(open),
                getListByActionIndex: vi.fn().mockResolvedValue({
                    list: [{ address: PAY_TO }],
                }),
            },
            chainId: 'btc', dest: PAY_TO, sentTick: 'BTC', isNativePayment: true,
        });

        const notice = dispenserDestinationNotice({
            dispensers: rows, payer: PAYER, amount: '0.01',
        });
        expect(rows.readComplete).toBe(false);
        expect(notice?.summary).toMatch(/This pays dispenser #9999/);
        expect(notice?.warnings).toEqual([
            expect.stringMatching(/isn't allowed to buy/),
        ]);
    });

    it('names at most three changed dispensers and summarizes the rest', () => {
        const changed = Array.from({ length: 5 }, (_, index) => entry({
            action_index: String(9100 + index),
            current_status: 'cancelled',
        }, { terminal: 'closed', partialTerminal: true }));
        const notice = dispenserDestinationNotice({
            dispensers: changed, payer: PAYER, amount: '0.01',
        });

        expect(notice.summary).toContain('#9100');
        expect(notice.summary).toContain('#9101');
        expect(notice.summary).toContain('#9102');
        expect(notice.summary).not.toContain('#9103');
        expect(notice.summary).toContain('and 2 more');
    });

    it('keeps changed-name output bounded in 300 seeded mixes', () => {
        let seed = 0x1226;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x100000000;
        };
        for (let mix = 0; mix < 300; mix += 1) {
            const count = Math.floor(random() * 30);
            const changed = Array.from({ length: count }, (_, index) => entry({
                action_index: String(10000 + mix * 40 + index),
                current_status: random() < 0.5 ? 'cancelled' : 'empty',
                escrow_remaining: '0',
            }, {
                terminal: random() < 0.5 ? 'closed' : 'empty',
                partialTerminal: true,
            }));
            const notice = dispenserDestinationNotice({
                dispensers: changed, payer: PAYER, amount: '0.01',
            });
            const text = [notice?.summary, ...(notice?.warnings || [])].join(' ');
            const names = text.match(/#\d+/g) || [];
            expect(new Set(names).size).toBeLessThanOrEqual(3);
            expect(names).toHaveLength(new Set(names).size);
            if (count > 3) expect(text).toContain(`and ${count - 3} more`);
        }
    });

    it('uses a known row when its list details are unreadable', async () => {
        const listed = entry({ state: { status: 'open', allow_list: '77' } }).row;
        const rows = await readDispenserDestination({
            messaging: {
                getDispensersForAddress: vi.fn().mockResolvedValue({ data: [listed], total: 1 }),
                getDispenserByActionIndex: vi.fn().mockResolvedValue(listed),
                getListByActionIndex: vi.fn().mockRejectedValue(new Error('unreadable')),
            },
            chainId: 'btc', dest: PAY_TO, sentTick: 'BTC', isNativePayment: true,
        });

        expect(rows.readComplete).toBe(false);
        expect(dispenserDestinationNotice({
            dispensers: rows, payer: PAYER, amount: '0.01',
        })?.summary).toMatch(/This pays dispenser #9001/);
    });

    it('changes meaning for a different received token but not within one fill count', () => {
        const first = dispenserDestinationNotice({
            dispensers: [entry()], payer: PAYER, amount: '0.02',
        });
        const otherToken = dispenserDestinationNotice({
            dispensers: [entry({
                action_index: '9002', give_tick: 'JUNK', give_amount: '1',
            })],
            payer: PAYER,
            amount: '0.02',
        });
        const sameFillCount = dispenserDestinationNotice({
            dispensers: [entry({ get_amount: '0.009' })], payer: PAYER, amount: '0.02',
        });

        expect(dispenserNoticeSignature(otherToken)).not.toBe(dispenserNoticeSignature(first));
        expect(dispenserNoticeSignature(sameFillCount)).toBe(dispenserNoticeSignature(first));
    });

    it('counts whole fills exactly, never by float division', () => {
        // 0.03 / 0.01 in floats is 2.9999999999999996, which floors to 2.
        const n = dispenserDestinationNotice({ dispensers: [entry()], payer: PAYER, amount: '0.03' });
        expect(n.summary).toBe('This pays dispenser #9001: you would receive 15 DOGI.');
        expect(n.warnings).toEqual([]);
    });

    it('says how much of a payment past whole fills is kept', () => {
        // 0.035 buys 3 fills at 0.01 each; the network keeps the other 0.005.
        const n = dispenserDestinationNotice({ dispensers: [entry()], payer: PAYER, amount: '0.035' });
        expect(n.summary).toBe('This pays dispenser #9001: you would receive 15 DOGI; '
            + 'the other 0.005 BTC buys no whole fill and isn\'t refunded.');
    });

    it('names the payment token in the kept remainder of a token-paid fill', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ get_tick: 'XCHAIN', get_amount: '5' })], payer: PAYER, amount: '12',
        });
        expect(n.summary).toMatch(/you would receive 10 DOGI; the other 2 XCHAIN buys no whole fill and isn't refunded/);
    });

    it('says an ownership dispenser keeps a payment past its single fill', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ give_ownership: 1, give_amount: null, escrow_remaining: null })],
            payer: PAYER,
            amount: '0.03',
        });
        expect(n.summary).toMatch(/you would receive ownership of DOGI; the other 0\.02 BTC buys nothing and isn't refunded/);
    });

    it('caps at the escrow left and says the rest isn\'t refunded', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ escrow_remaining: '10' })], payer: PAYER, amount: '0.05',
        });
        expect(n.summary).toMatch(/you would receive 10 DOGI, all it has left; the rest of this payment isn't refunded/);
    });

    it('names the payment token when the amount buys no whole fill', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ get_tick: 'XCHAIN', get_amount: '5' })], payer: PAYER, amount: '4',
        });
        expect(n.summary).toMatch(/below its price of 5 XCHAIN a fill and would buy nothing/);
    });

    it('says a payment below the price buys nothing', () => {
        const n = dispenserDestinationNotice({ dispensers: [entry()], payer: PAYER, amount: '0.005' });
        expect(n.summary).toMatch(/below its price of 0\.01 BTC a fill and would buy nothing/);
    });

    it('doesn\'t size a fiat-priced purchase', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ get_amount: '0', fiat_code: 'USD' }, { oracle: 'live' })],
            payer: PAYER,
            amount: '1',
        });
        expect(n.summary).toMatch(/priced in USD, so what you would receive is fixed only when the payment lands/);
        expect(n.summary).not.toMatch(/\b0 BTC\b/);
    });

    it('warns when a payment is below one validator-priced fiat fill at the current coin rate', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({
                get_amount: '0', fiat_code: 'USD', fiat_amount: '0.2', oracle_address: null,
            })],
            payer: PAYER,
            amount: '2.5',
            fiatRateFor: (fiat) => (fiat === 'USD' ? '0.058' : null),
        });
        expect(n.warnings).toEqual([expect.stringMatching(
            /worth about 0\.145 USD, below the 0\.2 USD needed for one fill.*payment isn't returned/,
        )]);
    });

    it('warns from the newest live oracle price when a payment is below one oracle-priced fill', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({
                get_amount: '0', give_amount: '2', fiat_code: 'USD', fiat_amount: null,
                oracle_address: 'bc1qoracleoracleoracleoracleoracleoracle01',
            }, { oracle: 'live', oraclePrice: '0.1' })],
            payer: PAYER,
            amount: '2.5',
            fiatRateFor: () => '0.058',
        });
        expect(n.warnings).toEqual([expect.stringMatching(
            /worth about 0\.145 USD, below the 0\.2 USD needed for one fill.*price can move/,
        )]);
    });

    it('doesn\'t warn when the current estimate reaches one fiat-priced fill', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({
                get_amount: '0', fiat_code: 'USD', fiat_amount: '0.2', oracle_address: null,
            })],
            payer: PAYER,
            amount: '2',
            fiatRateFor: () => '0.1',
        });
        expect(n.warnings).toEqual([]);
    });

    it('warns when the payer is off the allow list, and when the oracle is dark', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({ get_amount: '0', fiat_code: 'USD' }, {
                allowMembers: [PAY_TO, 'bc1qsomeoneelse'], oracle: 'dark',
            })],
            payer: PAYER,
            amount: '1',
        });
        expect(n.warnings).toHaveLength(2);
        expect(n.warnings[0]).toMatch(/address you are sending from isn't allowed to buy/);
        expect(n.warnings[1]).toMatch(/oracle has no current price/);
    });

    it('uses explicit stale, available, and unknown price states', () => {
        const stale = dispenserDestinationNotice({
            dispensers: [entry({ price_stale: true }, { oracle: 'dark' })], payer: PAYER, amount: '1',
        });
        const available = dispenserDestinationNotice({
            dispensers: [entry({ price_stale: false }, { oracle: 'dark' })], payer: PAYER, amount: '1',
        });
        const unknown = dispenserDestinationNotice({
            dispensers: [entry({}, { oracle: 'dark' })], payer: PAYER, amount: '1',
        });
        expect(stale.warnings).toEqual([
            'Not selling right now: no price in the last 24 hours. '
                + 'A payment made now would be refused and kept.',
        ]);
        expect(available.warnings).toEqual([]);
        expect(unknown.warnings).toEqual([expect.stringMatching(/oracle has no current price/)]);
    });

    it('says a dispenser whose own pay-to is off its allow list sells to nobody', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry({}, { allowMembers: [PAYER] })], payer: PAYER, amount: '0.01',
        });
        expect(n.warnings).toHaveLength(1);
        expect(n.warnings[0]).toMatch(/cannot sell to anyone/);
    });

    it('names every dispenser at a shared address and gives no estimate', () => {
        const n = dispenserDestinationNotice({
            dispensers: [entry(), entry({ action_index: '9002' }, { oracle: 'dark' })],
            payer: PAYER,
            amount: '0.03',
        });
        expect(n.summary).toMatch(/the 2 open dispensers at this address \(#9001, #9002\)/);
        expect(n.summary).not.toMatch(/you would receive \d/);
        expect(n.warnings).toEqual([expect.stringMatching(/^Dispenser #9002: .*oracle has no current price/)]);
    });

    it('starts fresh detail and prior list reads together at approval time', async () => {
        let resolveDetail;
        let resolveList;
        const detail = new Promise((resolve) => { resolveDetail = resolve; });
        const list = new Promise((resolve) => { resolveList = resolve; });
        const getDispenserByActionIndex = vi.fn(() => detail);
        const getListByActionIndex = vi.fn(() => list);
        const read = readDispenserDestination({
            messaging: {
                getDispensersForAddress: vi.fn().mockResolvedValue({ data: [entry().row], total: 1 }),
                getDispenserByActionIndex,
                getListByActionIndex,
            },
            chainId: 'btc', dest: PAY_TO, sentTick: 'BTC', isNativePayment: true, fresh: true,
            previous: [entry({ state: { status: 'open', allow_list: '77' } })],
        });
        await Promise.resolve();
        await Promise.resolve();
        expect(getDispenserByActionIndex).toHaveBeenCalledWith({
            chainId: 'btc', actionIndex: '9001', fresh: true,
        });
        expect(getListByActionIndex).toHaveBeenCalledWith({
            chainId: 'btc', actionIndex: '77', fresh: true,
        });
        resolveDetail({ ...entry().row, state: { status: 'open', allow_list: '77' } });
        resolveList({ list: [{ address: PAY_TO }] });
        await expect(read).resolves.toHaveLength(1);
    });
});
