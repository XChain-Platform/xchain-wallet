// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import fs from 'node:fs';
import { address, networks, Psbt, Transaction } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { planRbfReplacement } from '../../../packages/core/src/flows/rbfPlan.js';
import {
    assertReplacementPsbt,
    replacementPsbtFromPlan,
    rebuildRevealPsbt,
} from '../../../packages/core/src/flows/replacementBuild.js';

const SOURCE = 'bcrt1qwallet';
const INPUT_A = '11'.repeat(32);
const INPUT_B = '22'.repeat(32);
const CHANGE_SCRIPT = `0014${'33'.repeat(20)}`;
const PAYMENT_SCRIPT = `0014${'44'.repeat(20)}`;
const BTC = { dustThreshold: 546, supportsSegwit: true };

function syntheticCarrier(scriptPubKeyHex, value = 800) {
    return {
        inputs: [
            {
                prevTxHash: INPUT_A,
                prevTxIndex: 0,
                sequence: 0xfffffffd,
                value: 12_000,
                scriptPubKeyHex: CHANGE_SCRIPT,
            },
            {
                prevTxHash: INPUT_B,
                prevTxIndex: 1,
                sequence: 0xfffffffd,
                value: 8_000,
                scriptPubKeyHex: CHANGE_SCRIPT,
            },
        ],
        outputs: [
            { address: null, scriptType: 'unknown', scriptPubKeyHex, value },
            { address: 'bcrt1qrecipient', scriptType: 'p2wpkh', scriptPubKeyHex: PAYMENT_SCRIPT, value: 12_000 },
            { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 6_000 },
        ],
    };
}

function multisignFixture() {
    const encoded = fs.readFileSync('test/fixtures/multisign-send.psbt.txt', 'utf8').trim();
    const psbt = Psbt.fromBase64(encoded, { network: networks.bitcoin });
    const input = psbt.txInputs[0];
    const prev = Transaction.fromBuffer(psbt.data.inputs[0].nonWitnessUtxo);
    const spent = prev.outs[input.index];
    return {
        source: '1XChain3M4uRwcHqt4XuhVBUQ8cL4qQsA',
        tx: {
            inputs: [{
                prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
                prevTxIndex: input.index,
                sequence: input.sequence,
                value: spent.value,
                scriptPubKeyHex: Buffer.from(spent.script).toString('hex'),
            }],
            outputs: psbt.txOutputs.map((output) => ({
                address: (() => {
                    try { return address.fromOutputScript(output.script, networks.bitcoin); } catch { return null; }
                })(),
                scriptType: 'unknown',
                scriptPubKeyHex: Buffer.from(output.script).toString('hex'),
                value: output.value,
            })),
        },
    };
}

const fixture = multisignFixture();
const multisignPsbtHex = Psbt.fromBase64(
    fs.readFileSync('test/fixtures/multisign-send.psbt.txt', 'utf8').trim(),
    { network: networks.bitcoin },
).toHex();
const carriers = [
    ['OP_RETURN', syntheticCarrier('6a0401020304', 0), SOURCE],
    ['MULTISIGN', fixture.tx, fixture.source],
    ['P2SH', syntheticCarrier(`a914${'55'.repeat(20)}87`), SOURCE],
    ['P2WSH', syntheticCarrier(`0020${'66'.repeat(32)}`), SOURCE],
    ['TAPROOT', syntheticCarrier(`5120${'77'.repeat(32)}`), SOURCE],
];

function replacementFrom(plan, tx) {
    return {
        inputs: tx.inputs.map((input) => ({ ...input })),
        outputs: plan.replacementOutputs.map((output) => ({ ...output })),
    };
}

