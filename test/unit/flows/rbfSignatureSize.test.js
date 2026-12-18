// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { script as bitcoinScript, Transaction } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { transactionForSizing } from '../../../packages/core/src/flows/cpfpBuild.js';
import { planRbfReplacement } from '../../../packages/core/src/flows/rbfPlan.js';
import { sigopAdjustedVsize } from '../../../packages/core/src/flows/txVsize.js';

const SOURCE = 'bcrt1qwallet';
const COMMIT = '11'.repeat(32);
const LEG = `a914${'33'.repeat(20)}87`;
const OWN = `0014${'44'.repeat(20)}`;
const PUBKEY = Buffer.alloc(33, 2);
const REDEEM = Buffer.from(`4c50${'ab'.repeat(80)}7521${'02'.repeat(33)}ac`, 'hex');

// A DER signature with its sighash byte, `length` bytes in all.
const ecdsa = (length) => Buffer.concat([
    Buffer.from([0x30, length - 3]), Buffer.alloc(length - 3, 1), Buffer.from([1]),
]);

function revealTx({ signature, witness }) {
    const tx = new Transaction();
    tx.version = 2;
    tx.addInput(Buffer.from(COMMIT, 'hex'), 0, 0xfffffffd);
    if (witness) tx.setWitness(0, [signature, PUBKEY, REDEEM]);
    else tx.setInputScript(0, bitcoinScript.compile([signature, PUBKEY, REDEEM]));
    tx.addOutput(Buffer.from('6a0401020304', 'hex'), 0);
    tx.addOutput(Buffer.from(OWN, 'hex'), 3_000);
    return transactionForSizing(tx);
}

const prevoutsOf = (script) => [{ script: Uint8Array.from(Buffer.from(script, 'hex')), value: 3_546 }];
const planFor = (transaction, script, feeRate) => planRbfReplacement({
    strategy: 'speedup',
    conflict: {
        inputs: [{ prevTxHash: COMMIT, prevTxIndex: 0, sequence: 0xfffffffd, value: 3_546, scriptPubKeyHex: script }],
        outputs: [
            { address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0401020304', value: 0 },
            { address: SOURCE, scriptPubKeyHex: OWN, value: 3_000 },
        ],
    },
    sourceAddress: SOURCE,
    feeRate,
    transaction,
    prevouts: prevoutsOf(script),
    network: { dustThreshold: 546, supportsSegwit: true },
});

describe('a replacement is sized for the longest signature it can carry', () => {
    it.each([70, 71, 72])('reaches the target rate when a P2SH original signed with %i bytes', (length) => {
        const longest = sigopAdjustedVsize(revealTx({ signature: ecdsa(72) }), prevoutsOf(LEG));
        const plan = planFor(revealTx({ signature: ecdsa(length) }), LEG, 5);
        expect(Number(plan.replacementFeeSats)).toBe(5 * longest);
    });

    it('pays the relay increment for the longest replacement at the minimum bump', () => {
        const longest = sigopAdjustedVsize(revealTx({ signature: ecdsa(72) }), prevoutsOf(LEG));
        const plan = planFor(revealTx({ signature: ecdsa(71) }), LEG);
        expect(Number(plan.feeIncreaseSats)).toBe(longest);
    });

    it('covers a short witness signature', () => {
        const script = `0020${'55'.repeat(32)}`;
        const longest = sigopAdjustedVsize(revealTx({ signature: ecdsa(72), witness: true }), prevoutsOf(script));
        const plan = planFor(revealTx({ signature: ecdsa(64), witness: true }), script, 5);
        expect(Number(plan.replacementFeeSats)).toBe(5 * longest);
    });

    it('adds nothing for a fixed-size Schnorr signature', () => {
        const script = `5120${'55'.repeat(32)}`;
        const tx = revealTx({ signature: Buffer.alloc(64, 7), witness: true });
        expect(Number(planFor(tx, script, 5).replacementFeeSats))
            .toBe(5 * sigopAdjustedVsize(tx, prevoutsOf(script)));
    });
});
