// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    coinKey, coinsInUse, floorWithSpare, pickAll, pickCoins, topUpCosts,
} from '../../../packages/core/src/flows/uploadTopUp.js';

const COSTS = { input: 100, floor: 500 };
// A SegWit address in the base58 form, and the key it belongs to.
const WRAPPED = {
    address: '3JvL6Ymt8MVWiCNHC7oWU6nLeHNJKLZGLN',
    publicKey: '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
};
const coin = (value, confirmations = 1) => ({ txid: 'aa'.repeat(32), vout: value, value, confirmations });

describe('pickCoins', () => {
    it('takes the one coin that costs the address least', () => {
        const coins = [coin(90_000), coin(310), coin(2_000), coin(900)];
        // 310 would leave 10 to the fee, while 900 pays all but the lack and its own input back.
        expect(pickCoins(coins, 200, COSTS)).toEqual({ coins: [coins[3]], taken: 300, change: 600 });
        expect(pickCoins(coins.slice(1, 2), 200, COSTS)).toEqual({ coins: [coins[1]], taken: 310, change: 0 });
    });

    it('returns change once it is worth paying out', () => {
        const coins = [coin(700), coin(5_000)];
        expect(pickCoins(coins, 200, COSTS)).toEqual({ coins: [coins[1]], taken: 300, change: 4_700 });
    });

    it('prefers confirmed coins even when an unconfirmed one costs less', () => {
        const coins = [coin(5_000, 0), coin(700)];
        expect(pickCoins(coins, 200, COSTS).coins).toEqual([coins[1]]);
        expect(pickCoins([coins[0]], 200, COSTS).coins).toEqual([coins[0]]);
    });

    it('adds the largest coins together when no single one covers the part', () => {
        const coins = [coin(150), coin(400), coin(380), coin(90)];
        expect(pickCoins(coins, 500, COSTS).coins.map((item) => item.value)).toEqual([380, 400]);
    });

    it('answers null when the coins do not cover the part', () => {
        expect(pickCoins([coin(290), coin(100)], 200, COSTS)).toBeNull();
        expect(pickCoins([], 1, COSTS)).toBeNull();
    });
});

describe('pickAll', () => {
    it('lets a later part live on the change of the one before', () => {
        const { picks, free } = pickAll([coin(5_000)], [200, 300], COSTS);
        expect(picks.map(({ taken }) => taken)).toEqual([300, 400]);
        expect(picks[1].coins).toEqual([{ value: 4_700, confirmations: 0, from: 0 }]);
        expect(free).toEqual([{ value: 4_300, confirmations: 0, from: 1 }]);
    });

    it('is null when the coins run out', () => {
        expect(pickAll([coin(310)], [200, 300], COSTS)).toBeNull();
    });
});

describe('coinsInUse', () => {
    const at = (name, vout = 0) => ({ txid: name.repeat(64).slice(0, 64), vout });
    const upload = (id, own, piece) => ({
        id, wave: { fundingOutputs: [at(own)], pieces: [{ index: 0, txid: 'sent', resend: ['a', 'b'], ...piece }] },
    });
    const used = (args) => [...coinsInUse({ held: [], uploads: [], record: upload('me', '1', { resend: undefined }), ...args })];

    it('joins what others hold, what uploads set aside and what saved pairs spend', () => {
        const record = upload('me', '1', { added: [at('2')] });
        const other = upload('other', '3', { added: [at('4', 7)] });
        const names = used({ held: [at('5')], uploads: [other], record });
        for (const coin of [at('1'), at('2'), at('3'), at('4', 7), at('5')]) expect(names).toContain(coinKey(coin));
    });

    it('trusts the record at hand over its stored copy, and frees the pair of a part built again', () => {
        const stored = upload('me', '1', { added: [at('2')] });
        const record = upload('me', '1', { added: [at('6')] });
        expect(used({ uploads: [stored], record })).toEqual(expect.arrayContaining([coinKey(at('6'))]));
        expect(used({ uploads: [stored], record })).not.toContain(coinKey(at('2')));
        expect(used({ uploads: [stored], record, except: [0] })).not.toContain(coinKey(at('6')));
    });

    it.each([
        ['numbered', { actionIndex: '9' }],
        ['not fully saved', { txid: null }],
    ])('holds no added coin for a pair that is %s', (_name, piece) => {
        expect(used({ uploads: [upload('other', '3', { added: [at('4')], ...piece })] })).not.toContain(coinKey(at('4')));
    });

    it('leaves out only the hold the named transaction placed', () => {
        const held = [{ ...at('2'), sentBy: 'mine' }, { ...at('4'), sentBy: 'theirs' }];
        expect(used({ held, sentBy: 'mine' })).not.toContain(coinKey(at('2')));
        expect(used({ held, sentBy: 'mine' })).toContain(coinKey(at('4')));
        expect(used({ held })).toContain(coinKey(at('2')));
    });
});

describe('floorWithSpare', () => {
    const total = (legs, floor) => legs.reduce((sum, leg) => sum + Math.max(leg, floor), 0);

    it.each([[[500], 120], [[900, 500, 500], 7], [[900, 500, 700], 5_000], [[500, 500, 900], 401]])(
        'raises %j by as much of %s as fits', (legs, spare) => {
            const floor = floorWithSpare(legs, spare);
            const all = total(legs, 0) + spare;
            expect(total(legs, floor)).toBeLessThanOrEqual(all);
            expect(total(legs, floor + 1)).toBeGreaterThan(all);
        },
    );
});

describe('topUpCosts', () => {
    it.each([
        ['a segwit source', { addressTypes: ['p2wpkh'] }, { address: 'bc1qsource' }, 136],
        ['a wrapped source', { addressTypes: ['p2wpkh'] }, WRAPPED, 182],
        ['a script address of another key', { addressTypes: ['p2wpkh'] }, { ...WRAPPED, publicKey: `03${'11'.repeat(32)}` }, 360],
        ['a base58 source', { addressTypes: ['p2wpkh'] }, { address: `1${'A'.repeat(33)}` }, 360],
        ['a chain without segwit', { addressTypes: ['p2pkh'] }, { address: `D${'A'.repeat(33)}` }, 360],
    ])('prices an input of %s as the encoder does', (_name, descriptor, source, input) => {
        expect(topUpCosts({ descriptor, source, rate: 2, outputFloor: 546 })).toMatchObject({ input, floor: 546 });
    });

    it('prices the coins a wrapped source sets aside like the encoder, which knows only its address there', () => {
        const costsOf = (source) => topUpCosts({ descriptor: { addressTypes: ['p2wpkh'] }, source, rate: 2, outputFloor: 546 });
        expect(costsOf(WRAPPED).funding).toEqual({ input: 578, inputBytes: 289, overhead: 10 });
        expect(costsOf({ address: 'bc1qsource' })).not.toHaveProperty('funding');
    });
});