describe('carrier-preserving RBF plans', () => {
    it.each(carriers)('preserves %s inputs and fixed outputs and takes only change', (_carrier, tx, source) => {
        const plan = planRbfReplacement({
            strategy: 'speedup',
            conflict: tx,
            sourceAddress: source,
            feeRate: 10,
            transactionBytes: 300,
        });

        expect(plan.encoderOpts.utxos.map(({ txid, vout }) => ({ txid, vout }))).toEqual(
            tx.inputs.map((input) => ({ txid: input.prevTxHash, vout: input.prevTxIndex })),
        );
        expect(plan.changeIndex).toBe(tx.outputs.length - 1);
        for (let index = 0; index < tx.outputs.length - 1; index += 1) {
            expect(plan.replacementOutputs[index]).toMatchObject({
                scriptPubKey: tx.outputs[index].scriptPubKeyHex.toLowerCase(),
                value: tx.outputs[index].value,
            });
        }
        expect(BigInt(plan.replacementOutputs.at(-1).value)).toBeLessThan(BigInt(tx.outputs.at(-1).value));
    });

    it('plans a non-SEND issuance without applying an action allowlist', () => {
        const tx = syntheticCarrier('6a0401020304', 0);
        expect(planRbfReplacement({
            strategy: 'speedup', conflict: tx, sourceAddress: SOURCE, transactionBytes: 300,
        }).replacementOutputs).toHaveLength(3);
    });

    it('builds the MULTISIGN fixture replacement without re-encoding its carrier', () => {
        const plan = planRbfReplacement({
            strategy: 'speedup',
            conflict: fixture.tx,
            sourceAddress: fixture.source,
            transactionBytes: 1220,
        });
        const replacement = Psbt.fromHex(replacementPsbtFromPlan({
            conflictPsbtHex: multisignPsbtHex,
            templatePsbtHex: multisignPsbtHex,
            plan,
            network: { ...networks.bitcoin, ...BTC },
        }), { network: networks.bitcoin });
        const original = Psbt.fromHex(multisignPsbtHex, { network: networks.bitcoin });

        expect(Number(plan.feeIncreaseSats)).toBeGreaterThanOrEqual(1220);
        expect(replacement.txInputs).toEqual(original.txInputs);
        for (let index = 0; index < 3; index += 1) {
            expect(replacement.txOutputs[index]).toEqual(original.txOutputs[index]);
        }
        expect(replacement.txOutputs[3].value).toBeLessThan(original.txOutputs[3].value);
    });
});

