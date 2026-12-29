// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// An explorer action row states `amount` in whole tokens for every action, so
// a row prints that number and the balance line steps by it. Only a `quantity`
// field counts base units; the demo wallet's issue and sweep rows carry one.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ tokenInfo: null }));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: {}, shell: 'web' }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useTokenInfo.js', () => ({
    useTokenInfo: () => mocks.tokenInfo,
}));

import { TokenHistoryTab } from '../../../packages/core/src/shared/components/TokenHistoryTab.jsx';
import { synthesizeDemoHistory } from '../../../packages/core/src/flows/demoFixtures.js';
import { entriesToCsv } from '../../../packages/core/src/flows/historyExport.js';
import { activityRowAmount, activityRowTick } from '../../../packages/core/src/shared/utils/activityAmount.js';
import { balanceSeries, entryBalanceDelta } from '../../../packages/core/src/shared/utils/assetBalanceSeries.js';
import { normalizeHistoryRow } from '../../../packages/core/src/shared/utils/historyRow.js';
import { addressScope, assetKeyOf, walletAssetDeltas } from '../../../packages/core/src/shared/utils/portfolioValueHistory.js';

const CHAIN = 'bitcoin-regtest';
const OWN = 'bcrt1qowner';
const OTHER = 'bcrt1qsomeoneelse';
const OWN_SET = new Set([OWN]);
const NOW = Date.UTC(2026, 10, 16, 12);
const DAY = 86_400;

// The history feed's row: the action's own fields arrive under `details`.
function row(action, details, over = {}) {
    const index = over.index ?? 100;
    return normalizeHistoryRow({
        action_index: String(index),
        action,
        block_index: 100 + index,
        timestamp: Math.floor(NOW / 1000) - (over.daysAgo ?? 1) * DAY,
        tx_hash: String(index).padStart(64, 'a'),
        details: details ? { action_index: String(index), source: OWN, ...details } : false,
        status: over.status ?? 'valid',
    }, { chainId: CHAIN, address: OWN });
}

const amountOf = (action, details, divisibility) => activityRowAmount(row(action, details), { divisibility });

afterEach(() => {
    cleanup();
    mocks.tokenInfo = null;
});

