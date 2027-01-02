// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Psbt, Transaction } from 'bitcoinjs-lib';
import { unsignedTxHex } from '../../../packages/core/src/flows/psbtFeeRate.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';

const script = Buffer.from(`0014${'11'.repeat(20)}`, 'hex');

function psbt(inputs) {
    const built = new Psbt();
    for (let index = 0; index < inputs; index += 1) {
        built.addInput({ hash: 'ab'.repeat(32), index, witnessUtxo: { script, value: 5000 } });
    }
    built.addOutput({ script, value: 4000 });
    return built;
}

describe('unsignedTxHex', () => {
    it.each([1, 2])('reads the transaction a PSBT with %s inputs holds', (inputs) => {
        const built = psbt(inputs);
        const hex = unsignedTxHex(built.toHex());
        const tx = Transaction.fromHex(hex);
        expect(tx.ins).toHaveLength(inputs);
        expect(tx.outs[0].value).toBe(4000);
        expect(rawTxid(hex)).toBe(tx.getId());
    });

    it('fills every input to the size of a signature and changes nothing else', () => {
        const hex = psbt(2).toHex();
        const plain = Transaction.fromHex(unsignedTxHex(hex));
        const filled = Transaction.fromHex(unsignedTxHex(hex, { filled: true }));
        expect(filled.ins.map((input) => input.script.length)).toEqual([107, 107]);
        filled.ins.forEach((input) => { input.script = Buffer.alloc(0); });
        expect(filled.toHex()).toBe(plain.toHex());
    });
});
