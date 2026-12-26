// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parseSendCsv } from '../../../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';
import { reviewSendList } from '../../../../packages/core/src/flows/largeMultiSend/reviewSendList.js';
import { sendListBalances } from '../../../../packages/core/src/flows/largeMultiSend/sendListBalances.js';

const ADDRESS_A = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const ADDRESS_B = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const CHAIN = { coin: 'bitcoin', network: 'mainnet' };
const EMPTY = {
    nativeTick: '',
    balances: {},
    divisibilityByTick: {},
    tokenOptions: [],
    unavailable: [],
};

function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const child of Object.values(value)) deepFreeze(child);
    return Object.freeze(value);
}

function balancesInput() {
    return deepFreeze({
        native: { tick: 'btc', divisibility: 8, quantity: '150000000' },
        tokens: [
            { tick: 'xchain', displayName: 'XChain', divisibility: 8, quantity: '2500000000' },
            { tick: 'PEPE', divisibility: '0', quantity: '1000' },
            { tick: 'ZERO', divisibility: 2, quantity: '0' },
        ],
        unavailable: [],
    });
}

describe('sendListBalances', () => {
    it('builds scaled balances, divisibilities, and positive token choices', () => {
        expect(sendListBalances(balancesInput())).toEqual({
            nativeTick: 'BTC',
            balances: { BTC: '1.5', XCHAIN: '25', PEPE: '1000', ZERO: '0' },
            divisibilityByTick: { BTC: 8, XCHAIN: 8, PEPE: 0, ZERO: 2 },
            tokenOptions: [
                {
                    tick: 'BTC',
                    displayName: 'BTC',
                    divisibility: 8,
                    balance: '1.5',
                    isCoin: true,
                },
                {
                    tick: 'XCHAIN',
                    displayName: 'XChain',
                    divisibility: 8,
                    balance: '25',
                    isCoin: false,
                },
                {
                    tick: 'PEPE',
                    displayName: 'PEPE',
                    divisibility: 0,
                    balance: '1000',
                    isCoin: false,
                },
            ],
            unavailable: [],
        });
    });

    it('omits balances and choices with invalid divisibility', () => {
        const input = deepFreeze({
            tokens: [
                { tick: 'TOOHIGH', divisibility: 19, quantity: '1' },
                { tick: 'NOTNUMERIC', divisibility: 'x', quantity: '1' },
            ],
        });

        expect(sendListBalances(input)).toEqual(EMPTY);
    });

    it('keeps available halves when the other SDK balance half is unavailable', () => {
        const nativeUnavailable = deepFreeze({
            native: null,
            tokens: [{ tick: 'PEPE', divisibility: 0, quantity: '2' }],
            unavailable: ['native'],
        });
        const tokensUnavailable = deepFreeze({
            native: { tick: 'btc', divisibility: 8, quantity: '100000000' },
            tokens: [{ tick: 'PEPE', divisibility: 0, quantity: '2' }],
            unavailable: ['tokens'],
        });

        expect(sendListBalances(nativeUnavailable)).toEqual({
            nativeTick: '',
            balances: { PEPE: '2' },
            divisibilityByTick: { PEPE: 0 },
            tokenOptions: [{
                tick: 'PEPE',
                displayName: 'PEPE',
                divisibility: 0,
                balance: '2',
                isCoin: false,
            }],
            unavailable: ['native'],
        });
        expect(sendListBalances(tokensUnavailable)).toEqual({
            nativeTick: 'BTC',
            balances: { BTC: '1' },
            divisibilityByTick: { BTC: 8 },
            tokenOptions: [{
                tick: 'BTC',
                displayName: 'BTC',
                divisibility: 8,
                balance: '1',
                isCoin: true,
            }],
            unavailable: ['tokens'],
        });
    });

    it('keeps the first occurrence of a repeated tick', () => {
        const input = deepFreeze({
            tokens: [
                { tick: 'same', displayName: ' First ', divisibility: 2, quantity: '125' },
                { tick: 'SAME', displayName: 'Second', divisibility: 4, quantity: '90000' },
            ],
        });

        expect(sendListBalances(input)).toEqual({
            nativeTick: '',
            balances: { SAME: '1.25' },
            divisibilityByTick: { SAME: 2 },
            tokenOptions: [{
                tick: 'SAME',
                displayName: 'First',
                divisibility: 2,
                balance: '1.25',
                isCoin: false,
            }],
            unavailable: [],
        });
    });

    it.each([null, 'balances', []])('returns an empty answer for invalid input %#', (input) => {
        expect(sendListBalances(deepFreeze(input))).toEqual(EMPTY);
    });

    it('supplies divisibility to two-column CSV parsing', () => {
        const answer = sendListBalances(balancesInput());
        const parsed = parseSendCsv(`${ADDRESS_A},1000\n${ADDRESS_B},1.5`, {
            chain: CHAIN,
            defaultTick: 'PEPE',
            divisibilityByTick: answer.divisibilityByTick,
        });

        expect(parsed.invalid.some(({ code }) => code === 'DIVISIBILITY_UNKNOWN')).toBe(false);
        expect(parsed.invalid).toEqual([{
            line: 2,
            code: 'AMOUNT_PRECISION',
            values: { tick: 'PEPE', divisibility: 0 },
            reason: 'PEPE supports at most 0 decimal places.',
        }]);
    });

    it('supplies exact balances to send-list review', () => {
        const answer = sendListBalances(balancesInput());
        const parsed = (total) => ({
            rows: [{ line: 1, address: ADDRESS_A, tick: 'PEPE', amount: total }],
            invalid: [],
            duplicates: [],
            totals: { PEPE: total },
        });

        expect(reviewSendList(parsed('1001'), answer).canContinue).toBe(false);
        expect(reviewSendList(parsed('1000'), answer).canContinue).toBe(true);
    });
});