describe('explorer action rows print the recorded amount', () => {
    it.each([
        ['SEND', { tick: 'GOLD', amount: '1' }, '1'],
        ['MINT', { tick: 'GOLD', amount: '10000' }, '10,000'],
        ['DESTROY', { tick: 'GOLD', amount: '234' }, '234'],
        ['AIRDROP', { tick: 'GOLD', amount: '10', list_action_index: '573' }, '10'],
        ['STAKE', { amount: '25000' }, '25,000'],
        ['STAKE', { tick: 'GOLD', amount: '1000', target_contract_index: '31' }, '1,000'],
        ['UNSTAKE', { amount: '1000.00000000' }, '1,000'],
        ['UNSTAKE', { tick: 'GOLD', amount: '500' }, '500'],
        ['DEPOSIT', { tick: 'GOLD', amount: '5', contract_index: '31' }, '5'],
        ['WITHDRAW', { tick: 'GOLD', amount: '1', contract_index: '31' }, '1'],
        ['COLLECT', { amount: '40' }, '40'],
        ['BET', { tick: 'GOLD', amount: '1', feed_action_index: '69' }, '1'],
        ['DIVIDEND', { tick: 'SHARES', dividend_tick: 'GOLD', amount: '3' }, '3'],
        ['ORDER', { give_tick: 'GOLD', give_amount: '10', get_amount: '0.001' }, '10'],
        ['SWAP', { give_tick: 'GOLD', give_amount: '5', get_tick: 'SILVER', get_amount: '100' }, '5'],
    ])('%s %o', (action, details, printed) => {
        expect(amountOf(action, details, 8)).toBe(printed);
    });

    it.each([
        ['ISSUE', { tick: 'GOLD' }],
        ['SWEEP', { balances: '1', ownerships: '1' }],
        ['XBRIDGE', { tick: 'GOLD' }],
        ['DELEGATE', { tick: 'GOLD' }],
        ['BROADCAST', { message: 'hello', value: '1' }],
        ['DISPENSER', { give_tick: 'GOLD', give_amount: '5', get_amount: '0.0001' }],
        ['DISPENSE', { give_tick: 'GOLD', give_amount: '1', get_amount: '0.25000000' }],
        ['BATCH', null],
        ['MINT', { tick: 'GOLD', amount: null }],
        ['MINT', { tick: 'GOLD', amount: '' }],
    ])('%s %o states no amount, so none is printed', (action, details) => {
        expect(amountOf(action, details, 8)).toBe('');
    });

    it.each([
        ['a whole number, 0 decimals', '10000', 0, '10,000'],
        ['a whole number, 8 decimals', '10000', 8, '10,000'],
        ['a whole number, 18 decimals', '5', 18, '5'],
        ['a decimal, 8 decimals', '2086.40146661', 8, '2,086.40146661'],
        ['a decimal, 18 decimals', '1234.500000000000000001', 18, '1,234.500000000000000001'],
        ['a very large number, 18 decimals', '1000000000000000000000', 18, '1,000,000,000,000,000,000,000'],
        ['a whole number, decimals not known', '10000', undefined, '10,000'],
        ['zero', '0', 8, '0'],
    ])('%s', (_name, amount, divisibility, printed) => {
        expect(amountOf('MINT', { tick: 'GOLD', amount }, divisibility)).toBe(printed);
    });

    it('prints them on the token page History tab', () => {
        mocks.tokenInfo = { divisibility: 8 };
        const entries = [
            row('MINT', { tick: 'GOLD', amount: '10000' }, { index: 4 }),
            row('STAKE', { tick: 'GOLD', amount: '25000', target_contract_index: '31' }, { index: 3 }),
            row('AIRDROP', { tick: 'GOLD', amount: '10', list_action_index: '2' }, { index: 2 }),
            row('ISSUE', { tick: 'GOLD' }, { index: 1 }),
        ];
        const { container } = render(
            <TokenHistoryTab walletId="w1" chainId={CHAIN} tick="GOLD" history={{ entries, failed: false }} />,
        );
        const texts = [...container.querySelectorAll('[data-activity-row]')].map((node) => node.textContent);
        expect(texts).toHaveLength(4);
        expect(texts[0]).toContain('10,000 GOLD');
        expect(texts[1]).toContain('25,000 GOLD');
        expect(texts[2]).toContain('10 GOLD');
        expect(texts[3]).toContain('GOLD');
        expect(texts.join(' ')).not.toContain('0.0');
    });
});

describe('rows that count base units stay as they are', () => {
    it('reads a quantity in base units', () => {
        expect(activityRowAmount({ action: 'SWEEP', raw: { quantity: '2500000' } }, { divisibility: 8 })).toBe('0.025');
        expect(activityRowAmount({ action: 'ISSUE', raw: { QUANTITY: '7' } }, { divisibility: 0 })).toBe('7');
    });

    it('prints every demo row as before', () => {
        const printed = synthesizeDemoHistory(CHAIN, OWN, { now: NOW }).map((item) => {
            const entry = normalizeHistoryRow(item, { chainId: CHAIN, address: OWN });
            const divisibility = entry.raw.tick === 'RAREPEPE' ? 0 : 8;
            return [entry.action, activityRowAmount(entry, { divisibility }), activityRowTick(entry)].join(' ');
        });
        expect(printed).toEqual([
            'SEND 100 BTC',
            'SEND 1 EXAMPLE',
            'SEND 1 RAREPEPE',
            'SEND 0.05 BTC',
            'ISSUE 1 DEMOCOIN',
            'DIVIDEND 0.000001 BTC',
            'ORDER 0.02 BTC',
            'EXECUTE 0.25 BTC',
            'ORDER_MATCH  BTC',
            'ORDER_MATCH  BTC',
            'SWEEP 0.025 BTC',
        ]);
    });
});

