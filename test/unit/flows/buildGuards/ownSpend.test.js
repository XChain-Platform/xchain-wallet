// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    assertOutputsAccounted,
    assertSelfFundingBuild,
    assertSpendBound,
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

    it('passes the planned outputs plus change to the source', () => {
        const decomposePsbt = decomposer({ inputs: [{}], outputs: [own(500), own(400), own('9007199254740993')] });
        expect(reasonOf(() => assertSelfFundingBuild({
            decomposePsbt, psbtHex: 'p', expectedOutputs, ownAddress: OWN, label: 'funding',
        }))).toBeNull();
    });

    it('refuses any output to another address', () => {
        const decomposePsbt = decomposer({
            inputs: [{}], outputs: [own(400), own(500), { address: 'bcrt1qother', value: 1 }],
        });
        expect(reasonOf(() => assertSelfFundingBuild({
            decomposePsbt, psbtHex: 'p', expectedOutputs, ownAddress: OWN, label: 'funding',
        }))).toBe('pays-unrequested-output');
    });

    it('refuses a split that leaves out a planned output or folds two into one', () => {
        const decomposePsbt = decomposer({ inputs: [{}], outputs: [own(900)] });
        expect(reasonOf(() => assertSelfFundingBuild({
            decomposePsbt, psbtHex: 'p', expectedOutputs, ownAddress: OWN, label: 'funding',
        }))).toBe('requested-output-missing');
    });

    it('refuses an answer the SDK cannot decode', () => {
        const decomposePsbt = () => { throw new Error('bad psbt'); };
        expect(reasonOf(() => assertSelfFundingBuild({
            decomposePsbt, psbtHex: 'p', expectedOutputs, ownAddress: OWN, label: 'funding',
        }))).toBe('build-unreadable');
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