describe('replacement change dust floor', () => {
    it('refuses an OP_RETURN replacement whose wallet change would be dust', () => {
        const tx = syntheticCarrier('6a0401020304', 0);
        tx.outputs[1].value = 17_500;
        tx.outputs[2].value = 1_000;

        expect(() => planRbfReplacement({
            strategy: 'speedup',
            conflict: tx,
            sourceAddress: SOURCE,
            transactionBytes: 260,
            descendantFeeSats: 447,
            network: BTC,
        })).toThrow(/replacement change would be below the dust floor/);
    });

    it('refuses a P2WSH reveal replacement whose wallet change would be dust', () => {
        const reveal = {
            inputs: [{
                prevTxHash: INPUT_A,
                prevTxIndex: 0,
                sequence: 0xfffffffd,
                value: 2_000,
                scriptPubKeyHex: `0020${'55'.repeat(32)}`,
            }],
            outputs: [
                { address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0401020304', value: 0 },
                { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 1_000 },
            ],
        };

        expect(() => planRbfReplacement({
            strategy: 'speedup',
            conflict: reveal,
            sourceAddress: SOURCE,
            transactionBytes: 226,
            descendantFeeSats: 481,
            network: BTC,
        })).toThrow(/replacement change would be below the dust floor/);
    });

    it('refuses a commit replacement whose wallet change would be dust', () => {
        const commit = {
            inputs: [{
                prevTxHash: INPUT_A,
                prevTxIndex: 0,
                sequence: 0xfffffffd,
                value: 10_000,
                scriptPubKeyHex: CHANGE_SCRIPT,
            }],
            outputs: [
                { address: null, scriptType: 'p2wsh', scriptPubKeyHex: `0020${'55'.repeat(32)}`, value: 8_500 },
                { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 1_000 },
            ],
        };

        expect(() => planRbfReplacement({
            strategy: 'speedup',
            conflict: commit,
            sourceAddress: SOURCE,
            transactionBytes: 226,
            descendantFeeSats: 481,
            network: BTC,
        })).toThrow(/replacement change would be below the dust floor/);
    });

    it('keeps a replacement whose wallet change lands on its script floor', () => {
        const reveal = {
            inputs: [{
                prevTxHash: INPUT_A,
                prevTxIndex: 0,
                sequence: 0xfffffffd,
                value: 2_000,
                scriptPubKeyHex: `0020${'55'.repeat(32)}`,
            }],
            outputs: [
                { address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0401020304', value: 0 },
                { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 1_000 },
            ],
        };

        const plan = planRbfReplacement({
            strategy: 'speedup',
            conflict: reveal,
            sourceAddress: SOURCE,
            transactionBytes: 226,
            descendantFeeSats: 480,
            network: BTC,
        });

        expect(plan.replacementOutputs.at(-1).value).toBe(294);
    });
});

describe('replacement PSBT carrier audit', () => {
    it.each(carriers)('accepts an exact %s replacement', (_carrier, tx, source) => {
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict: tx, sourceAddress: source, transactionBytes: 300,
        });
        expect(() => assertReplacementPsbt({ replacement: replacementFrom(plan, tx), plan })).not.toThrow();
    });

    it('refuses a changed carrier byte, reordered input, or fee taken from a fixed output', () => {
        const tx = syntheticCarrier(`5120${'77'.repeat(32)}`);
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict: tx, sourceAddress: SOURCE, transactionBytes: 300,
        });

        const changedCarrier = replacementFrom(plan, tx);
        changedCarrier.outputs[0].scriptPubKeyHex = `5120${'78'.repeat(32)}`;
        expect(() => assertReplacementPsbt({ replacement: changedCarrier, plan })).toThrow(/fixed output 0/);

        const reordered = replacementFrom(plan, tx);
        reordered.inputs.reverse();
        expect(() => assertReplacementPsbt({ replacement: reordered, plan })).toThrow(/input 0/);

        const changedPayment = replacementFrom(plan, tx);
        changedPayment.outputs[1].value -= 1;
        changedPayment.outputs[2].value += 1;
        expect(() => assertReplacementPsbt({ replacement: changedPayment, plan })).toThrow(/fixed output 1/);
    });
});

describe('commit replacement reveal rebinding', () => {
    it('rebinds the reveal input to the replacement commit without changing outputs', () => {
        const oldCommit = new Psbt({ network: networks.regtest });
        oldCommit.addInput({
            hash: INPUT_A,
            index: 0,
            sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(CHANGE_SCRIPT, 'hex'), value: 20_000 },
        });
        oldCommit.addOutput({ script: Buffer.from(`0020${'66'.repeat(32)}`, 'hex'), value: 18_000 });
        const reveal = new Psbt({ network: networks.regtest });
        reveal.addInput({
            hash: oldCommit.__CACHE.__TX.getId(),
            index: 0,
            sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(`0020${'66'.repeat(32)}`, 'hex'), value: 18_000 },
            witnessScript: Buffer.from('51', 'hex'),
        });
        reveal.addOutput({ script: Buffer.from(CHANGE_SCRIPT, 'hex'), value: 17_000 });
        const replacementCommitTxid = '99'.repeat(32);

        const rebuilt = Psbt.fromHex(rebuildRevealPsbt({
            revealPsbtHex: reveal.toHex(),
            replacementCommitTxid,
            replacementCommitTxHex: null,
            network: networks.regtest,
        }), { network: networks.regtest });

        expect(Buffer.from(rebuilt.txInputs[0].hash).reverse().toString('hex')).toBe(replacementCommitTxid);
        expect(rebuilt.txOutputs).toEqual(reveal.txOutputs);
    });
});