describe('the balance line steps by the recorded amount', () => {
    const delta = (entry, divisibility, own = OWN_SET) => (
        entryBalanceDelta(entry, { tick: 'GOLD', divisibility, walletAddresses: own })
    );

    it.each([
        ['MINT', '10000', 8, 1_000_000_000_000n],
        ['MINT', '12.5', 8, 1_250_000_000n],
        ['MINT', '3', 0, 3n],
        ['MINT', '1', 18, 1_000_000_000_000_000_000n],
        ['MINT', '1000000000000000000000', 18, 10n ** 39n],
        ['DESTROY', '234', 8, -23_400_000_000n],
        ['STAKE', '25000', 8, 0n],
    ])('%s %s at %i decimals', (action, amount, divisibility, expected) => {
        expect(delta(row(action, { tick: 'GOLD', amount }), divisibility)).toBe(expected);
    });

    it('does not move on a row without an amount, a refused row or a mint to another address', () => {
        expect(delta(row('ISSUE', { tick: 'GOLD' }), 8)).toBe(0n);
        expect(delta(row('MINT', { tick: 'GOLD', amount: '1000' }, { status: 'invalid: TICK (unknown)' }), 8)).toBe(0n);
        expect(delta(row('MINT', { tick: 'GOLD', amount: '1000', destination: OTHER }), 8)).toBe(0n);
        expect(delta(row('MINT', { tick: 'GOLD', amount: '1000', destination: OWN }), 8)).toBe(100_000_000_000n);
    });

    it('keeps the demo issue at one whole token', () => {
        const issue = synthesizeDemoHistory(CHAIN, OWN, { now: NOW }).find((item) => item.action === 'ISSUE');
        const entry = normalizeHistoryRow(issue, { chainId: CHAIN, address: OWN });
        expect(entryBalanceDelta(entry, { tick: 'DEMOCOIN', divisibility: 8, walletAddresses: OWN_SET })).toBe(100_000_000n);
    });

    it('draws the balance held before a mint and before a burn', () => {
        const series = balanceSeries({
            entries: [
                row('DESTROY', { tick: 'GOLD', amount: '500' }, { index: 3, daysAgo: 1 }),
                row('MINT', { tick: 'GOLD', amount: '10000' }, { index: 2, daysAgo: 3 }),
                row('ISSUE', { tick: 'GOLD' }, { index: 1, daysAgo: 5 }),
            ],
            currentAtomic: 1_450_000_000_000n,
            tick: 'GOLD',
            divisibility: 8,
            walletAddresses: OWN_SET,
            points: 6,
            windowStart: -Infinity,
            nowMs: NOW,
        });
        expect(series[0]).toBe(5000);
        expect(Math.max(...series)).toBe(15_000);
        expect(series.at(-1)).toBe(14_500);
    });

    it('feeds the same step to the portfolio value line', () => {
        const key = assetKeyOf(CHAIN, 'GOLD');
        const deltas = walletAssetDeltas([row('MINT', { tick: 'GOLD', amount: '10000' })], {
            scope: addressScope({ [CHAIN]: [{ address: OWN }] }),
            assets: new Map([[key, { chainId: CHAIN, tick: 'GOLD', divisibility: 8 }]]),
        });
        expect(deltas.get(key).map((step) => step.delta)).toEqual([1_000_000_000_000n]);
    });
});

describe('the history export', () => {
    it('writes the recorded amount', () => {
        const csv = entriesToCsv([row('MINT', { tick: 'GOLD', amount: '10000' })], { columns: ['action', 'tick', 'amount'] });
        expect(csv.split('\n')[1]).toBe('MINT,GOLD,10000');
    });
});
