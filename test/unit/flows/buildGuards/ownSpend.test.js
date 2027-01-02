// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    assertOutputsAccounted,
    assertSelfFundingBuild,
    assertSpendBound,
    assertSpendsOnlyOutpoint,
} from '../../../../packages/core/src/flows/buildGuards/ownSpend.js';

const OWN = 'bcrt1qown';
const FUNDING = { txid: 'AB'.repeat(32), vout: 1 };

function decomposer(decoded) {
    return () => decoded;
}

function reasonOf(run) {
    try {
        run();
    } catch (error) {
        return error.details?.reason ?? error.message;
    }
    return null;
}

describe('assertSelfFundingBuild', () => {
    const expectedOutputs = [{ address: OWN, value: 400 }, { address: OWN, value: 500 }];
    const own = (value) => ({ address: OWN, value });
    const check = (decoded, extra = {}) => reasonOf(() => assertSelfFundingBuild({
        decomposePsbt: decomposer(decoded),
        psbtHex: 'p',
        expectedOutputs,
        ownAddress: OWN,
        label: 'funding',
        feeRate: 1,
        ...extra,
    }));

    it('passes the planned outputs plus change to the source', () => {
        expect(check({ inputs: [{ value: 2000 }], outputs: [own(500), own(400), own(1080)] }))
            .toBeNull();
    });

    it('refuses any output to another address', () => {
        expect(check({
            inputs: [{ value: 2000 }],
            outputs: [own(400), own(500), { address: 'bcrt1qother', value: 1 }],
        })).toBe('pays-unrequested-output');
    });

    it('refuses a split that leaves out a planned output or folds two into one', () => {
        expect(check({ inputs: [{ value: 1000 }], outputs: [own(900)] }))
            .toBe('requested-output-missing');
    });

    it('refuses an answer the SDK cannot decode', () => {
        const decomposePsbt = () => { throw new Error('bad psbt'); };
        expect(reasonOf(() => assertSelfFundingBuild({
            decomposePsbt, psbtHex: 'p', expectedOutputs, ownAddress: OWN, label: 'funding',
            feeRate: 1,
        }))).toBe('build-unreadable');
    });

    it('refuses a no-change build that turns the input surplus into miner fee', () => {
        expect(check({ inputs: [{ value: 100000 }], outputs: [own(400), own(500)] }))
            .toBe('fee-over-ceiling');
    });

    it('allows a sub-dust remainder to be folded into the miner fee', () => {
        expect(check(
            { inputs: [{ value: 1500 }], outputs: [own(400), own(500)] },
            { dustAllowanceSats: 100 },
        )).toBeNull();
    });

    it('fails closed on unknown values and a missing fee rate', () => {
        expect(check({ inputs: [{}], outputs: [own(400), own(500)] }))
            .toBe('input-value-unknown');
        expect(check(
            { inputs: [{ value: 1000 }], outputs: [own(400), own(500)] },
            { feeRate: 0 },
        )).toBe('fee-rate-missing');
    });

    it('refuses outputs above inputs and handles values above Number precision exactly', () => {
        expect(check({ inputs: [{ value: 800 }], outputs: [own(400), own(500)] }))
            .toBe('outputs-exceed-inputs');
        expect(check({
            inputs: [{ value: '9007199254742000' }],
            outputs: [own(400), own(500), own('9007199254741000')],
        })).toBeNull();
    });
});

describe('assertSpendBound', () => {
    const input = { prevTxHash: FUNDING.txid.toLowerCase(), prevTxIndex: 1 };
    const data = { address: null, value: 0, scriptPubKeyHex: '6a04deadbeef' };

    it('passes the funding input with change and a zero-value data output', () => {
        const decomposePsbt = decomposer({ inputs: [input], outputs: [data, { address: OWN, value: 5 }] });
        expect(reasonOf(() => assertSpendBound({
            decomposePsbt, psbtHex: 'p', outpoint: FUNDING, ownAddresses: [OWN], label: 'batch',
        }))).toBeNull();
    });

    it('refuses a second input or a different outpoint', () => {
        const extra = decomposer({ inputs: [input, { prevTxHash: 'cd'.repeat(32), prevTxIndex: 0 }], outputs: [data] });
        const other = decomposer({ inputs: [{ ...input, prevTxIndex: 0 }], outputs: [data] });
        for (const decomposePsbt of [extra, other]) {
            expect(reasonOf(() => assertSpendBound({
                decomposePsbt, psbtHex: 'p', outpoint: FUNDING, ownAddresses: [OWN], label: 'batch',
            }))).toBe('spends-unplanned-input');
        }
    });

    it('refuses a valued data output and an unbound foreign output', () => {
        const valued = decomposer({ inputs: [input], outputs: [{ ...data, value: 10 }] });
        const foreign = decomposer({ inputs: [input], outputs: [data, { address: 'bcrt1qx', value: 1 }] });
        for (const decomposePsbt of [valued, foreign]) {
            expect(reasonOf(() => assertSpendBound({
                decomposePsbt, psbtHex: 'p', outpoint: FUNDING, ownAddresses: [OWN], label: 'batch',
            }))).toBe('pays-unrequested-output');
        }
    });
});

describe('assertSpendsOnlyOutpoint with added coins', () => {
    const coin = (n) => ({ txid: String(n).repeat(64), vout: n });
    const input = ({ txid, vout }) => ({ prevTxHash: txid, prevTxIndex: vout });
    const check = (inputs, added) => reasonOf(() => assertSpendsOnlyOutpoint({ inputs: inputs.map(input) }, coin(1), 'commit', added));

    it('passes the funding coin followed by exactly the coins added to it', () => {
        expect(check([coin(1), coin(2), coin(3)], [coin(2), coin(3)])).toBeNull();
    });

    it.each([
        ['a coin nobody added', [coin(1), coin(2), coin(4)], [coin(2)]],
        ['another coin in its place', [coin(1), coin(4)], [coin(2)]],
        ['no funding coin', [coin(2)], [coin(2)]],
        ['an added coin left out', [coin(1)], [coin(2)]],
        ['an added coin nobody asked for', [coin(1), coin(2)], []],
    ])('refuses %s', (_name, inputs, added) => {
        expect(check(inputs, added)).toBe('spends-unplanned-input');
    });
});

describe('assertOutputsAccounted', () => {
    const taproot = (n) => ({ address: `bcrt1p${n}`, value: 900, scriptType: 'p2tr' });
    const isTaproot = (out) => out.scriptType === 'p2tr';

    it('holds the bound outputs to the exact count asked for', () => {
        const run = (outputs) => reasonOf(() => assertOutputsAccounted(
            { inputs: [{}], outputs },
            { ownAddresses: [OWN], label: 'commit', bound: isTaproot, boundCount: 1 },
        ));
        expect(run([taproot(1), { address: OWN, value: 1 }])).toBeNull();
        expect(run([taproot(1), taproot(2)])).toBe('bound-output-count');
        expect(run([{ address: OWN, value: 1 }])).toBe('bound-output-count');
    });
});
