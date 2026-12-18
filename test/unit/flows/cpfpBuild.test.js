// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { planCpfpChild } from '../../../packages/core/src/flows/cpfpPlan.js';
import {
    assertCpfpChildPsbt,
    buildCpfpChildPsbt,
} from '../../../packages/core/src/flows/cpfpBuild.js';

const SOURCE = bitcoin.payments.p2wpkh({
    hash: Buffer.alloc(20, 3),
    network: bitcoin.networks.regtest,
}).address;
const SCRIPT = bitcoin.address.toOutputScript(SOURCE, bitcoin.networks.regtest).toString('hex');
const FUNDING_TXID = '44'.repeat(32);

function parentFixture(change = 8_000) {
    const previous = new bitcoin.Transaction();
    previous.addInput(Buffer.alloc(32, 1), 0);
    previous.addOutput(Buffer.from(SCRIPT, 'hex'), 10_000);
    const parent = new bitcoin.Transaction();
    parent.version = 2;
    parent.addInput(Buffer.from(previous.getId(), 'hex').reverse(), 0, 0xffffffff);
    parent.addOutput(bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.from('x')]), 0);
    parent.addOutput(Buffer.from(SCRIPT, 'hex'), change);
    return {
        parent,
        shape: {
            inputs: [{
                prevTxHash: previous.getId(), prevTxIndex: 0, sequence: 0xffffffff,
                value: 10_000, scriptPubKeyHex: SCRIPT,
            }],
            outputs: [
                { address: null, value: 0, scriptPubKeyHex: parent.outs[0].script.toString('hex') },
                { address: SOURCE, value: change, scriptPubKeyHex: SCRIPT },
            ],
        },
    };
}

describe('local CPFP child build boundary', () => {
    it('builds and audits the plain payment locally', () => {
        const fixture = parentFixture();
        const plan = planCpfpChild({
            parentTxid: fixture.parent.getId(),
            parent: fixture.shape,
            sourceAddress: SOURCE,
            feeRate: 10,
            parentVbytes: 200,
            network: { dustThreshold: 546, supportsSegwit: true },
        });

        const psbtHex = buildCpfpChildPsbt({
            plan,
            network: bitcoin.networks.regtest,
            parentTxHex: fixture.parent.toHex(),
        });
        const psbt = bitcoin.Psbt.fromHex(psbtHex, { network: bitcoin.networks.regtest });
        const decomposed = {
            inputs: psbt.txInputs.map((input, index) => ({
                prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
                prevTxIndex: input.index,
                sequence: input.sequence,
                value: psbt.data.inputs[index].witnessUtxo.value,
                scriptPubKeyHex: psbt.data.inputs[index].witnessUtxo.script.toString('hex'),
            })),
            outputs: psbt.txOutputs.map((output) => ({
                address: bitcoin.address.fromOutputScript(output.script, bitcoin.networks.regtest),
                value: output.value,
            })),
        };

        expect(() => assertCpfpChildPsbt(decomposed, plan)).not.toThrow();
        expect(Buffer.from(psbt.txInputs[0].hash).reverse().toString('hex')).toBe(fixture.parent.getId());
        expect(psbt.txOutputs).toHaveLength(1);
    });

    it('builds every selected same-address funding input into the child', () => {
        const fixture = parentFixture(1_000);
        const plan = planCpfpChild({
            parentTxid: fixture.parent.getId(),
            parent: fixture.shape,
            sourceAddress: SOURCE,
            feeRate: 10,
            parentVbytes: 200,
            fundingUtxos: [{
                txid: FUNDING_TXID, vout: 2, value: 5_000, scriptPubKey: SCRIPT, confirmations: 3,
            }],
            network: { dustThreshold: 546, supportsSegwit: true },
        });

        const psbt = bitcoin.Psbt.fromHex(buildCpfpChildPsbt({
            plan,
            network: bitcoin.networks.regtest,
            parentTxHex: fixture.parent.toHex(),
        }), { network: bitcoin.networks.regtest });

        expect(plan.encoderOpts.utxos).toHaveLength(2);
        expect(Buffer.from(psbt.txInputs[1].hash).reverse().toString('hex')).toBe(FUNDING_TXID);
    });
});
